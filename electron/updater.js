const PROGRESS_MIN_INTERVAL_MS = 150;

export function formatReleaseNotes(notes) {
  if (!notes) return '';
  const raw = Array.isArray(notes)
    ? notes.map((entry) => (typeof entry === 'string' ? entry : entry?.note || '')).filter(Boolean).join('\n')
    : String(notes);
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function friendlyUpdaterError(error) {
  const raw = error?.message ? String(error.message) : String(error || 'Unknown update error.');
  const lower = raw.toLowerCase();
  if (lower.includes('enotfound') || lower.includes('err_internet_disconnected') || lower.includes('network')) {
    return 'Could not reach GitHub Releases. Check your internet connection and try again.';
  }
  if (lower.includes('etimedout') || lower.includes('timeout')) {
    return 'Update check timed out. Try again in a moment.';
  }
  if (lower.includes('404') || lower.includes('no published versions') || lower.includes('cannot find latest')) {
    return 'No published release metadata found yet on GitHub Releases.';
  }
  if (lower.includes('403') || lower.includes('rate limit')) {
    return 'GitHub rate limit reached. Try checking again shortly.';
  }
  if (lower.includes('sha512') || lower.includes('checksum') || lower.includes('signature')) {
    return 'Downloaded update failed integrity verification and was discarded.';
  }
  return raw.split('\n')[0].slice(0, 180);
}

/**
 * State machine and coordinator around `electron-updater`'s `autoUpdater`.
 * Dependency-injected so every state transition and error path is unit testable.
 */
export function createUpdaterController({
  autoUpdater,
  currentVersion,
  isPackaged,
  onStateChange = () => {},
  startupDelayMs = 4500,
  now = () => Date.now(),
}) {
  let state = {
    status: isPackaged ? 'idle' : 'unsupported',
    currentVersion,
    availableVersion: null,
    releaseName: null,
    releaseNotes: '',
    progress: null,
    message: isPackaged ? '' : 'Automatic updates are available in the installed desktop app.',
    checkedAt: null,
    packaged: !!isPackaged,
  };

  let silentCheck = false;
  let lastProgressEmit = 0;
  let lastProgressPercent = -1;
  let startupTimer = null;
  let disposed = false;

  const snapshot = () => ({
    ...state,
    progress: state.progress ? { ...state.progress } : null,
  });

  const emit = (patch) => {
    state = { ...state, ...patch };
    const snap = snapshot();
    onStateChange(snap);
    return snap;
  };

  const listeners = [];
  const bind = (event, handler) => {
    autoUpdater?.on?.(event, handler);
    listeners.push([event, handler]);
  };

  if (autoUpdater && isPackaged) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    if ('disableWebInstaller' in autoUpdater) {
      autoUpdater.disableWebInstaller = true;
    }

    bind('checking-for-update', () => {
      emit({
        status: 'checking',
        progress: null,
        message: 'Checking GitHub Releases for updates…',
      });
    });

    bind('update-available', (info) => {
      silentCheck = false;
      const version = info?.version || null;
      emit({
        status: 'available',
        availableVersion: version,
        releaseName: info?.releaseName || (version ? `v${version}` : null),
        releaseNotes: formatReleaseNotes(info?.releaseNotes),
        progress: null,
        checkedAt: now(),
        message: version ? `Update v${version} is available.` : 'An update is available.',
      });
    });

    bind('update-not-available', () => {
      silentCheck = false;
      emit({
        status: 'not-available',
        availableVersion: null,
        releaseName: null,
        releaseNotes: '',
        progress: null,
        checkedAt: now(),
        message: `You are running the latest version (v${currentVersion}).`,
      });
    });

    bind('download-progress', (info) => {
      const percent = Math.max(0, Math.min(100, Number(info?.percent) || 0));
      const t = now();
      const rounded = Math.floor(percent);
      if (percent < 100 && rounded === lastProgressPercent && t - lastProgressEmit < PROGRESS_MIN_INTERVAL_MS) {
        return;
      }
      lastProgressEmit = t;
      lastProgressPercent = rounded;
      emit({
        status: 'downloading',
        progress: {
          percent,
          transferred: Number(info?.transferred) || 0,
          total: Number(info?.total) || 0,
          bytesPerSecond: Number(info?.bytesPerSecond) || 0,
        },
        message: `Downloading v${state.availableVersion || 'update'}… ${Math.round(percent)}%`,
      });
    });

    bind('update-downloaded', (info) => {
      silentCheck = false;
      const version = info?.version || state.availableVersion;
      emit({
        status: 'downloaded',
        availableVersion: version,
        releaseName: info?.releaseName || state.releaseName || (version ? `v${version}` : null),
        releaseNotes: formatReleaseNotes(info?.releaseNotes) || state.releaseNotes,
        progress: {
          percent: 100,
          transferred: state.progress?.total || 0,
          total: state.progress?.total || 0,
          bytesPerSecond: 0,
        },
        message: version
          ? `Update v${version} downloaded. Restart to install.`
          : 'Update downloaded. Restart to install.',
      });
    });

    bind('error', (error) => {
      if (silentCheck) {
        silentCheck = false;
        emit({ status: 'idle', progress: null, message: '' });
        return;
      }
      emit({
        status: 'error',
        progress: null,
        message: friendlyUpdaterError(error),
      });
    });
  }

  async function checkForUpdates({ silent = false } = {}) {
    if (disposed || !isPackaged || !autoUpdater) return snapshot();
    if (state.status === 'checking' || state.status === 'downloading') {
      return snapshot();
    }
    silentCheck = !!silent;
    try {
      await autoUpdater.checkForUpdates();
    } catch (error) {
      if (silentCheck) {
        silentCheck = false;
        return emit({ status: 'idle', progress: null, message: '' });
      }
      return emit({
        status: 'error',
        progress: null,
        message: friendlyUpdaterError(error),
      });
    }
    return snapshot();
  }

  async function downloadUpdate() {
    if (disposed || !isPackaged || !autoUpdater) return snapshot();
    if (state.status === 'downloading' || state.status === 'downloaded') {
      return snapshot();
    }
    if (!state.availableVersion) {
      return emit({
        status: 'error',
        message: 'Check for updates before starting a download.',
      });
    }
    silentCheck = false;
    lastProgressEmit = 0;
    lastProgressPercent = -1;
    emit({
      status: 'downloading',
      progress: { percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 },
      message: `Starting download for v${state.availableVersion}…`,
    });
    try {
      await autoUpdater.downloadUpdate();
    } catch (error) {
      return emit({
        status: 'error',
        progress: null,
        message: friendlyUpdaterError(error),
      });
    }
    return snapshot();
  }

  function installUpdate() {
    if (disposed || !isPackaged || !autoUpdater) {
      return { ok: false, message: 'Updates can only be installed in the packaged desktop app.' };
    }
    if (state.status !== 'downloaded') {
      return { ok: false, message: 'No downloaded update is ready to install.' };
    }
    autoUpdater.quitAndInstall(false, true);
    return { ok: true };
  }

  function scheduleStartupCheck() {
    if (disposed || !isPackaged || startupTimer) return;
    startupTimer = setTimeout(() => {
      startupTimer = null;
      if (!disposed) void checkForUpdates({ silent: true });
    }, startupDelayMs);
    startupTimer.unref?.();
  }

  function dispose() {
    disposed = true;
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    for (const [event, handler] of listeners) {
      autoUpdater?.removeListener?.(event, handler);
    }
    listeners.length = 0;
  }

  return {
    getState: snapshot,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    scheduleStartupCheck,
    dispose,
  };
}
