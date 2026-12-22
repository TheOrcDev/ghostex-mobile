/**
 * New GBot on the phone (the GBots list's +): a name, and a preset to start from when the computer has some, then
 * `ghostex gbots create`. Added from the phone, gxserver asks for the user's approval first (server/src/server/
 * security_gates.rs `gbots_add_action`) and the command waits for it, so the sheet says so while it waits. Its face,
 * instructions, agent and the rest are set afterwards in GBot Settings (GbotSettingsSheet.tsx); once added, the new bot
 * says hello in its main chat, which opens (use-gbots.tsx).
 *
 * Start from offers the presets the computer has (built in and kept; server/src/gbots/team_file/presets.rs): picking one
 * fills the name, and its title, icon, colour, instructions, description and starter notes come with the add.
 * CDXC:GBots 2026-12-10 SEE-ALSO: the DECISION in contract/gbots.ts ("just name is enough").
 */

import { useEffect, useState, type ReactElement } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { GbotGhost } from '../../components/sessions/GbotFace';
import type { GbotPreset } from '../../contract/gbotTeam';
import { GBOT_COLORS, type GbotFields } from '../../contract/gbots';
import { GbotChoiceChips, GbotSheetButtons, GbotSheetCard, GbotTextField, useGbotFormStyles } from './GbotFormParts';
import { Masked } from '../../broadcast/Masked';

export type NewGbotSheetProps = {
  /** Reads the presets of the computer it is added on; a rejection leaves the form without Start from. */
  loadPresets: () => Promise<GbotPreset[]>;
  /** Runs the create; resolves when the computer answered, a rejection keeps the sheet open with its sentence. */
  onCreate: (fields: GbotFields & { name: string; preset?: string }) => Promise<void>;
  onCancel: () => void;
};

export default function NewGbotSheet({ loadPresets, onCreate, onCancel }: NewGbotSheetProps): ReactElement {
  const { appearance, styles } = useGbotFormStyles();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presets, setPresets] = useState<GbotPreset[]>([]);
  const [preset, setPreset] = useState('');

  // The presets come from the computer; without them the form is as before.
  useEffect(() => {
    let live = true;
    loadPresets()
      .then((loaded) => {
        if (live) setPresets(loaded);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [loadPresets]);

  const pickPreset = (presetId: string): void => {
    const picked = presets.find((entry) => entry.presetId === presetId);
    setPreset(picked === undefined ? '' : presetId);
    setName(picked?.name ?? '');
  };

  const canCreate = name.trim().length > 0 && !busy;
  const create = (): void => {
    if (!canCreate) return;
    setBusy(true);
    setError(null);
    const fields: GbotFields & { name: string; preset?: string } = { name: name.trim() };
    if (preset.length > 0) fields.preset = preset;
    onCreate(fields).catch((createError: unknown) => {
      setBusy(false);
      setError(createError instanceof Error ? createError.message : String(createError));
    });
  };

  return (
    <GbotSheetCard
      onCancel={onCancel}
      footer={
        <GbotSheetButtons
          primaryLabel="Add GBot"
          canPress={canCreate}
          busy={busy}
          onCancel={onCancel}
          onPress={create}
          spinner={<ActivityIndicator color={appearance.foreground} />}
        />
      }
    >
      <View style={styles.head}>
        <GbotGhost color={GBOT_COLORS[0].hex} size={26} />
        <Text style={styles.title}>New GBot</Text>
      </View>
      <Text style={styles.body}>
        Just a name is enough: it says hello once it's added. Give it a face, instructions and an agent in GBot Settings
        afterwards.
      </Text>
      {presets.length > 0 ? (
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Start from</Text>
          <GbotChoiceChips
            label="Start from"
            options={[
              { value: '', label: 'Blank' },
              ...presets.map((entry) => ({ value: entry.presetId, label: entry.name })),
            ]}
            value={preset}
            onChange={pickPreset}
          />
        </View>
      ) : null}
      <GbotTextField label="Name" value={name} onChange={setName} placeholder="e.g. Researcher" />
      {busy ? (
        <Text style={styles.waiting}>
          Adding a GBot from the phone needs your OK. Approve it on your computer or phone; this waits for it.
        </Text>
      ) : null}
      {error !== null ? (
        <Text style={styles.error}>
          <Masked text={error} />
        </Text>
      ) : null}
    </GbotSheetCard>
  );
}
