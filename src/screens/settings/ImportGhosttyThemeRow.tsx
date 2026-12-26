/**
 * Terminal palette in dark mode / in light mode › Import Ghostty theme: adds a palette from a Ghostty theme file on
 * this phone to the list it sits above (offered in both setups).
 *
 * CDXC:Settings 2026-12-24 WHY: phone Settings page 2 had it leaving the phone because "a theme imported on the computer still syncs here". It does not: a computer imports only fonts and cursor from Ghostty and has no `importedTerminalPalettes`, so this row is the only way to use a theme file. It moved off the Themes page instead of going.
 */

import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';

import { showAlert } from '../../components/common/dialog/alert';
import { useSettingsStore } from '../../settings/store';
import { GhosttyImportError, importGhosttyTheme } from '../../theme/importGhostty';
import { LinkRow } from './SettingsControls';

export function ImportGhosttyThemeRow() {
  const hydrated = useSettingsStore((state) => state.hydrated);
  const [importing, setImporting] = useState(false);
  const picking = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const importPalette = async (): Promise<void> => {
    if (picking.current || !hydrated) return;
    picking.current = true;
    setImporting(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (asset === undefined || !asset.uri.startsWith('file://')) {
        throw new Error('No local file');
      }
      const file = new File(asset.uri);
      let text: string;
      try {
        if (!active.current) return;
        text = await file.text();
      } finally {
        file.delete();
      }
      if (!active.current) return;
      const state = useSettingsStore.getState();
      const next = importGhosttyTheme(state.settings, text, asset.name);
      state.patchSettings({ importedTerminalPalettes: next.importedTerminalPalettes });
      showAlert('Palette imported', 'It is in this list now, for dark and light mode.');
    } catch (error) {
      if (active.current) {
        showAlert(
          'Cannot import palette',
          error instanceof GhosttyImportError
            ? error.message
            : 'The file could not be read. Choose a local Ghostty theme file and try again.',
        );
      }
    } finally {
      picking.current = false;
      if (active.current) setImporting(false);
    }
  };

  return (
    <LinkRow
      title="Import Ghostty theme"
      help="Adds a terminal palette from a Ghostty theme file on this phone. It stays on this phone."
      value={importing ? 'Reading file…' : undefined}
      onPress={() => void importPalette()}
    />
  );
}
