import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APP_ORIGIN, createAssetHandler, resolveAssetPath } from '../electron/assetServer.js';
import { createUpdaterController, formatReleaseNotes, friendlyUpdaterError } from '../electron/updater.js';
import { DEFAULT_UNINSTALLER_NAME, findWindowsUninstaller, launchUninstaller } from '../electron/uninstaller.js';
import { describeUpdateBadge, formatBytes, formatTransferProgress } from '../src/ui/DesktopPanel.js';

function makeFakeAutoUpdater() {
  const emitter = new EventEmitter();
  emitter.checkCalls = 0;
  emitter.downloadCalls = 0;
  emitter.quitAndInstallArgs = null;
  emitter.disableWebInstaller = false;
  emitter.checkForUpdates = async () => {
    emitter.checkCalls++;
    emitter.emit('checking-for-update');
  };
  emitter.downloadUpdate = async () => {
    emitter.downloadCalls++;
  };
  emitter.quitAndInstall = (isSilent, isForceRunAfter) => {
    emitter.quitAndInstallArgs = [isSilent, isForceRunAfter];
  };
  return emitter;
}

test('asset server resolves dist files with accurate MIME types and blocks traversal', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lite-city-assets-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'assets', 'models'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<h1>Lite City</h1>');
    fs.writeFileSync(path.join(tmpDir, 'assets', 'models', 'coast-patrol.glb'), Buffer.from([1, 2, 3, 4]));

    const root = resolveAssetPath(tmpDir, `${APP_ORIGIN}/`);
    assert.equal(root.filePath, path.join(tmpDir, 'index.html'));
    assert.equal(root.mimeType, 'text/html; charset=utf-8');

    const glb = resolveAssetPath(tmpDir, `${APP_ORIGIN}/assets/models/coast-patrol.glb`);
    assert.equal(glb.mimeType, 'model/gltf-binary');

    assert.equal(resolveAssetPath(tmpDir, `${APP_ORIGIN}/../package.json`), null);
    assert.equal(resolveAssetPath(tmpDir, `${APP_ORIGIN}/%2e%2e/package.json`), null);
    assert.equal(resolveAssetPath(tmpDir, `${APP_ORIGIN}/index.html%00.js`), null);
    assert.equal(resolveAssetPath(tmpDir, 'https://example.com/index.html'), null);

    const handler = createAssetHandler(tmpDir);
    const okRes = await handler({ method: 'GET', url: `${APP_ORIGIN}/` });
    assert.equal(okRes.status, 200);
    assert.equal(await okRes.text(), '<h1>Lite City</h1>');

    const headRes = await handler({ method: 'HEAD', url: `${APP_ORIGIN}/assets/models/coast-patrol.glb` });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-type'), 'model/gltf-binary');
    assert.equal(headRes.headers.get('content-length'), '4');

    const missingRes = await handler({ method: 'GET', url: `${APP_ORIGIN}/missing.js` });
    assert.equal(missingRes.status, 404);

    const blockedRes = await handler({ method: 'GET', url: `${APP_ORIGIN}/%2e%2e/secret.txt` });
    assert.equal(blockedRes.status, 403);

    const postRes = await handler({ method: 'POST', url: `${APP_ORIGIN}/` });
    assert.equal(postRes.status, 405);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('updater controller stays inert in unpackaged dev builds', async () => {
  const fake = makeFakeAutoUpdater();
  const controller = createUpdaterController({
    autoUpdater: fake,
    currentVersion: '1.0.0',
    isPackaged: false,
  });

  assert.equal(controller.getState().status, 'unsupported');
  await controller.checkForUpdates();
  assert.equal(fake.checkCalls, 0);
  assert.equal(controller.installUpdate().ok, false);
  controller.dispose();
});

test('updater controller handles check, download progress, install, and silent startup errors', async () => {
  const fake = makeFakeAutoUpdater();
  let clock = 1000;
  const states = [];
  const controller = createUpdaterController({
    autoUpdater: fake,
    currentVersion: '1.0.0',
    isPackaged: true,
    onStateChange: (state) => states.push(state),
    now: () => clock,
  });

  assert.equal(fake.autoDownload, false);
  assert.equal(fake.autoInstallOnAppQuit, true);
  assert.equal(fake.disableWebInstaller, true);

  // Silent startup failure returns cleanly to idle without surfacing an intrusive error.
  fake.checkForUpdates = async () => {
    fake.checkCalls++;
    throw new Error('net::ERR_INTERNET_DISCONNECTED');
  };
  await controller.checkForUpdates({ silent: true });
  assert.equal(controller.getState().status, 'idle');
  assert.equal(controller.getState().message, '');

  // Manual check detects an update and parses HTML release notes.
  fake.checkForUpdates = async () => {
    fake.checkCalls++;
    fake.emit('checking-for-update');
    fake.emit('update-available', {
      version: '1.1.0',
      releaseName: 'Lite City v1.1.0',
      releaseNotes: '<p>Faster harbor shadows</p><p>Bug fixes</p>',
    });
  };
  await controller.checkForUpdates({ silent: false });
  assert.equal(controller.getState().status, 'available');
  assert.equal(controller.getState().availableVersion, '1.1.0');
  assert.equal(controller.getState().releaseNotes, 'Faster harbor shadows\nBug fixes');

  // Download emits throttled progress and transitions to downloaded.
  await controller.downloadUpdate();
  assert.equal(fake.downloadCalls, 1);
  clock += 200;
  fake.emit('download-progress', { percent: 45.2, transferred: 45_000_000, total: 100_000_000, bytesPerSecond: 8_000_000 });
  assert.equal(controller.getState().status, 'downloading');
  assert.equal(Math.round(controller.getState().progress.percent), 45);

  fake.emit('update-downloaded', { version: '1.1.0' });
  assert.equal(controller.getState().status, 'downloaded');

  const installResult = controller.installUpdate();
  assert.equal(installResult.ok, true);
  assert.deepEqual(fake.quitAndInstallArgs, [false, true]);

  controller.dispose();
  assert.equal(fake.listenerCount('update-available'), 0);
  assert.ok(states.length >= 4);
});

test('updater formatting translates errors and release notes cleanly', () => {
  assert.match(friendlyUpdaterError(new Error('HttpError: 404 Not Found')), /No published release metadata/i);
  assert.match(friendlyUpdaterError(new Error('getaddrinfo ENOTFOUND github.com')), /internet connection/i);
  assert.match(friendlyUpdaterError(new Error('sha512 checksum mismatch')), /integrity verification/i);
  assert.equal(formatReleaseNotes([{ version: '1.1.0', note: 'Fixed<br>audio' }]), 'Fixed\naudio');
});

test('windows uninstaller resolver and launcher guard platform, packaging, and spawn', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lite-city-uninstall-'));
  try {
    const exePath = path.join(tmpDir, 'Lite City.exe');
    const uninstallerPath = path.join(tmpDir, DEFAULT_UNINSTALLER_NAME);
    fs.writeFileSync(exePath, '');
    assert.equal(findWindowsUninstaller({ execPath: exePath }), null);

    fs.writeFileSync(uninstallerPath, '');
    assert.equal(findWindowsUninstaller({ execPath: exePath }), uninstallerPath);

    assert.equal(launchUninstaller({ isPackaged: false, platform: 'win32', execPath: exePath }).ok, false);
    assert.equal(launchUninstaller({ isPackaged: true, platform: 'linux', execPath: exePath }).ok, false);

    let spawned = null;
    let unrefCalled = false;
    let launchedPath = null;
    const result = launchUninstaller({
      isPackaged: true,
      platform: 'win32',
      execPath: exePath,
      spawn: (cmd, args, opts) => {
        spawned = { cmd, args, opts };
        return { unref() { unrefCalled = true; } };
      },
      onLaunched: (p) => { launchedPath = p; },
    });

    assert.equal(result.ok, true);
    assert.equal(spawned.cmd, uninstallerPath);
    assert.equal(spawned.opts.detached, true);
    assert.equal(unrefCalled, true);
    assert.equal(launchedPath, uninstallerPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('desktop panel formatters and electron-builder configuration are consistent', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(10 * 1024 * 1024), '10.0 MB');
  assert.equal(
    formatTransferProgress({ percent: 50, transferred: 5 * 1024 * 1024, total: 10 * 1024 * 1024, bytesPerSecond: 2 * 1024 * 1024 }),
    '50% · 5.0 MB / 10.0 MB · 2.0 MB/s',
  );
  assert.deepEqual(describeUpdateBadge({ status: 'available', availableVersion: '1.2.0' }), { label: 'v1.2.0 available', tone: 'warn' });
  assert.deepEqual(describeUpdateBadge({ status: 'downloaded', availableVersion: '1.2.0' }), { label: 'v1.2.0 ready', tone: 'good' });

  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  const builderCfg = JSON.parse(fs.readFileSync(path.resolve('electron-builder.json'), 'utf8'));
  assert.ok(fs.existsSync(path.resolve(pkg.main)), 'package.json main entry must exist');
  assert.ok(fs.existsSync(path.resolve(builderCfg.win.icon)), 'Windows icon must exist');
  assert.ok(fs.existsSync(path.resolve(builderCfg.nsis.include)), 'NSIS include script must exist');
  assert.equal(builderCfg.publish[0].provider, 'github');
  assert.equal(builderCfg.publish[0].owner, 'dcquijano');
  assert.equal(builderCfg.publish[0].repo, 'Lite-City');
});
