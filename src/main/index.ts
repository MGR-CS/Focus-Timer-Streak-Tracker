import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { app, type BrowserWindow, dialog, ipcMain, powerMonitor, session } from 'electron';
import { overlayAfter } from '../core/moments.js';
import { petIsShown } from '../core/pet/pet.js';
import { resolveTheme } from '../core/theme/theme.js';
import { TimerController } from '../core/timer/controller.js';
import { type AppSnapshot, TICK_INTERVAL_MS } from '../core/types.js';
import { channel, SNAPSHOT_CHANNEL } from '../shared/ipc.js';
import { AppHost } from './appHost.js';
import { openDatabase } from './persistence/database.js';
import { SqliteRepository } from './persistence/sqliteRepository.js';
import { SystemClock } from './systemClock.js';
import { createMainWindow, createOverlay } from './windows.js';

// Two copies must never run the same timer.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void app.whenReady().then(launch);
}

function launch(): void {
  let window: BrowserWindow | null = null;
  let overlay: BrowserWindow | null = null;
  let latest: AppSnapshot | null = null;
  let host: AppHost;
  let background: () => string;
  let closeDatabase: () => void;

  const path = join(app.getPath('userData'), 'focus-timer.db');
  try {
    const db = openDatabase(path);
    closeDatabase = () => db.close();
    const repository = new SqliteRepository(db);
    const controller = new TimerController({ clock: new SystemClock(), repository, newId: randomUUID });
    background = () => resolveTheme(controller.getSettings()).page;
    host = new AppHost(controller, repository, (snapshot) => {
      for (const target of [window, overlay]) target?.webContents.send(SNAPSHOT_CHANNEL, snapshot);

      const wanted = overlayAfter(overlay !== null, latest, snapshot) && controller.getSettings().overlayEnabled;
      latest = snapshot;
      if (!wanted) overlay?.destroy();
      else if (overlay === null) {
        overlay = createOverlay(
          background(),
          petIsShown(snapshot.pet, controller.getSettings()),
          snapshot.currentTaskId !== null,
        );
        // Also how the window's own close button works: it simply closes itself.
        overlay.on('closed', () => (overlay = null));
      } else overlay.moveTop();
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

  window = createMainWindow(background());
  // The time's-up window must not keep the app alive by itself.
  window.on('closed', () => {
    window = null;
    app.quit();
  });
  // Windows logging off or shutting down does not go through 'before-quit'.
  window.on('session-end', () => host.pauseIfRunning('APP_QUIT'));
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });

  app.on('before-quit', () => {
    clearInterval(ticking);
    host.pauseIfRunning('APP_QUIT');
  });
  app.on('will-quit', () => closeDatabase());
}
