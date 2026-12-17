import fs from 'node:fs';
import path from 'node:path';
import { spawn as defaultSpawn } from 'node:child_process';

export const DEFAULT_UNINSTALLER_NAME = 'Uninstall Lite City.exe';

/**
 * Locate the NSIS uninstaller executable inside the installed application folder.
 * Strictly inspects the immediate install directory next to the running binary.
 */
export function findWindowsUninstaller({
  execPath,
  existsSync = fs.existsSync,
  readdirSync = fs.readdirSync,
} = {}) {
  if (!execPath || typeof execPath !== 'string') return null;
  const installDir = path.dirname(execPath);
  const preferred = path.join(installDir, DEFAULT_UNINSTALLER_NAME);
  if (existsSync(preferred)) return preferred;

  try {
    const entries = readdirSync(installDir);
    const match = entries.find((name) => /^uninstall.*\.exe$/i.test(name));
    if (!match) return null;
    const candidate = path.join(installDir, match);
    return existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * Launch the Windows NSIS uninstaller detached and request the running app to exit
 * so Windows can remove the installation directory cleanly without locked files.
 */
export function launchUninstaller({
  isPackaged,
  platform = process.platform,
  execPath = process.execPath,
  spawn = defaultSpawn,
  existsSync = fs.existsSync,
  readdirSync = fs.readdirSync,
  onLaunched = () => {},
} = {}) {
  if (platform !== 'win32') {
    return {
      ok: false,
      message: 'Built-in uninstaller launch is supported on Windows installations.',
    };
  }
  if (!isPackaged) {
    return {
      ok: false,
      message: 'Uninstall is only available in the installed desktop app.',
    };
  }

  const uninstallerPath = findWindowsUninstaller({ execPath, existsSync, readdirSync });
  if (!uninstallerPath) {
    return {
      ok: false,
      message: 'Uninstaller executable was not found. Remove Lite City from Windows Settings → Installed apps.',
    };
  }

  try {
    const child = spawn(uninstallerPath, [], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child?.unref?.();
    onLaunched(uninstallerPath);
    return { ok: true, uninstallerPath };
  } catch (error) {
    return {
      ok: false,
      message: `Could not launch uninstaller: ${error?.message || String(error)}`,
    };
  }
}
