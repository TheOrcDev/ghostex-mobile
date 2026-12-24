/**
 * A model's details in a bottom sheet, opened by tapping its row in Cost and Tokens (the computer's model card,
 * usage_window/render.rs `render_model_card`): its cost, tokens, price per 1M tokens and cache hit, its cost or
 * tokens per day, and cost and tokens by type. Set price opens the price fields in the sheet; Save sets the user's
 * own price on every computer that answered, as the computer's prices editor does, and Use the list price removes it.
 */

import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import BottomSheet from '../components/common/BottomSheet';
import { UsageCopy } from '../copy';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import { GhostexRadii } from '../theme/palette';

import {
  byType,
  cacheHit,
  money,
  share,
  sumCost,
  sumTokens,
  sumValue,
  tokens,
  type ModelRow,
  type Price,
  type PriceEntry,
  type UsageMetric,
} from './costSummary';
import TypeBar from './TypeBar';

const FIELDS: readonly (keyof Price)[] = ['input', 'output', 'cacheRead', 'cacheWrite'];

/** A price field's text: the price rounded to 4 decimals, as the computer's prices editor fills it. */
function fieldText(price: Price | null, key: keyof Price): string {
  const value = price?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? String(Math.round(value * 10_000) / 10_000) : '';
}

export default function ModelSheet({
  model,
  metric,
  hourly,
  totalCost,
  ownPrice,
  listPrice,
  startEditing,
  onSave,
  onClose,
}: {
  model: ModelRow | null;
  metric: UsageMetric;
  /** Today: the bars are hours. */
  hourly: boolean;
  totalCost: number;
  ownPrice: Price | null;
  listPrice: Price | null;
  /** Opened from "Set prices": the price fields show at once. */
  startEditing: boolean;
  /** Sets (or with null removes) the own price; rejects with the computer's sentence. */
  onSave: (model: string, price: PriceEntry | null) => Promise<void>;
  onClose: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [editing, setEditing] = useState(false);
  const [fields, setFields] = useState<Record<keyof Price, string>>({
    input: '',
    output: '',
    cacheRead: '',
    cacheWrite: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const name = model?.model ?? '';

  // Each time the price fields open they start from the model's price as it is now (the user's own, else the list
  // price), so a Save or Use the list price shows at the next open.
  const openEditor = () => {
    const start = ownPrice ?? listPrice;
    setFields({
      input: fieldText(start, 'input'),
      output: fieldText(start, 'output'),
      cacheRead: fieldText(start, 'cacheRead'),
      cacheWrite: fieldText(start, 'cacheWrite'),
    });
    setError(null);
    setEditing(true);
  };

  useEffect(() => {
    setSaving(false);
    setError(null);
    if (startEditing) openEditor();
    else setEditing(false);
    // A new model (or a fresh open) starts closed, or open when it came from Set prices.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, startEditing]);

  const save = (remove: boolean) => {
    if (model === null) return;
    let price: PriceEntry | null = null;
    if (!remove) {
      const parsed: Partial<Price> = {};
      for (const key of FIELDS) {
        const text = fields[key].trim().replace(/^\$/, '');
        if (text.length === 0) continue;
        const value = Number(text);
        if (!Number.isFinite(value) || value < 0) {
          setError(UsageCopy.priceNumbers);
          return;
        }
        parsed[key] = value;
      }
      if (parsed.input === undefined || parsed.output === undefined) {
        setError(UsageCopy.priceInputOutput);
        return;
      }
      // A blank cache price is left out, as the computer's prices editor does: the computer then uses the input price.
      price = { input: parsed.input, output: parsed.output };
      if (parsed.cacheRead !== undefined) price.cacheRead = parsed.cacheRead;
      if (parsed.cacheWrite !== undefined) price.cacheWrite = parsed.cacheWrite;
    }
    setSaving(true);
    setError(null);
    onSave(model.model, price).then(
      () => {
        setSaving(false);
        setEditing(false);
      },
      (failure: unknown) => {
        setSaving(false);
        setError(failure instanceof Error ? failure.message : String(failure));
      },
    );
  };

  const sum = model?.sum;
  const cost = sum === undefined ? 0 : sumCost(sum);
  const count = sum === undefined ? 0 : sumTokens(sum);
  const perMillion = count > 0 ? (cost / count) * 1_000_000 : 0;
  const bars = model?.perBucket.map((s) => sumValue(s, metric)) ?? [];
  const barMax = Math.max(0, ...bars) || 1;
  const priceSource = !model?.priced
    ? UsageCopy.noKnownPrice
    : ownPrice !== null
      ? UsageCopy.pricedOwn
      : listPrice !== null
        ? UsageCopy.pricedList
        : cost === 0
          ? UsageCopy.pricedFree
          : UsageCopy.pricedAgent;

  return (
    <BottomSheet visible={model !== null} onClose={onClose}>
      {model !== null && sum !== undefined ? (
        <View style={styles.body}>
          <Text style={styles.title} numberOfLines={1}>
            {model.model}
          </Text>
          <Text style={styles.meta}>
            {UsageCopy.modelMeta(model.agent.name, share(cost, totalCost), model.sessions)}
          </Text>
          <View style={styles.tiles}>
            <Tile label={UsageCopy.tile.cost} value={money(cost)} styles={styles} />
            <Tile label={UsageCopy.tile.tokens} value={tokens(count)} styles={styles} />
            <Tile label={UsageCopy.tile.perMillion} value={money(perMillion)} styles={styles} />
            <Tile label={UsageCopy.tile.cacheHit} value={`${Math.round(cacheHit(sum) * 100)}%`} styles={styles} />
          </View>
          <Text style={styles.section}>
            {metric === 'tokens'
              ? hourly
                ? UsageCopy.tokensPerHour
                : UsageCopy.tokensPerDay
              : hourly
                ? UsageCopy.costPerHour
                : UsageCopy.costPerDay}
          </Text>
          <View style={styles.bars}>
            {bars.map((value, i) => (
              <View key={i} style={[styles.bar, { height: `${(value / barMax) * 100}%` }]} />
            ))}
          </View>
          <Text style={styles.section}>{UsageCopy.costByType}</Text>
          <TypeBar parts={byType(sum).map(([key, value]) => [key, value])} />
          <Text style={styles.section}>{UsageCopy.tokensByType}</Text>
          <TypeBar parts={byType(sum).map(([key, , value]) => [key, value])} />
          {editing ? (
            <View style={styles.priceCard}>
              <Text style={styles.priceHead}>{UsageCopy.pricePerMillion}</Text>
              <View style={styles.fields}>
                {FIELDS.map((key) => (
                  <View key={key} style={styles.field}>
                    <Text style={styles.fieldLabel}>{UsageCopy.type[key]}</Text>
                    <TextInput
                      value={fields[key]}
                      onChangeText={(text) => setFields((current) => ({ ...current, [key]: text }))}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={appearance.muted}
                      style={styles.input}
                      accessibilityLabel={`${UsageCopy.type[key]}, ${UsageCopy.pricePerMillion}`}
                    />
                  </View>
                ))}
              </View>
              {error !== null ? <Text style={styles.error}>{error}</Text> : null}
              <View style={styles.actions}>
                {ownPrice !== null ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving}
                    onPress={() => save(true)}
                    style={({ pressed }) => [styles.button, styles.quiet, pressed && styles.pressed]}
                  >
                    <Text style={styles.buttonLabel}>{UsageCopy.useListPrice}</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => save(false)}
                  style={({ pressed }) => [styles.button, pressed && styles.pressed, saving && styles.dim]}
                >
                  <Text style={styles.buttonLabel}>{saving ? UsageCopy.saving : UsageCopy.savePrice}</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.priceLine}>
              <Text style={styles.meta}>{priceSource}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={openEditor}
                style={({ pressed }) => [styles.button, pressed && styles.pressed]}
              >
                <Text style={styles.buttonLabel}>{UsageCopy.setPrice}</Text>
              </Pressable>
            </View>
          )}
        </View>
      ) : null}
    </BottomSheet>
  );
}

function Tile({ label, value, styles }: { label: string; value: string; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={styles.tileValue}>{value}</Text>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    body: { gap: 10, paddingBottom: 8 },
    title: { color: appearance.foreground, fontSize: 17, fontWeight: '700' },
    meta: { flexShrink: 1, color: appearance.muted, fontSize: 13 },
    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tile: {
      flexBasis: '47%',
      flexGrow: 1,
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: GhostexRadii.card,
      backgroundColor: appearance.card,
    },
    tileLabel: { color: appearance.muted, fontSize: 12 },
    tileValue: { color: appearance.foreground, fontSize: 17, fontWeight: '700', marginTop: 2 },
    section: {
      color: appearance.muted,
      fontSize: 12,
      fontWeight: '600',
    },
    bars: { height: 64, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
    bar: { flex: 1, borderRadius: 2, backgroundColor: appearance.muted },
    priceLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4 },
    priceCard: { gap: 10, padding: 12, borderRadius: GhostexRadii.section, backgroundColor: appearance.card },
    priceHead: { color: appearance.foreground, fontSize: 14, fontWeight: '600' },
    fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    field: { flexBasis: '47%', flexGrow: 1, gap: 4 },
    fieldLabel: { color: appearance.muted, fontSize: 12 },
    input: {
      height: 40,
      paddingHorizontal: 10,
      borderRadius: GhostexRadii.control,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: appearance.border,
      color: appearance.foreground,
      fontSize: 15,
    },
    error: { color: appearance.foreground, fontSize: 13 },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
    button: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
    },
    quiet: { backgroundColor: 'transparent' },
    buttonLabel: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
    pressed: { backgroundColor: appearance.cardActive },
    dim: { opacity: 0.6 },
  });
