import { uiIcon } from './icons.js';
import { createAndroidBridge, isAndroidApp } from './AndroidApp.js';

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

const $ = (id) => document.getElementById(id);

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatTransferProgress(progress) {
  if (!progress) return '';
  const pct = Math.max(0, Math.min(100, Math.round(Number(progress.percent) || 0)));
  const parts = [`${pct}%`];
  if (progress.total > 0) {
    parts.push(`${formatBytes(progress.transferred)} / ${formatBytes(progress.total)}`);
  }
  if (progress.bytesPerSecond > 0) {
    parts.push(`${formatBytes(progress.bytesPerSecond)}/s`);
  }
  return parts.join(' · ');
}

export function describeUpdateBadge(state) {
  switch (state?.status) {
    case 'checking':
      return { label: 'Checking…', tone: 'info' };
    case 'available':
      return { label: `v${state.availableVersion || 'New'} available`, tone: 'warn' };
    case 'downloading':
      return { label: `Downloading ${Math.round(state.progress?.percent || 0)}%`, tone: 'info' };
    case 'downloaded':
      return { label: `v${state.availableVersion || 'Update'} ready`, tone: 'good' };
    case 'not-available':
      return { label: 'Up to date', tone: 'good' };
    case 'error':
      return { label: 'Update error', tone: 'bad' };
    case 'unsupported':
      return { label: 'Dev build', tone: 'info' };
    default:
      return { label: 'Ready', tone: 'info' };
  }
}

/**
 * Wires desktop-only UI (auto-updater, version readout, release notes, uninstall & quit)
 * when running inside the Electron shell (`window.liteCityDesktop`).
 * Stays completely dormant in standard web browsers.
 */
export class DesktopPanel {
  constructor(ui) {
    this.ui = ui;
    this.game = ui.game;
    this.api = typeof window !== 'undefined' ? window.liteCityDesktop : null;
    if (!this.api && isAndroidApp()) this.api = createAndroidBridge(APP_VERSION);
    this.info = null;
    this.state = null;
    this.unsubscribe = null;
    if (!this.api?.isDesktop) return;
    this.mount();
  }

  mount() {
    const quitBtn = $('btn-quit-desktop');
    const desktopTabBtn = $('tab-btn-desktop');
    const mainBar = $('desktop-main-update');
    if (quitBtn && this.api.canQuit !== false) {
      quitBtn.insertAdjacentHTML('afterbegin', uiIcon('power'));
      quitBtn.classList.remove('hidden');
      quitBtn.addEventListener('click', () => {
        this.game.audio.init();
        this.game.audio.click();
        void this.api.quitApp();
      });
    }
    desktopTabBtn?.classList.remove('hidden');
    mainBar?.classList.remove('hidden');
    if (this.api.platform === 'android') {
      $('btn-desktop-uninstall')?.closest('.row')?.classList.add('hidden');
      // Quietly look for a newer APK shortly after launch.
      setTimeout(() => void this.api.checkForUpdates({ silent: true }), 5000);
    }

    const bindClick = (id, fn) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('click', () => {
        this.game.audio.init();
        this.game.audio.click();
        fn();
      });
    };

    $('btn-desktop-check')?.insertAdjacentHTML('afterbegin', uiIcon('refresh'));
    $('btn-desktop-download')?.insertAdjacentHTML('afterbegin', uiIcon('download'));
    $('btn-desktop-uninstall')?.insertAdjacentHTML('afterbegin', uiIcon('trash'));

    bindClick('btn-desktop-check', () => void this.api.checkForUpdates());
    bindClick('btn-desktop-download', () => void this.api.downloadUpdate());
    bindClick('btn-desktop-install', () => void this.installNow());
    bindClick('btn-desktop-releases', () => void this.api.openReleasePage());
    bindClick('btn-main-update-action', () => void this.handleMainUpdateAction());
    bindClick('btn-desktop-uninstall', () => this.confirmUninstall());

    this.unsubscribe = this.api.onUpdateState((state) => {
      this.state = state;
      this.render();
    });

