import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, powerMonitor, session } from 'electron';
import { TimerController } from '../core/timer/controller.js';
import { TICK_INTERVAL_MS } from '../core/types.js';
import { channel, SNAPSHOT_CHANNEL } from '../shared/ipc.js';
import { AppHost } from './appHost.js';
import { openDatabase } from './persistence/database.js';
import { SqliteRepository } from './persistence/sqliteRepository.js';
import { SystemClock } from './systemClock.js';

// Two copies must never run the same timer.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void app.whenReady().then(launch);
}

function launch(): void {
  let window: BrowserWindow | null = null;
  let host: AppHost;
  let closeDatabase: () => void;

  const path = join(app.getPath('userData'), 'focus-timer.db');
  try {
    const db = openDatabase(path);
    closeDatabase = () => db.close();
    const repository = new SqliteRepository(db);
    const controller = new TimerController({ clock: new SystemClock(), repository, newId: randomUUID });
    host = new AppHost(controller, repository, (snapshot) => {
      if (window !== null && !window.isDestroyed()) window.webContents.send(SNAPSHOT_CHANNEL, snapshot);
    });
  } catch (error) {
    // Never repair or replace the file: it may hold the only copy of the log.
    const reason = error instanceof Error ? error.message : String(error);
    dialog.showErrorBox('Focus Timer cannot open its data', `${reason}\n\nThe file has not been changed:\n${path}`);
    app.exit(1);
    return;
  }

  for (const [name, answer] of Object.entries(host.api)) {
    ipcMain.handle(channel(name), (_event, ...args: unknown[]) => (answer as (...a: unknown[]) => unknown)(...args));
  }

  const ticking = setInterval(() => host.tick(), TICK_INTERVAL_MS);
  powerMonitor.on('suspend', () => host.pauseIfRunning('SUSPEND'));

  // This app stays offline, but Chromium would fetch spelling dictionaries from Google.
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerLanguages([]);

  window = createWindow();
  // Windows logging off or shutting down does not go through 'before-quit'.
  window.on('session-end', () => host.pauseIfRunning('APP_QUIT'));
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    clearInterval(ticking);
    host.pauseIfRunning('APP_QUIT');
  });
  app.on('will-quit', () => closeDatabase());
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 440,
    height: 660,
    minWidth: 360,
    minHeight: 480,
    title: 'Focus Timer',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  window.once('ready-to-show', () => window.show());

  // The app is one local page: it never opens or visits anything else.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  const devServer = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devServer !== undefined) void window.loadURL(devServer);
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  return window;
}
