const REPO = 'dcquijano/Lite-City';
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_URL = `https://github.com/${REPO}/releases`;

/** True inside the Capacitor Android shell. */
export function isAndroidApp() {
  try {
    return !!window.Capacitor?.isNativePlatform?.() && window.Capacitor.getPlatform?.() === 'android';
  } catch {
    return false;
  }
}

/** Numeric semver comparison (`v1.10.0` > `1.9.3`). Returns 1, 0 or -1. */
export function compareVersions(a, b) {
  const parse = (v) => String(v || '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Picks the newest installable APK out of a GitHub release payload, or null when it is not newer. */
export function pickAndroidUpdate(release, currentVersion) {
  if (!release || release.draft || release.prerelease) return null;
  const version = String(release.tag_name || '').replace(/^v/i, '');
  if (!version || compareVersions(version, currentVersion) <= 0) return null;
  const apk = (release.assets || []).find((asset) => /\.apk$/i.test(asset.name || ''));
  if (!apk?.browser_download_url) return null;
  return { version, url: apk.browser_download_url, size: apk.size || 0, notes: String(release.body || '').trim() };
}

async function openExternal(url) {
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url });
}

/**
 * Presents the Android build through the same bridge the Electron app exposes, so the Settings → App
 * panel works unchanged. Android installs APKs through the system installer, so "download" hands the
 * file to the system browser and the user confirms the install.
 */
export function createAndroidBridge(currentVersion, fetchImpl = (...args) => fetch(...args)) {
  const listeners = new Set();
  let update = null;
  let state = {
    status: 'idle',
    currentVersion,
    availableVersion: null,
    releaseNotes: '',
    progress: null,
    message: 'Updates are delivered from GitHub Releases. To uninstall, touch and hold the Lite City icon.',
    packaged: true,
  };
  const set = (patch) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener({ ...state });
    return { ...state };
  };

  return {
    isDesktop: true,
    platform: 'android',
    canQuit: false,
    getInfo: async () => ({
      version: currentVersion, packaged: true, platform: 'android', canUninstall: false, releaseUrl: RELEASES_URL,
    }),
    getUpdateState: async () => ({ ...state }),
    onUpdateState: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async checkForUpdates({ silent = false } = {}) {
      if (state.status === 'checking') return { ...state };
      const before = { ...state };
      set({ status: 'checking', message: 'Checking GitHub Releases for updates…' });
      try {
        const response = await fetchImpl(LATEST_URL, { headers: { Accept: 'application/vnd.github+json' } });
        if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
        update = pickAndroidUpdate(await response.json(), currentVersion);
      } catch (error) {
        update = null;
        if (silent) return set({ status: before.status === 'checking' ? 'idle' : before.status, message: before.message });
        return set({ status: 'error', message: 'Could not reach GitHub Releases. Check your connection and try again.' });
      }
      if (!update) {
        return set({
          status: 'not-available', availableVersion: null, releaseNotes: '',
          message: `You are running the latest version (v${currentVersion}).`,
        });
      }
      return set({
        status: 'available', availableVersion: update.version, releaseNotes: update.notes,
        message: `Update v${update.version} is available.`,
      });
    },
    async downloadUpdate() {
      if (!update) return { ...state };
      try {
        await openExternal(update.url);
        return set({ message: 'Download started in your browser. Open the APK when it finishes to install the update.' });
      } catch {
        return set({ status: 'error', message: 'Could not open the download. Visit GitHub Releases instead.' });
      }
    },
    installUpdate: async () => ({ ok: false, message: 'Open the downloaded APK to install the update.' }),
    uninstallApp: async () => ({ ok: false, message: 'Touch and hold the Lite City icon, then choose Uninstall.' }),
    openReleasePage: async () => { await openExternal(RELEASES_URL); return { ok: true }; },
    quitApp: async () => ({ ok: false }),
  };
}
