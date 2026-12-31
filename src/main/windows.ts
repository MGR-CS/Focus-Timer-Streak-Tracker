import { join } from 'node:path';
import { app, BrowserWindow, type BrowserWindowConstructorOptions, screen } from 'electron';

const OVERLAY = { width: 340, wideWidth: 440, height: 176, heightWithTask: 212, margin: 16 };

/** `background` fills the window until its page is drawn. */
export function createMainWindow(background: string): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay();
  const window = open('index', {
    width: 440,
    // Room for the title bar on small screens, where the picture gives way.
    height: Math.min(700, workArea.height - 48),
    useContentSize: true,
    minWidth: 360,
    minHeight: 480,
    title: 'Focus Timer',
    backgroundColor: background,
  });
  window.once('ready-to-show', () => window.show());
  return window;
}

/** The time's-up window, not shown yet. */
export function createOverlay(background: string): BrowserWindow {
  const window = open('overlay', {
    width: OVERLAY.width,
    height: OVERLAY.height,
    title: 'Time is up - Focus Timer',
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    backgroundColor: background,
  });
  window.setAlwaysOnTop(true, 'screen-saver');
  return window;
}

export interface OverlayContents {
  readonly pet: boolean;
  readonly task: boolean;
  /** Has a button more. */
  readonly onBreak: boolean;
}

/** Sized for its contents, in the corner of the screen in use. */
export function placeOverlay(window: BrowserWindow, contents: OverlayContents): void {
  const { margin } = OVERLAY;
  const width = contents.pet || contents.onBreak ? OVERLAY.wideWidth : OVERLAY.width;
  const height = contents.task ? OVERLAY.heightWithTask : OVERLAY.height;
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  window.setBounds({
    x: workArea.x + workArea.width - width - margin,
    y: workArea.y + workArea.height - height - margin,
    width,
    height,
  });
}

function open(page: 'index' | 'overlay', options: BrowserWindowConstructorOptions): BrowserWindow {
  const window = new BrowserWindow({
    ...options,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // Time must be up on time, also behind other windows.
      backgroundThrottling: false,
    },
  });

  // Each window is one local page: it never opens or visits anything else.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  const devServer = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devServer !== undefined) void window.loadURL(`${devServer}/${page}.html`);
  else void window.loadFile(join(import.meta.dirname, `../renderer/${page}.html`));
  return window;
}
