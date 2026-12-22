/**
 * Settings › Media Gen on the phone (JS-only OTA): configure main computer, API keys (sealed on
 * the computer, never stored on phone), subscription workers, Main + Secondary fallback models,
 * per-call video model prompt, and spending guardrails ($0.25 / $5.00).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../../navigation/types';
import {
  isMachineEnabled,
  machineDisplayLabel,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import { useAppearance } from '../../theme/useAppearance';
import {
  formatModelSpec,
  readMediaGen,
  setMediaGenConfig,
  setMediaGenKey,
  setMediaMainComputer,
  type MediaGenSnapshot,
  type MediaKind,
} from '../../mediaGen/api';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  SectionHeader,
  SettingsScreenLayout,
  ToggleRow,
} from './SettingsControls';

const API_PROVIDERS: Array<{ id: string; label: string; placeholder: string }> = [
  { id: 'openrouter', label: 'OpenRouter', placeholder: 'sk-or-... or op://vault/item/field' },
  { id: 'gemini', label: 'Google AI Studio', placeholder: 'AIza... or op://vault/item/field' },
  { id: 'fal', label: 'fal.ai', placeholder: 'key_id:key_secret or op://vault/item/field' },
];

export default function MediaGenPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const appearance = useAppearance();
  const palette = {
    background: appearance.background,
    surface: appearance.card,
    border: appearance.border,
    text: appearance.foreground,
    textMuted: appearance.muted,
    accent: appearance.accent,
  };
  const machines = useMachinesStore((s) => s.machines);
  const enabled = useMemo(() => machines.filter(isMachineEnabled), [machines]);

  const [machineId, setMachineId] = useState<string | undefined>(enabled[0]?.id);
  const machine: MachineRecord | undefined = useMemo(
    () => enabled.find((m) => m.id === machineId) ?? enabled[0],
    [enabled, machineId],
  );

  const [snap, setSnap] = useState<MediaGenSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [keyNotes, setKeyNotes] = useState<Record<string, string>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [confirmDraft, setConfirmDraft] = useState('0.25');
  const [dailyCapDraft, setDailyCapDraft] = useState('5.00');
  const [note, setNote] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!machine) return;
    setError(null);
    const res = await readMediaGen(machine);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setSnap(res.data);
    setConfirmDraft((res.data.config?.confirmAboveUsd ?? 0.25).toFixed(2));
    setDailyCapDraft((res.data.config?.dailyCapUsd ?? 5.0).toFixed(2));
  }, [machine]);

  useEffect(() => {
    reload();
  }, [reload]);

  const saveKey = async (providerId: string, remove: boolean) => {
    if (!machine) return;
    const raw = (keyDrafts[providerId] ?? '').trim();
    if (!remove && !raw) {
      setKeyNotes((prev) => ({ ...prev, [providerId]: 'Paste an API key or op:// reference first.' }));
      return;
    }
    setBusyProvider(providerId);
    const res = await setMediaGenKey(machine, providerId, remove ? { remove: true } : { apiKey: raw });
    setBusyProvider(null);
    if (!res.ok) {
      setKeyNotes((prev) => ({ ...prev, [providerId]: res.error }));
      return;
    }
    setKeyDrafts((prev) => ({ ...prev, [providerId]: '' }));
    setKeyNotes((prev) => ({ ...prev, [providerId]: res.data.detail || 'Saved.' }));
    reload();
  };

  const savePatch = async (patch: Record<string, unknown>, msg: string) => {
    if (!machine) return;
    const res = await setMediaGenConfig(machine, patch);
    if (!res.ok) {
      setNote(res.error);
      return;
    }
    setNote(msg);
    reload();
  };

  const mainChoices = useMemo(() => {
    const syncName = snap?.mediaMain?.syncMain?.name ?? 'this computer';
    const opts = [
      { value: 'auto', label: `Auto (${syncName})` },
      { value: 'this', label: 'This computer' },
    ];
    for (const c of snap?.mediaMain?.choices ?? []) {
      if (c.thisComputer) continue;
      opts.push({
        value: c.serverId,
        label: c.connected ? c.name : `${c.name} (offline)`,
      });
    }
    return opts;
  }, [snap]);

  const modelOptionsFor = useCallback(
    (kind: MediaKind, includeNone: boolean) => {
      const base = [
        {
          value: '',
          label: includeNone
            ? 'None (no fallback)'
            : kind === 'video'
              ? 'Unset (ask with options)'
              : 'Unset (ask on first use)',
        },
      ];
      for (const m of snap?.models ?? []) {
        if (!m.kinds.includes(kind)) continue;
        base.push({ value: m.spec, label: `${m.label} · ${m.priceLabel}` });
      }
      return base;
    },
    [snap],
  );

  const s = makeStyles(palette);

  return (
    <SettingsScreenLayout>
      {enabled.length > 1 && machine && (
        <SettingsSection name="computer">
          <SectionHeader title="Computer" />
          <PickerRow
            label="Connected computer"
            value={machine.id}
            options={enabled.map((m) => ({ value: m.id, label: machineDisplayLabel(m) }))}
            onChange={(id) => setMachineId(id)}
          />
        </SettingsSection>
      )}

      {error && (
        <NoticeCard tone="error" title="Media Gen unavailable" detail={error} />
      )}

      {machine && snap && (
        <>
          <SettingsSection name="gallery">
            <LinkRow
              title="Open Media Gen Gallery"
              description={`${snap.totalCount} items · $${snap.todaySpendUsd.toFixed(2)} / $${snap.config.dailyCapUsd.toFixed(2)} today`}
              onPress={() => navigation.navigate('MediaGen', { machineId: machine.id })}
            />
          </SettingsSection>

          {snap.mediaMain && (
            <SettingsSection name="mainComputer">
              <SectionHeader title="Main computer" />
              <PickerRow
                label="Main computer for Media Gen"
                value={
                  snap.mediaMain.pick === 'computer'
                    ? snap.mediaMain.thisComputer
                      ? 'this'
                      : snap.mediaMain.serverId
                    : snap.mediaMain.pick
                }
                options={mainChoices}
                onChange={async (pick) => {
                  const res = await setMediaMainComputer(machine, pick);
                  if (!res.ok) setNote(res.error);
                  reload();
                }}
              />
              <Caption>{snap.mediaMain.message}</Caption>
            </SettingsSection>
          )}

          <SettingsSection name="providers">
            <SectionHeader title="Providers & API keys" />
            <Caption>
              API keys are sent once and sealed on your main computer. The phone never stores keys.
            </Caption>
            {API_PROVIDERS.map(({ id, label, placeholder }) => {
              const info = snap.providers.find((p) => p.id === id);
              const configured = Boolean(info?.configured);
              const busy = busyProvider === id;
              return (
                <View key={id} style={s.keyCard}>
                  <Text style={s.keyTitle}>
                    {label} · {configured ? 'Connected' : 'Not set'}
                  </Text>
                  <Text style={s.keySub}>
                    {info?.costBadge ?? 'Costs money per use'} — {info?.detail ?? ''}
                  </Text>
                  <TextInput
                    style={s.input}
                    placeholder={placeholder}
                    placeholderTextColor={palette.textMuted}
                    value={keyDrafts[id] ?? ''}
                    onChangeText={(t) => setKeyDrafts((prev) => ({ ...prev, [id]: t }))}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <View style={s.btnRow}>
                    <Pressable
                      style={[s.primaryBtn, busy && s.disabledBtn]}
                      disabled={busy}
                      onPress={() => saveKey(id, false)}
                    >
                      <Text style={s.primaryBtnText}>
                        {busy ? 'Checking...' : configured ? 'Update & Test' : 'Save & Test'}
                      </Text>
                    </Pressable>
                    {configured && (
                      <Pressable
                        style={s.secondaryBtn}
                        disabled={busy}
                        onPress={() => saveKey(id, true)}
                      >
                        <Text style={s.secondaryBtnText}>Remove</Text>
                      </Pressable>
                    )}
                  </View>
                  {keyNotes[id] && <Text style={s.keySub}>{keyNotes[id]}</Text>}
                </View>
              );
            })}

            {(['antigravity', 'codex'] as const).map((wid) => {
              const info = snap.providers.find((p) => p.id === wid);
              const cfgKey = wid === 'antigravity' ? 'antigravityEnabled' : 'codexEnabled';
              return (
                <ToggleRow
                  key={wid}
                  label={wid === 'antigravity' ? 'Antigravity worker (agy)' : 'Codex worker (codex)'}
                  detail={`${info?.costBadge ?? 'Included in plan'} · ${info?.detail ?? ''}`}
                  value={Boolean(info?.enabled ?? true)}
                  onValueChange={(next) => savePatch({ [cfgKey]: next }, 'Updated worker setting.')}
                />
              );
            })}
          </SettingsSection>

          <SettingsSection name="defaults">
            <SectionHeader title="Default models (Main & Secondary)" />
            <Caption>
              Main runs first; if it fails, Ghostex falls back to Secondary. Leave unset to pick in chat on first use.
            </Caption>
            {(['image', 'edit', 'video'] as MediaKind[]).map((k) => {
              const title = k === 'image' ? 'Image' : k === 'edit' ? 'Image edit' : 'Video';
              return (
                <View key={k}>
                  <PickerRow
                    label={`${title} — Main model`}
                    value={formatModelSpec(snap.config[k]?.primary)}
                    options={modelOptionsFor(k, false)}
                    onChange={(v) =>
                      savePatch({ kind: k, primary: v || null }, `Saved main ${title.toLowerCase()} model.`)
                    }
                  />
                  <PickerRow
                    label={`${title} — Secondary fallback`}
                    value={formatModelSpec(snap.config[k]?.secondary)}
                    options={modelOptionsFor(k, true)}
                    onChange={(v) =>
                      savePatch(
                        { kind: k, secondary: v || null },
                        `Saved secondary ${title.toLowerCase()} fallback.`,
                      )
                    }
                  />
                </View>
              );
            })}
            <ToggleRow
              label="Ask which video model each time"
              detail="Show OpenRouter, fal.ai, and Google AI Studio video models with prices before generating."
              value={snap.config.videoAskBeforePick !== false}
              onValueChange={(next) =>
                savePatch({ videoAskBeforePick: next }, 'Saved video model prompt setting.')
              }
            />
          </SettingsSection>

          <SettingsSection name="spending">
            <SectionHeader title="Spending guardrails" />
            <View style={s.keyCard}>
              <Text style={s.keySub}>
                Today's spend: ${snap.todaySpendUsd.toFixed(2)} of ${snap.config.dailyCapUsd.toFixed(2)} cap
              </Text>
              <Text style={s.keyTitle}>Confirm single paid call above ($)</Text>
              <TextInput
                style={s.input}
                value={confirmDraft}
                onChangeText={setConfirmDraft}
                keyboardType="decimal-pad"
              />
              <Text style={s.keyTitle}>Daily spending cap ($)</Text>
              <TextInput
                style={s.input}
                value={dailyCapDraft}
                onChangeText={setDailyCapDraft}
                keyboardType="decimal-pad"
              />
              <Pressable
                style={s.primaryBtn}
                onPress={() => {
                  const confirmAboveUsd = parseFloat(confirmDraft) || 0.25;
                  const dailyCapUsd = parseFloat(dailyCapDraft) || 5.0;
                  savePatch(
                    { confirmAboveUsd, dailyCapUsd },
                    'Saved spending guardrails on main computer.',
                  );
                }}
              >
                <Text style={s.primaryBtnText}>Save limits</Text>
              </Pressable>
              {note && <Text style={s.keySub}>{note}</Text>}
            </View>
          </SettingsSection>
        </>
      )}
    </SettingsScreenLayout>
  );
}

function makeStyles(palette: {
  background: string;
  surface: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
}) {
  return StyleSheet.create({
    keyCard: {
      padding: 12,
      borderRadius: 10,
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
      gap: 8,
      marginBottom: 10,
    },
    keyTitle: { fontSize: 13.5, fontWeight: '600', color: palette.text },
    keySub: { fontSize: 12, color: palette.textMuted },
    input: {
      height: 38,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.background,
      color: palette.text,
      fontSize: 13,
    },
    btnRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    primaryBtn: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: palette.accent,
      alignSelf: 'flex-start',
    },
    disabledBtn: { opacity: 0.5 },
    primaryBtnText: { color: '#fff', fontSize: 12.5, fontWeight: '600' },
    secondaryBtn: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: palette.border,
    },
    secondaryBtnText: { color: palette.text, fontSize: 12.5, fontWeight: '500' },
  });
}
