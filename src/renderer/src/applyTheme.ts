import '@fontsource/b612/latin-400.css';
import '@fontsource/b612/latin-700.css';
import '@fontsource/jersey-15/latin-400.css';
import '@fontsource/press-start-2p/latin-400.css';
import { luminance } from '../../core/theme/colour.js';
import { resolveTheme } from '../../core/theme/theme.js';
import type { Settings } from '../../core/types.js';

/** Puts the chosen colours and font on the page: styles.css draws everything from these. */
export function applyTheme(settings: Settings): void {
  const root = document.documentElement;
  const theme = resolveTheme(settings);
  for (const [name, colour] of Object.entries(theme)) root.style.setProperty(`--${name}`, colour);
  // For the parts Chromium draws itself, such as the time picker.
  root.style.colorScheme = luminance(theme.page) < 0.18 ? 'dark' : 'light';
  root.classList.toggle('plain-font', settings.plainFont);
}
