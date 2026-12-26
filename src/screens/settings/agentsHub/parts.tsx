/**
 * The pieces Settings › Agents Hub's views share: its rows, buttons, agent logos, text boxes and the words that name
 * agents, readers and skill modes. The views themselves are beside this file; the page is ../AgentsHubPage.tsx.
 */

import * as Clipboard from 'expo-clipboard';
import { createContext, useContext, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { AGENT_ICONS } from '../../../assets/agentIcons.generated';
import { Glyph } from '../../../chat/native/cards/icons';
import Chevron from '../../../components/common/Chevron';
import { showToast } from '../../../components/common/appToast';
import MarkdownBox from '../../../components/common/MarkdownBox';
import { resolveAgentIconId } from '../../../contract/mobileSummary/agentIcons';
import { AgentsHubCopy } from '../../../copy/agentsHub';
import { t } from '../../../i18n';
import type { MachineRecord } from '../../../machines/store';
import type { AgentsHub, HubAgent, HubSkill, HubSkillSource, SkillMode } from '../../../settings/agentsHub';
import { GhostexRadii, GhostexStrokeWidth } from '../../../theme/palette';
import { useAppearance } from '../../../theme/useAppearance';
import { usageProviderIconColor } from '../../../usage/usageMeters';
import { useInSettingsGroup, useRowStyle, useSettingsStyles } from '../SettingsControls';

/** Where the page is: Home, or one of the views it opens in place (‹ back returns to the one before). */
export type HubView =
  | { kind: 'home' }
  | { kind: 'skills' }
  | { kind: 'folders' }
  | { kind: 'builtIn'; agentId: string }
  | { kind: 'more' }
  | { kind: 'skill'; name: string }
  | { kind: 'compare'; name: string; agentId: string }
  | { kind: 'editor'; path: string; title: string; strip: string | null }
  | { kind: 'add' }
  | { kind: 'preview'; source: HubSkillSource }
  | { kind: 'write' };

/** What every view needs from the page: the computer, the Hub it read, and moving between views. */
export type HubPageContext = {
  machine: MachineRecord;
  hub: AgentsHub;
  /** The project the Hub was read for; null for no project. */
  projectPath: string | null;
  projectName: string | null;
  /** Opens `view` over the current one; `fromHome` closes the views in between first (Back then returns Home). */
  open: (view: HubView, options?: { fromHome?: boolean }) => void;
  back: () => void;
  /** Back to Home, the views in between closed. */
  home: () => void;
  /** Reads the Hub again (after a change), keeping the view. */
  reload: () => void;
  /** The editor tells the page it has unsaved changes, so leaving asks first. */
  setDirty: (dirty: boolean) => void;
};

export const HubContext = createContext<HubPageContext | null>(null);

export function useHub(): HubPageContext {
  const context = useContext(HubContext);
  if (context === null) throw new Error('Agents Hub view outside its page');
  return context;
}

/** "A", "A and B", "A, B and C"; past `max` names, "A, B, C and 4 more". */
export function joinNames(names: readonly string[], max = Number.POSITIVE_INFINITY): string {
  if (names.length > max) return AgentsHubCopy.andMore(names.slice(0, max).join(', '), names.length - max);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} ${t('and')} ${names[names.length - 1]}`;
}

export function agentNamed(agents: readonly HubAgent[], id: string): string {
  return agents.find((agent) => agent.id === id)?.name ?? id.charAt(0).toUpperCase() + id.slice(1);
}

/** Who is expected to read an instruction file: "Claude reads it", "4 agents read it", "All agents read it". */
export function readersLine(readers: readonly string[], agents: readonly HubAgent[]): string {
  if (readers.length === 0) return AgentsHubCopy.nobodyReads;
  if (agents.length > 1 && agents.every((agent) => readers.includes(agent.id))) return AgentsHubCopy.allAgentsRead;
  const names = readers.map((id) => agentNamed(agents, id));
  if (names.length === 1) return AgentsHubCopy.readsIt(names[0]);
  if (names.length === 2) return AgentsHubCopy.readIt(joinNames(names));
  return AgentsHubCopy.agentsReadIt(names.length);
}

/** The editor's strip: "Codex and Pi read this in my-app." */
export function readThisLine(readers: readonly string[], agents: readonly HubAgent[], place: string): string | null {
  if (readers.length === 0) return null;
  const names = joinNames(readers.map((id) => agentNamed(agents, id)));
  return readers.length === 1 ? AgentsHubCopy.readsThisIn(names, place) : AgentsHubCopy.readThisIn(names, place);
}

export function modeLabel(mode: SkillMode): string {
  switch (mode) {
    case 'typed':
      return AgentsHubCopy.modeTyped;
    case 'off':
      return AgentsHubCopy.modeOff;
    case 'varies':
      return AgentsHubCopy.modeVaries;
    default:
      return AgentsHubCopy.modeAuto;
  }
}

/** "All agents", or the names of the agents that have the skill. */
export function whoHasIt(skill: HubSkill, agents: readonly HubAgent[], max = 3): string {
  const ids = [...new Set(skill.agents.map((copy) => copy.agentId))];
  if (agents.length > 1 && agents.every((agent) => ids.includes(agent.id))) return AgentsHubCopy.allAgents;
  return joinNames(
    ids.map((id) => agentNamed(agents, id)),
    max,
  );
}

/** A skill row's line: where it lives and how it's used when that isn't the usual, else who has it. */
export function skillSubtitle(skill: HubSkill, agents: readonly HubAgent[]): string {
  const parts: string[] = [];
  if (skill.scope === 'project') parts.push(AgentsHubCopy.thisProject);
  if (skill.mode !== 'auto') parts.push(modeLabel(skill.mode));
  return parts.length > 0 ? parts.join(' · ') : whoHasIt(skill, agents);
}

/** This project's skills first, then the shared ones, then the ones only in an agent's own folder. */
export function orderedSkills(skills: readonly HubSkill[]): HubSkill[] {
  const rank = (skill: HubSkill) => (skill.scope === 'project' ? 0 : skill.scope === 'shared' ? 1 : 2);
  return [...skills].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export function matchesSkill(skill: { name: string; description: string }, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return (
    needle.length === 0 || skill.name.toLowerCase().includes(needle) || skill.description.toLowerCase().includes(needle)
  );
}

export function copyPath(path: string): void {
  void Clipboard.setStringAsync(path).then(() => showToast(AgentsHubCopy.pathCopied));
}

export function AgentLogo({ icon, size = 16 }: { icon: string; size?: number }) {
  const appearance = useAppearance();
  const iconId = resolveAgentIconId(icon);
  const Icon = AGENT_ICONS[iconId] ?? AGENT_ICONS.terminal;
  return <Icon size={size} color={usageProviderIconColor(iconId, appearance.light, appearance.foreground)} />;
}

/** A Hub row: a title, a muted line, and what it opens; a long press opens its menu (Copy path, Remove). */
export function HubRow({
  title,
  description,
  lead,
  value,
  trailing,
  chevron = false,
  onPress,
  onLongPress,
}: {
  title: string;
  description?: string;
  lead?: ReactNode;
  /** A short muted value on the right ("Shared"). */
  value?: string;
  /** A control on the right (Compare, Create). */
  trailing?: ReactNode;
  chevron?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  const inGroup = useInSettingsGroup();
  const label = [title, description, value].filter(Boolean).join(', ');
  const body = (
    <>
      {lead !== undefined ? <View style={local.lead}>{lead}</View> : null}
      <View style={styles.linkText}>
        <Text style={description && !inGroup ? styles.linkTitle : styles.cardLabel} numberOfLines={2}>
          {title}
        </Text>
        {description ? (
          <Text style={styles.linkDescription} numberOfLines={3}>
            {description}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[styles.value, local.value]} numberOfLines={2}>
          {value}
        </Text>
      ) : null}
      {trailing}
      {chevron ? <Chevron /> : null}
    </>
  );
  if (onPress === undefined && onLongPress === undefined) {
    return (
      <View style={row} accessible accessibilityLabel={label}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [row, pressed && onPress !== undefined && styles.rowPressed]}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
    >
      {body}
    </Pressable>
  );
}

export function BackRow({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const row = useRowStyle();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [row, { justifyContent: 'flex-start' }, pressed && styles.rowPressed]}
      onPress={onPress}
    >
      <Glyph name="chevron-left" size={18} color={appearance.mutedGlyph} />
      <Text style={styles.cardLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A view's name and its one line, under its back row. */
export function ViewTitle({
  title,
  detail,
  detailLines,
  note,
}: {
  title: string;
  detail?: string | null;
  /** Clamps `detail` (a skill's description shows at most 3 lines, as on the desktop). */
  detailLines?: number;
  /** A line under the clamped detail that is never cut off. */
  note?: string | null;
}) {
  const appearance = useAppearance();
  return (
    <View style={local.titleBlock}>
      <Text style={[local.title, { color: appearance.foreground }]} selectable>
        {title}
      </Text>
      {detail ? (
        <Text style={[local.detail, { color: appearance.muted }]} numberOfLines={detailLines}>
          {detail}
        </Text>
      ) : null}
      {note ? <Text style={[local.detail, { color: appearance.muted }]}>{note}</Text> : null}
    </View>
  );
}

/** A button on a detail page or in a row: the primary one names what it does; the other is quieter. */
export function HubButton({
  label,
  onPress,
  primary = false,
  destructive = false,
  busy = false,
  disabled = false,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  destructive?: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** Sized for a row's right side. */
  compact?: boolean;
}) {
  const appearance = useAppearance();
  const off = disabled || busy;
  const fill = (pressed: boolean) =>
    destructive
      ? pressed
        ? appearance.dangerFillPressed
        : appearance.dangerFill
      : primary
        ? pressed
          ? appearance.primaryFillPressed
          : appearance.primaryFill
        : pressed
          ? appearance.neutralFillPressed
          : appearance.neutralFill;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        compact ? local.compactButton : local.button,
        { backgroundColor: fill(pressed) },
        disabled ? local.disabled : null,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={appearance.muted} /> : null}
      <Text
        style={[
          local.buttonLabel,
          { color: destructive ? appearance.danger : appearance.foreground },
          compact ? local.compactLabel : null,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * A file's text, read only, in a box that scrolls inside the page: as it is written (two copies compared), or as the
 * Markdown it is (`markdown`).
 */
export function TextBox({
  label,
  text,
  maxHeight = 320,
  markdown = false,
}: {
  label?: string;
  text: string;
  maxHeight?: number;
  markdown?: boolean;
}) {
  const appearance = useAppearance();
  return (
    <View style={[local.box, { borderColor: appearance.border, backgroundColor: appearance.field }]}>
      {label ? <Text style={[local.boxLabel, { color: appearance.muted }]}>{label}</Text> : null}
      {markdown ? (
        <MarkdownBox text={text} maxHeight={maxHeight} />
      ) : (
        <ScrollView style={{ maxHeight }} nestedScrollEnabled>
          <Text selectable style={[local.mono, { color: appearance.foreground }]}>
            {text}
          </Text>
        </ScrollView>
      )}
    </View>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
  autoFocus = false,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  onSubmit?: () => void;
}) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  return (
    <View style={[styles.input, local.search]}>
      <Glyph name="search" size={16} color={appearance.mutedGlyph} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={t(placeholder)}
        placeholderTextColor={appearance.muted}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        clearButtonMode="while-editing"
        accessibilityLabel={t(placeholder)}
        style={[local.searchInput, { color: appearance.foreground }]}
      />
    </View>
  );
}

export const MONOSPACE = Platform.select({ ios: 'Menlo', default: 'monospace' });

const local = StyleSheet.create({
  lead: { width: 22, alignItems: 'center' },
  value: { flexShrink: 1, maxWidth: '45%', textAlign: 'right', fontSize: 13 },
  titleBlock: { gap: 4, paddingHorizontal: 4, paddingTop: 4 },
  title: { fontSize: 20, fontWeight: '700' },
  detail: { fontSize: 13, lineHeight: 18 },
  button: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: GhostexRadii.row,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  compactButton: {
    minHeight: 30,
    paddingHorizontal: 12,
    borderRadius: GhostexRadii.row,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  buttonLabel: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
  compactLabel: { fontSize: 13 },
  disabled: { opacity: 0.5 },
  box: { borderWidth: GhostexStrokeWidth, borderRadius: GhostexRadii.row, padding: 10, gap: 6 },
  boxLabel: { fontSize: 12, fontWeight: '600' },
  mono: { fontFamily: MONOSPACE, fontSize: 12, lineHeight: 17 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 8 },
});
