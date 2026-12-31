import { join } from 'node:path';
import { app, BrowserWindow, type BrowserWindowConstructorOptions, screen } from 'electron';

const OVERLAY = { width: 340, widthWithPet: 440, height: 176, heightWithTask: 212, margin: 16 };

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

/** The time's-up window: small, above other apps, in the corner of the screen in use. */
export function createOverlay(background: string, withPet: boolean, withTask: boolean): BrowserWindow {
  const { margin } = OVERLAY;
  const height = withTask ? OVERLAY.heightWithTask : OVERLAY.height;
  const width = withPet ? OVERLAY.widthWithPet : OVERLAY.width;
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const window = open('overlay', {
    width,
    height,
    x: workArea.x + workArea.width - width - margin,
    y: workArea.y + workArea.height - height - margin,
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
  // Shown without focus, so that typing in another app carries on there.
  window.once('ready-to-show', () => window.showInactive());
  return window;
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
