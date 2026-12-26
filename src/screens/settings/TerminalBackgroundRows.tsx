/**
 * Settings › Themes › Terminal colours: what is painted behind the terminal's text.
 *
 * CDXC:Theming 2026-12-24 DECISION: User (phone Settings page 2), of "From the Terminal page into Themes › Terminal colours, next to the other terminal colours."
 */

import {
  TERMINAL_BACKGROUND_STARTING_COLOR,
  useSettingsStore,
  type TerminalBackgroundMode,
} from '../../settings/store';
import { patchThemeSettings } from '../../settingsSync/settingsSync';
import { useAppearanceIsLight } from '../../theme/useAppearance';
import { HexColourField, PickerRow } from './SettingsControls';

/** The desktop's Terminal background choices (General › Terminal), in its order. */
const TERMINAL_BACKGROUND_ROWS: ReadonlyArray<{ value: TerminalBackgroundMode; label: string }> = [
  { value: 'pure', label: 'Black / white' },
  { value: 'theme', label: 'Follow theme' },
  { value: 'custom', label: 'Custom colour' },
];

/**
 * Terminal background and, for Custom, its colour (`terminalBackgroundMode`, `workspaceBackgroundColor`), of the setup
 * Ghostex shows now: the Dark setup's, or the Light setup's twins (CDXC:Theming 2026-12-03 in ../../theme/setups.ts).
 * Choosing Custom while no colour is set seeds #111111 in the same save, as the desktop does.
 */
export function TerminalBackgroundRows() {
  const light = useAppearanceIsLight();
  const mode = useSettingsStore((state) =>
    light ? state.settings.terminalBackgroundModeLight : state.settings.terminalBackgroundMode,
  );
  const colour = useSettingsStore((state) =>
    light ? state.settings.workspaceBackgroundColorLight : state.settings.workspaceBackgroundColor,
  );
  const modeKey = light ? 'terminalBackgroundModeLight' : 'terminalBackgroundMode';
  const colourKey = light ? 'workspaceBackgroundColorLight' : 'workspaceBackgroundColor';

  return (
    <>
      <PickerRow
        label="Terminal background"
        help={
          light
            ? 'Changes only the terminal while Ghostex is light. Black / white is pure white.'
            : 'Changes only the terminal while Ghostex is dark. Black / white is pure black.'
        }
        options={TERMINAL_BACKGROUND_ROWS}
        value={mode}
        onChange={(value) =>
          patchThemeSettings(
            value === 'custom' && colour === ''
              ? { [modeKey]: value, [colourKey]: TERMINAL_BACKGROUND_STARTING_COLOR }
              : { [modeKey]: value },
          )
        }
      />
      {mode === 'custom' ? (
        <HexColourField
          label="Terminal background colour"
          dependent
          value={colour}
          onChange={(hex) => patchThemeSettings({ [colourKey]: hex })}
        />
      ) : null}
    </>
  );
}
