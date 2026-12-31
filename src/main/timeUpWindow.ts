import type { BrowserWindow } from 'electron';
import { createOverlay, type OverlayContents, placeOverlay } from './windows.js';

/** If the page cannot say that it is ready, an empty window late is still better than none. */
const GIVE_UP_MS = 1_500;

/**
 * The time's-up window. Opening one takes a moment, and longer on a busy
 * computer, so it is made ready unseen and shown once its contents are drawn.
 */
export class TimeUpWindow {
  private window: BrowserWindow | null = null;
  private state: 'prepared' | 'opening' | 'open' = 'prepared';

  constructor(private readonly background: () => string) {}

  /** Also while it is about to appear. */
  get isOpen(): boolean {
    return this.window !== null && this.state !== 'prepared';
  }

  send(channel: string, message: unknown): void {
    this.window?.webContents.send(channel, message);
  }

  prepare(): void {
    if (this.window !== null) return;
    const window = createOverlay(this.background());
    this.window = window;
    this.state = 'prepared';
    // Also how the window's own close button works: it simply closes itself.
    window.on('closed', () => {
      if (this.window === window) this.window = null;
    });
  }

  open(contents: OverlayContents): void {
    this.prepare();
    const window = this.window!;
    if (this.state !== 'prepared') {
      window.moveTop();
      return;
    }
    this.state = 'opening';
    placeOverlay(window, contents);
    setTimeout(() => this.reveal(window), GIVE_UP_MS);
  }

  /** The page has drawn the latest snapshot. */
  drawn(): void {
    if (this.window !== null) this.reveal(this.window);
  }

  close(): void {
    const { window } = this;
    this.window = null;
    window?.destroy();
  }

  private reveal(window: BrowserWindow): void {
    if (this.window !== window || this.state !== 'opening') return;
    this.state = 'open';
    // Shown without focus, so that typing in another app carries on there.
    window.showInactive();
    window.moveTop();
    window.webContents.invalidate();
  }
}
