import type { FocusTimerApi } from '../../shared/ipc.js';

declare global {
  interface Window {
    /** Provided by src/preload. */
    readonly focusTimer: FocusTimerApi;
  }
}
