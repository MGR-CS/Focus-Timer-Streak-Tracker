import { isReadyMade, MAX_PALETTE_NAME } from '../../core/settings/settings.js';
import { fromHex } from '../../core/theme/colour.js';
import { PALETTE_NAMES, PALETTES, type Theme } from '../../core/theme/palettes.js';
import { customTheme } from '../../core/theme/theme.js';
import { CUSTOM_IDS, type CustomId, type CustomPalette, PALETTE_IDS, type PaletteId, type Settings } from '../../core/types.js';

const UNCHANGED = { page: -1, panel: -1, text: -1, focus: -1, rest: -1 } as const;

/** Each colour that can be changed, its name for the user, and the theme colour it stands for. */
const COLOURS = [
  ['page', 'Background', 'page'],
  ['panel', 'Panel', 'panel'],
  ['text', 'Text', 'ink'],
  ['focus', 'Focus bar color', 'focus'],
  ['rest', 'Break time bar color', 'rest'],
] as const;

const usualName = (id: CustomId): string => `Custom ${CUSTOM_IDS.indexOf(id) + 1}`;
const nameOf = (id: CustomId, custom: CustomPalette | null): string => custom?.name.trim() || usualName(id);

/** Ready to save: a name left blank goes back to the usual one. */
export function withNames(customs: Settings['customPalettes']): Settings['customPalettes'] {
  const named = (id: CustomId): CustomPalette | null => {
    const custom = customs[id];
    return custom && { ...custom, name: nameOf(id, custom) };
  };
  return { custom1: named('custom1'), custom2: named('custom2'), custom3: named('custom3') };
}

function Swatch({ theme }: { readonly theme: Theme | null }) {
  if (theme === null) return <span className="swatch unused" aria-hidden="true" />;
  return (
    <span className="swatch" aria-hidden="true">
      {COLOURS.map(([key, , part]) => (
        <i key={key} style={{ background: theme[part] }} />
      ))}
    </span>
  );
}

interface Props {
  readonly draft: Settings;
  readonly change: (part: Partial<Settings>) => void;
}

export function AppearanceSettings({ draft, change }: Props) {
  const { palette, customPalettes } = draft;
  const chosen = isReadyMade(palette) ? null : palette;
  const custom = chosen && customPalettes[chosen];

  /** A custom palette that was never used starts as a copy of what is on screen. */
  const choose = (id: CustomId): void => {
    const start: CustomPalette = custom ?? { name: '', base: isReadyMade(palette) ? palette : 'midnight', ...UNCHANGED };
    change({
      palette: id,
      customPalettes: { ...customPalettes, [id]: customPalettes[id] ?? { ...start, name: usualName(id) } },
    });
  };
  const edit = (part: Partial<CustomPalette>): void => {
    if (chosen !== null && custom !== null) change({ customPalettes: { ...customPalettes, [chosen]: { ...custom, ...part } } });
  };

  return (
    <fieldset>
      <legend>Appearance</legend>
      <div className="palettes" role="radiogroup" aria-label="Palette">
        {PALETTE_IDS.map((id) => (
          <label key={id}>
            <input type="radio" name="palette" checked={palette === id} onChange={() => change({ palette: id })} />
            <Swatch theme={PALETTES[id]} />
            <span>{PALETTE_NAMES[id]}</span>
          </label>
        ))}
        {CUSTOM_IDS.map((id) => (
          <label key={id}>
            <input type="radio" name="palette" checked={palette === id} onChange={() => choose(id)} />
            <Swatch theme={customPalettes[id] && customTheme(customPalettes[id])} />
            <span>{nameOf(id, customPalettes[id])}</span>
          </label>
        ))}
      </div>

      {custom !== null && (
        <>
          <label>
            <span>Palette name</span>
            <input
              type="text"
              maxLength={MAX_PALETTE_NAME}
              value={custom.name}
              onChange={(event) => edit({ name: event.target.value })}
            />
          </label>
          <label>
            <span>Based on</span>
            <select value={custom.base} onChange={(event) => edit({ base: event.target.value as PaletteId, ...UNCHANGED })}>
              {PALETTE_IDS.map((id) => (
                <option key={id} value={id}>
                  {PALETTE_NAMES[id]}
                </option>
              ))}
            </select>
          </label>
          {COLOURS.map(([key, name, part]) => (
            <label key={key}>
              <input
                type="color"
                value={customTheme(custom)[part]}
                onChange={(event) => edit({ [key]: fromHex(event.target.value) })}
              />
              <span>{name}</span>
            </label>
          ))}
          {COLOURS.some(([key]) => custom[key] >= 0) && (
            <div>
              <button type="button" onClick={() => edit(UNCHANGED)}>
                Reset colors
              </button>
            </div>
          )}
        </>
      )}

      <label className="check">
        <input type="checkbox" checked={draft.plainFont} onChange={(event) => change({ plainFont: event.target.checked })} />
        <span>Use a plain font</span>
      </label>
    </fieldset>
  );
}
