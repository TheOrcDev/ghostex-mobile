/**
 * Result sheet for the Export Transcript agent action (plan 015 §6).
 *
 * The markdown file the daemon wrote lives on the MACHINE's filesystem, not on
 * the phone, so the sheet can only show its absolute path and offer the two
 * things that path is good for: handing it to a fresh agent conversation on
 * that same machine, or copying it so the user can mention it themselves.
 *
 * Presentation follows the app's other bottom sheets (ActionSheet/LogsSheet):
 * modal backdrop, sheet card, selectable monospace body, action rows. Half folded
 * like a laptop it starts below the fold and scrolls inside, as they do.
 */

import { useMemo, useEffect, useRef, useState } from 'react';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Masked, MaskedPath } from '../../broadcast/Masked';
import { useFoldSheetMaxHeight } from '../common/foldAvoidance';
import { useModalSafeArea } from '../common/modalSafeArea';
import * as Clipboard from 'expo-clipboard';

import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useHoldAutoReload } from '../../updates/reloadRestore';
import SheetBackdrop from '../common/SheetBackdrop';

export type ExportTranscriptSheetProps = {
  visible: boolean;
  /** Session the transcript was exported from — the sheet's subtitle. */
  sessionTitle: string;
  /** Absolute path of the exported markdown file on the machine. */
  path: string;
  /** Agent the follow-up conversation starts (empty hides that row). */
  agentLabel: string;
  /** True while the follow-up session is being created. */
  starting: boolean;
  /** Failure of the last in-sheet action, in the standard error copy. */
  error: string | null;
  onStartNewConversation: () => void;
  onClose: () => void;
};

const COPIED_RESET_MS = 2000;

export default function ExportTranscriptSheet({
  visible,
  sessionTitle,
  path,
  agentLabel,
  starting,
  error,
  onStartNewConversation,
  onClose,
}: ExportTranscriptSheetProps) {
  const appearance = useAppearance();
  useHoldAutoReload(visible, 'export-transcript');
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const safe = useModalSafeArea();
  const foldMaxHeight = useFoldSheetMaxHeight({ avoidsKeyboard: false });
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
    },
    [],
  );

  const copyPath = (): void => {
    void Clipboard.setStringAsync(path).then(() => {
      setCopied(true);
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), COPIED_RESET_MS);
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, safe.frame]}>
        <SheetBackdrop onPress={onClose} hasCloseButton={false} />
        <View
          style={[styles.sheet, safe.sheetFooter, foldMaxHeight !== undefined && { maxHeight: foldMaxHeight }]}
        >
          <Text style={styles.title}>Transcript Exported</Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            <Masked text={sessionTitle} />
          </Text>
          <ScrollView style={styles.pathBox} contentContainerStyle={styles.pathContent}>
            <Text selectable style={styles.path}>
              <MaskedPath path={path} />
            </Text>
          </ScrollView>
          {error !== null && error.length > 0 ? <Text style={styles.error}>
              <Masked text={error} />
            </Text> : null}
          <View style={styles.rows}>
            {agentLabel.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                disabled={starting}
                style={({ pressed }) => [
                  styles.row,
                  pressed ? styles.rowPressed : null,
                  starting ? styles.rowDisabled : null,
                ]}
                onPress={onStartNewConversation}
              >
                <Text style={styles.rowLabel}>{starting ? 'Handing off…' : 'Handoff'}</Text>
                <Text style={styles.rowDetail}>
                  {`Opens a new ${agentLabel} session in this project with the transcript mentioned in its input, ready for your prompt. Nothing is sent for you.`}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
              onPress={copyPath}
            >
              <Text style={styles.rowLabel}>{copied ? 'Copied' : 'Copy path'}</Text>
              <Text style={styles.rowDetail}>The file stays on the machine that ran the agent.</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (appearance: Appearance) => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: appearance.background,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
    paddingTop: 14,
    paddingHorizontal: 12,
    maxHeight: '80%',
  },
  title: {
    color: appearance.foreground,
    fontSize: 15,
    fontWeight: 'bold',
    paddingHorizontal: 4,
  },
  subtitle: {
    color: appearance.muted,
    fontSize: 12,
    marginTop: 4,
    paddingHorizontal: 4,
  },
  pathBox: {
    marginTop: 10,
    maxHeight: 120,
    borderRadius: GhostexRadii.input,
    backgroundColor: appearance.input,
  },
  pathContent: {
    padding: 10,
  },
  path: {
    color: appearance.foreground,
    fontFamily: 'monospace',
    fontSize: 12,
  },
  error: {
    color: appearance.danger,
    fontSize: 12,
    marginTop: 8,
    paddingHorizontal: 4,
  },
  rows: {
    marginTop: 10,
    gap: 6,
  },
  row: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: GhostexRadii.row,
    backgroundColor: appearance.card,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
  },
  rowPressed: {
    backgroundColor: appearance.cardActive,
  },
  rowDisabled: {
    opacity: 0.4,
  },
  rowLabel: {
    color: appearance.foreground,
    fontSize: 14,
    fontWeight: 'bold',
  },
  rowDetail: {
    color: appearance.muted,
    fontSize: 12,
    marginTop: 2,
  },
});
