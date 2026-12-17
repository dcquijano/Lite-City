import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, protocol, session, shell } from 'electron';
import updaterPkg from 'electron-updater';
import { APP_ORIGIN, APP_SCHEME, createAssetHandler } from './assetServer.js';
import { createUpdaterController } from './updater.js';
import { findWindowsUninstaller, launchUninstaller } from './uninstaller.js';

const { autoUpdater } = updaterPkg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PRELOAD_PATH = path.join(__dirname, 'preload.cjs');
const ICON_PATH = path.join(ROOT_DIR, 'build', 'icon.ico');
const RELEASE_URL = 'https://github.com/dcquijano/Lite-City/releases';
const DEV_URL = process.env.LITE_CITY_DEV_URL || '';

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow = null;
let updater = null;

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:'
      && parsed.hostname === 'github.com'
      && parsed.pathname.startsWith('/dcquijano/Lite-City');
  } catch {
    return false;
  }
}

function isAllowedNavigation(rawUrl) {
  try {
    const targetOrigin = new URL(rawUrl).origin;
    if (DEV_URL && targetOrigin === new URL(DEV_URL).origin) return true;
    return targetOrigin === APP_ORIGIN;
  } catch {
    return false;
  }
}

function broadcastUpdateState(state) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:state', state);
  }
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1366,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    title: 'Lite City — Bayside Harbor',
    backgroundColor: '#07090d',
    icon: ICON_PATH,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.setMenuBarVisibility(false);

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url)) {
      event.preventDefault();
    }
  });

  // Allow F11 / Alt+Enter fullscreen toggle for desktop play.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.alt && input.key === 'Enter')) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  if (DEV_URL) {
    void win.loadURL(DEV_URL);
  } else {
    void win.loadURL(`${APP_ORIGIN}/`);
  }

  return win;
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:get-info', () => ({
    version: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    canUninstall: app.isPackaged
      && process.platform === 'win32'
      && !!findWindowsUninstaller({ execPath: app.getPath('exe') }),
    releaseUrl: RELEASE_URL,
  }));

  ipcMain.handle('updater:get-state', () => updater.getState());
  ipcMain.handle('updater:check', () => updater.checkForUpdates({ silent: false }));
  ipcMain.handle('updater:download', () => updater.downloadUpdate());
  ipcMain.handle('updater:install', () => updater.installUpdate());

  ipcMain.handle('desktop:uninstall', () => launchUninstaller({
    isPackaged: app.isPackaged,
    platform: process.platform,
    execPath: app.getPath('exe'),
    onLaunched: () => {
      const exitTimer = setTimeout(() => app.quit(), 250);
      exitTimer.unref?.();
    },
  }));

  ipcMain.handle('desktop:open-release-page', async () => {
    if (!isAllowedExternalUrl(RELEASE_URL)) return { ok: false };
    await shell.openExternal(RELEASE_URL);
    return { ok: true };
  });

  ipcMain.handle('desktop:quit', () => {
    app.quit();
    return { ok: true };
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.dcquijano.litecity');
    Menu.setApplicationMenu(null);

    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      const origin = webContents?.getURL() || '';
      const allowedOrigin = isAllowedNavigation(origin);
      const allowedPermission = permission === 'pointerLock' || permission === 'fullscreen';
      callback(allowedOrigin && allowedPermission);
    });

    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
      const allowedOrigin = isAllowedNavigation(requestingOrigin || '');
      return allowedOrigin && (permission === 'pointerLock' || permission === 'fullscreen');
    });

    protocol.handle(APP_SCHEME, createAssetHandler(DIST_DIR));

    updater = createUpdaterController({
      autoUpdater,
      currentVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      onStateChange: broadcastUpdateState,
    });

    registerIpcHandlers();
    mainWindow = createMainWindow();
    updater.scheduleStartupCheck();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    updater?.dispose();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