    void this.hydrate();
  }

  async hydrate() {
    try {
      const [info, state] = await Promise.all([
        this.api.getInfo(),
        this.api.getUpdateState(),
      ]);
      this.info = info;
      this.state = state;
      this.render();
    } catch (error) {
      const msg = $('desktop-update-msg');
      if (msg) msg.textContent = `Desktop bridge unavailable: ${error?.message || String(error)}`;
    }
  }

  async handleMainUpdateAction() {
    const status = this.state?.status;
    if (status === 'available') {
      await this.api.downloadUpdate();
    } else if (status === 'downloaded') {
      await this.installNow();
    } else if (status !== 'checking' && status !== 'downloading') {
      await this.api.checkForUpdates();
    }
  }

  async installNow() {
    const result = await this.api.installUpdate();
    if (result && !result.ok && result.message) {
      const msg = $('desktop-update-msg');
      if (msg) msg.textContent = result.message;
    }
  }

  confirmUninstall() {
    this.ui.confirm(
      'Uninstall Lite City?',
      'This will close the game and launch the Windows uninstaller. You can choose whether to keep or remove your saved progress during uninstall.',
      async () => {
        const msg = $('desktop-uninstall-msg');
        const result = await this.api.uninstallApp();
        if (result && !result.ok && msg) {
          msg.textContent = result.message || 'Could not start the uninstaller.';
        }
      },
    );
  }

  render() {
    const version = this.info?.version || this.state?.currentVersion || '1.0.0';
    const state = this.state || { status: 'idle', currentVersion: version, packaged: !!this.info?.packaged };
    const badge = describeUpdateBadge(state);
    const pct = Math.max(0, Math.min(100, Number(state.progress?.percent) || 0));
    const transferText = formatTransferProgress(state.progress);

    // Settings → Desktop tab
    const versionEl = $('desktop-version');
    if (versionEl) versionEl.textContent = `v${version}`;

    const badgeEl = $('desktop-update-badge');
    if (badgeEl) {
      badgeEl.textContent = badge.label;
      badgeEl.className = `badge ${badge.tone}`;
    }

    const msgEl = $('desktop-update-msg');
    if (msgEl) {
      msgEl.textContent = state.status === 'downloading' && transferText
        ? `Downloading v${state.availableVersion || 'update'} (${transferText})`
        : state.message || 'Updates are delivered from GitHub Releases.';
    }

    const progressWrap = $('desktop-progress-wrap');
    const progressFill = $('desktop-progress-fill');
    const showProgress = state.status === 'downloading' || state.status === 'downloaded';
    progressWrap?.classList.toggle('hidden', !showProgress);
    if (progressFill) progressFill.style.width = `${pct}%`;

    const notesEl = $('desktop-release-notes');
    if (notesEl) {
      const hasNotes = !!state.releaseNotes && (state.status === 'available' || state.status === 'downloading' || state.status === 'downloaded');
      notesEl.classList.toggle('hidden', !hasNotes);
      notesEl.textContent = hasNotes ? state.releaseNotes : '';
    }

    const checkBtn = $('btn-desktop-check');
    const downloadBtn = $('btn-desktop-download');
    const installBtn = $('btn-desktop-install');
    if (checkBtn) {
      checkBtn.disabled = !state.packaged || state.status === 'checking' || state.status === 'downloading';
      checkBtn.classList.toggle('hidden', state.status === 'downloaded');
    }
    if (downloadBtn) {
      const canDownload = state.packaged && (state.status === 'available' || (state.status === 'error' && !!state.availableVersion));
      downloadBtn.classList.toggle('hidden', !canDownload);
      downloadBtn.disabled = !canDownload;
    }
    if (installBtn) {
      const canInstall = state.packaged && state.status === 'downloaded';
      installBtn.classList.toggle('hidden', !canInstall);
      installBtn.disabled = !canInstall;
    }

    const uninstallBtn = $('btn-desktop-uninstall');
    const uninstallMsg = $('desktop-uninstall-msg');
    if (uninstallBtn && this.info) {
      uninstallBtn.disabled = !this.info.canUninstall;
      if (uninstallMsg && !this.info.canUninstall && !uninstallMsg.textContent) {
        uninstallMsg.textContent = this.info.packaged
          ? 'Use Windows Settings → Installed apps to remove Lite City.'
          : 'Uninstall is active in installed Windows builds.';
      }
    }

    // Main menu subtle desktop strip
    const mainVer = $('desktop-main-version');
    if (mainVer) mainVer.textContent = `Desktop v${version}`;

    const mainText = $('desktop-main-status');
    const mainAction = $('btn-main-update-action');
    const mainBarWrap = $('desktop-main-progress');
    const mainBarFill = $('desktop-main-progress-fill');

    if (mainText && mainAction) {
      if (state.status === 'available') {
        mainText.textContent = `Update v${state.availableVersion} ready to download`;
        mainAction.textContent = 'Download update';
        mainAction.classList.remove('hidden');
        mainAction.disabled = false;
      } else if (state.status === 'downloading') {
        mainText.textContent = `Downloading v${state.availableVersion || 'update'} · ${transferText || `${Math.round(pct)}%`}`;
        mainAction.classList.add('hidden');
      } else if (state.status === 'downloaded') {
        mainText.textContent = `Update v${state.availableVersion || ''} downloaded`;
        mainAction.textContent = 'Restart & install';
        mainAction.classList.remove('hidden');
        mainAction.disabled = false;
      } else if (state.status === 'checking') {
        mainText.textContent = 'Checking for updates…';
        mainAction.classList.add('hidden');
      } else if (state.status === 'not-available') {
        mainText.textContent = 'Up to date';
        mainAction.textContent = 'Check updates';
        mainAction.classList.remove('hidden');
        mainAction.disabled = false;
      } else if (state.status === 'error') {
        mainText.textContent = state.message || 'Update check failed';
        mainAction.textContent = 'Retry';
        mainAction.classList.remove('hidden');
        mainAction.disabled = false;
      } else if (!state.packaged) {
        mainText.textContent = 'Development build';
        mainAction.classList.add('hidden');
      } else {
        mainText.textContent = '';
        mainAction.textContent = 'Check updates';
        mainAction.classList.remove('hidden');
        mainAction.disabled = false;
      }
    }

    mainBarWrap?.classList.toggle('hidden', state.status !== 'downloading');
    if (mainBarFill) mainBarFill.style.width = `${pct}%`;
  }

  dispose() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}
