/**
 * Settings › Media Gen: the gallery, and how much pictures and videos may cost, for the computer picked at the top.
 *
 * CDXC:MediaGen 2026-12-24 DECISION: User (phone Settings page 2): the API keys, the Antigravity and Codex workers, the
 * main and second models, Ask which video model each time and Main computer for Media Gen leave the phone; "Open gallery,
 * Daily spending cap and Confirm single paid call above" stay. The rest is set on the computer
 * (search/computerOnlySettings.ts) and keeps working as it is set there.
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { machineDisplayLabel, type MachineRecord } from '../../machines/store';
import { readMediaGen, setMediaGenConfig, type MediaGenSnapshot } from '../../mediaGen/api';
import type { RootStackParamList } from '../../navigation/types';
import { useSettingsComputer } from '../../settings/settingsComputer';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { NoComputerCard } from './NoComputerCard';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';
import { SettingsSection } from './SectionBoundary';
import { Caption, LinkRow, NoticeCard, SectionHeader, SettingsGroup, SettingsScreenLayout } from './SettingsControls';
import { GhostexUiScale } from '../../theme/palette';

/** "0,25" and "$0.25" both read as 0.25; null for anything that is not an amount. */
function dollars(text: string): number | null {
  const amount = Number(text.trim().replace(/^\$/u, '').replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(amount) && amount >= 0 ? amount : null;
}

type Loaded =
  | { kind: 'loading' }
  | { kind: 'snapshot'; snapshot: MediaGenSnapshot }
  | { kind: 'failed'; message: string };

export default function MediaGenPage() {
  const { machine } = useSettingsComputer();
  return (
    <SettingsScreenLayout>
      {machine === null ? (
        <NoComputerCard detail="Your computer makes the pictures and videos. Add one to see them." />
      ) : (
        <MediaGenBody key={machine.id} machine={machine} />
      )}
    </SettingsScreenLayout>
  );
}

function MediaGenBody({ machine }: { machine: MachineRecord }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });

  const load = useCallback(async () => {
    const answer = await readMediaGen(machine);
    setLoaded(answer.ok ? { kind: 'snapshot', snapshot: answer.data } : { kind: 'failed', message: answer.error });
    // Another computer remounts this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => void load(), [load]);

  if (loaded.kind === 'loading') return <Caption>Reading {machineDisplayLabel(machine)}'s Media Gen…</Caption>;
  if (loaded.kind === 'failed') {
    return (
      <NoticeCard
        tone="error"
        title="Couldn't read Media Gen"
        detail={loaded.message}
        action={{
          label: 'Try again',
          onPress: () => {
            setLoaded({ kind: 'loading' });
            void load();
          },
        }}
      />
    );
  }
  const { snapshot } = loaded;
  return (
    <>
      <SettingsSection name="settings:mediaGen:gallery">
        <SettingsGroup>
          <LinkRow
            title="Open gallery"
            value={snapshot.totalCount === 1 ? '1 item' : `${snapshot.totalCount} items`}
            onPress={() => navigation.navigate('MediaGen', { machineId: machine.id })}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection name="settings:mediaGen:spending">
        <SectionHeader title="Spending limits" />
        <SpendingLimits machine={machine} snapshot={snapshot} onSaved={load} />
      </SettingsSection>
    </>
  );
}

function SpendingLimits({
  machine,
  snapshot,
  onSaved,
}: {
  machine: MachineRecord;
  snapshot: MediaGenSnapshot;
  onSaved: () => Promise<void>;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { confirmAboveUsd, dailyCapUsd } = snapshot.config;
  const [cap, setCap] = useState(dailyCapUsd.toFixed(2));
  const [confirm, setConfirm] = useState(confirmAboveUsd.toFixed(2));
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const nextCap = dollars(cap);
  const nextConfirm = dollars(confirm);
  const changed = nextCap !== dailyCapUsd || nextConfirm !== confirmAboveUsd;

  const save = async () => {
    if (nextCap === null || nextConfirm === null) {
      setNote({ text: 'Write an amount in dollars, like 5.00.', failed: true });
      return;
    }
    setSaving(true);
    setNote(null);
    const answer = await setMediaGenConfig(machine, { dailyCapUsd: nextCap, confirmAboveUsd: nextConfirm });
    setSaving(false);
    if (!answer.ok) {
      setNote({ text: answer.error, failed: true });
      return;
    }
    setNote({ text: 'Saved.', failed: false });
    await onSaved();
  };

  const field = (label: string, value: string, set: (text: string) => void) => (
    <SettingsSearchAnchor label={label}>
      <View style={styles.row}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.amount}>
          <Text style={styles.sign}>$</Text>
          <TextInput
            accessibilityLabel={`${label}, in dollars`}
            style={styles.input}
            value={value}
            onChangeText={(text) => {
              set(text);
              setNote(null);
            }}
            keyboardType="decimal-pad"
            selectTextOnFocus
          />
        </View>
      </View>
    </SettingsSearchAnchor>
  );

  return (
    <View style={styles.card}>
      {field('Daily spending cap', cap, setCap)}
      {field('Confirm single paid call above', confirm, setConfirm)}
      <Text style={styles.note}>Spent today: ${snapshot.todaySpendUsd.toFixed(2)}</Text>
      {changed ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: saving, busy: saving }}
          disabled={saving}
          style={({ pressed }) => [styles.button, (pressed || saving) && styles.dim]}
          onPress={() => void save()}
        >
          <Text style={styles.buttonText}>{saving ? 'Saving…' : 'Save limits'}</Text>
        </Pressable>
      ) : null}
      {note !== null ? <Text style={[styles.note, note.failed && styles.failed]}>{note.text}</Text> : null}
    </View>
  );
}

function createStyles(appearance: Appearance) {
  return StyleSheet.create({
    card: {
      padding: 14,
      borderRadius: GhostexUiScale.chat,
      backgroundColor: appearance.panel,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: 'transparent',
      gap: 12,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    label: { flex: 1, fontSize: 15, color: appearance.foreground },
    amount: {
      flexDirection: 'row',
      alignItems: 'center',
      minWidth: 96,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: appearance.border,
      backgroundColor: appearance.background,
    },
    sign: { fontSize: 15, color: appearance.muted },
    input: { flex: 1, minHeight: 40, paddingVertical: 6, paddingLeft: 4, fontSize: 15, color: appearance.foreground },
    note: { fontSize: 13, color: appearance.muted },
    failed: { color: appearance.danger },
    button: {
      alignSelf: 'flex-start',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 8,
      backgroundColor: appearance.accent,
    },
    buttonText: { fontSize: 14, fontWeight: '600', color: appearance.accentForeground },
    dim: { opacity: 0.6 },
  });
}
