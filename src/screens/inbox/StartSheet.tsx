/**
 * What Catch up on the Inbox opens: how much there is and what comes first, the projects to leave out with a tap,
 * Start, and one part of it alone. The computer shows the same beside its list
 * (apps/desktop/src/app/native_inbox/run/ends.rs in the main repo).
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Glyph } from '../../chat/native/cards/icons';
import BottomSheet from '../../components/common/BottomSheet';
import { InboxCopy } from '../../copy';
import type { InboxPart, InboxRun } from '../../inbox/run';
import { changeInboxRun } from '../../inbox/runStore';
import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';
import { InboxProjectIcon, RunButton, useRunMask } from './parts';

export default function StartSheet({
  run,
  onStart,
  onClose,
}: {
  run: InboxRun | null;
  onStart: (part: InboxPart | null) => void;
  onClose: () => void;
}) {
  const open = run !== null && run.phase === 'start';
  return (
    <BottomSheet visible={open} onClose={onClose}>
      {open ? <Start run={run} onStart={onStart} /> : null}
    </BottomSheet>
  );
}

function Start({ run, onStart }: { run: InboxRun; onStart: (part: InboxPart | null) => void }) {
  const appearance = useAppearance();
  const masked = useRunMask(run);
  const ready = run.left() > 0;
  const parts = run.parts();
  return (
    <>
      <Text accessibilityRole="header" style={[styles.title, { color: appearance.foreground }]}>
        {masked(run.startTitle())}
      </Text>
      <Text style={[styles.line, { color: appearance.muted }]}>{run.startLine()}</Text>
      {run.projects.length > 1 ? (
        <View style={styles.projects}>
          {run.projects.map((project) => {
            const on = !run.isOff(project.key);
            const name = masked(project.name);
            return (
              <Pressable
                key={project.key}
                accessibilityRole="checkbox"
                accessibilityLabel={name}
                accessibilityState={{ checked: on }}
                hitSlop={{ top: 4, bottom: 4 }}
                onPress={() => changeInboxRun((next) => next.toggleProject(project.key))}
                style={({ pressed }) => [
                  styles.project,
                  { borderColor: on ? 'transparent' : appearance.border },
                  on && { backgroundColor: appearance.neutralFill },
                  pressed && { backgroundColor: appearance.neutralFillPressed },
                ]}
              >
                <View style={!on && styles.off}>
                  <InboxProjectIcon project={project} title={name} />
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.projectName, { color: on ? appearance.foreground : appearance.muted }]}
                >
                  {name}
                </Text>
                {on ? <Glyph name="check" size={14} color={appearance.foreground} /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <RunButton
        label={InboxCopy.start}
        glyph="player-play"
        primary
        grow={false}
        disabled={!ready}
        appearance={appearance}
        testID="inbox-run-start"
        onPress={() => onStart(null)}
      />
      {parts.length > 0 ? (
        <>
          <Text style={[styles.partsTitle, { color: appearance.muted }]}>{InboxCopy.justAPart}</Text>
          <View style={styles.parts}>
            {parts.map(({ part, count }) => (
              <Pressable
                key={part}
                accessibilityRole="button"
                accessibilityLabel={`${InboxCopy.part[part]}, ${count}`}
                testID={`inbox-run-part-${part}`}
                onPress={() => onStart(part)}
                style={({ pressed }) => [
                  styles.part,
                  { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
                ]}
              >
                <Text style={[styles.partCount, { color: appearance.foreground }]}>{count}</Text>
                <Text numberOfLines={2} style={[styles.partName, { color: appearance.foreground }]}>
                  {InboxCopy.part[part]}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, lineHeight: 27, fontWeight: '600' },
  line: { fontSize: 14, lineHeight: 20, marginTop: 3, marginBottom: 14 },
  projects: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  project: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    maxWidth: '100%',
    height: 38,
    paddingHorizontal: 11,
    borderRadius: 19,
    borderWidth: GhostexStrokeWidth,
  },
  off: { opacity: 0.5 },
  projectName: { flexShrink: 1, fontSize: 14 },
  partsTitle: { fontSize: 13, marginTop: 18, marginBottom: 8 },
  parts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  part: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 62,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: GhostexRadii.card,
  },
  partCount: { fontSize: 18, lineHeight: 23, fontWeight: '600', fontVariant: ['tabular-nums'] },
  partName: { fontSize: 13.5, lineHeight: 18 },
});
