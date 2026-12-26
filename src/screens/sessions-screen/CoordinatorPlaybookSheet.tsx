/**
 * The phone's View playbook: the playbook an orchestrator reads, read-only, opened from its row's
 * long-press menu or its chat's More sheet. Opens immediately with cached/prefetched text (no
 * spinner when known) and quietly refreshes in place via direct HTTP `/api/readCoordinatorGuide`
 * (falling back to `ghostex coordinator guide --project-id` on older computers). The desktop shows
 * the same page from the same row (apps/desktop/src/app/window/coordinator_details_modal.rs).
 *
 * CDXC:Coordinators 2026-11-09 WHY: the user: "i still don't know how a user can see the
 * coordinator playbook". The overrides are edited in Settings > Coordinators (the computer's, or
 * the phone's CoordinatorsPage.tsx), so this sheet only reads.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import Modal from '../../components/common/AppModal';
import MarkdownBox from '../../components/common/MarkdownBox';
import { DialogButton, DialogButtonPair } from '../../components/common/dialog/DialogParts';
import { useModalSafeArea } from '../../components/common/modalSafeArea';
import { useFoldCardPlacement } from '../../components/common/foldAvoidance';
import SheetBackdrop from '../../components/common/SheetBackdrop';
import { fetchCoordinatorPlaybook } from '../../coordinators/coordinatorCache';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { Masked } from '../../broadcast/Masked';
import { useHoldAutoReload } from '../../updates/reloadRestore';

/** Wait before showing a spinner on a cold uncached open so fast reads never flash. */
const LOADING_INDICATOR_DELAY_MS = 250;

/**
 * The playbook a project's coordinators read: direct HTTP `/api/readCoordinatorGuide` over the
 * warm link with automatic fallback to `ghostex coordinator guide --project-id` on older
 * computers, cached per `(machine, projectId)`.
 */
export function loadCoordinatorPlaybook(
  machine: MachineConnectionTarget,
  projectId: string,
): Promise<string> {
  return fetchCoordinatorPlaybook(machine, projectId);
}

export type CoordinatorPlaybookSheetProps = {
  /** Cached playbook text already known in memory; rendered immediately with no spinner. */
  initialGuide?: string | null;
  /** The guide's text; a rejection shows its message in the sheet while preserving cached text. */
  load: () => Promise<string>;
  /** The computer's name (`machineName`), for loading copy and the line when it shows no playbook. */
  computer: string;
  onClose: () => void;
};

export default function CoordinatorPlaybookSheet({
  initialGuide = null,
  load,
  computer,
  onClose,
}: CoordinatorPlaybookSheetProps) {
  useHoldAutoReload(true, 'coordinator-playbook');
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [guide, setGuide] = useState<string | null>(initialGuide ?? null);
  const [loadingVisible, setLoadingVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const guideRef = useRef(guide);
  guideRef.current = guide;
  const loadRef = useRef(load);
  loadRef.current = load;
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearLoadingTimer = useCallback(() => {
    if (loadingTimerRef.current !== null) {
      clearTimeout(loadingTimerRef.current);
      loadingTimerRef.current = null;
    }
  }, []);

  const startLoad = useCallback(() => {
    const seq = ++loadSeqRef.current;
    setError(null);
    clearLoadingTimer();
    setLoadingVisible(false);
    if (guideRef.current === null) {
      loadingTimerRef.current = setTimeout(() => {
        loadingTimerRef.current = null;
        if (mountedRef.current && guideRef.current === null) {
          setLoadingVisible(true);
        }
      }, LOADING_INDICATOR_DELAY_MS);
    }
    loadRef.current().then(
      (text) => {
        if (!mountedRef.current || loadSeqRef.current !== seq) return;
        clearLoadingTimer();
        setLoadingVisible(false);
        setError(null);
        if (guideRef.current !== text) setGuide(text);
      },
      (loadError: unknown) => {
        if (!mountedRef.current || loadSeqRef.current !== seq) return;
        clearLoadingTimer();
        setLoadingVisible(false);
        setError(loadError instanceof Error ? loadError.message : String(loadError));
      },
    );
  }, [clearLoadingTimer]);

  useEffect(() => {
    mountedRef.current = true;
    startLoad();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      clearLoadingTimer();
    };
  }, [clearLoadingTimer, startLoad]);

  const safe = useModalSafeArea();
  const placement = useFoldCardPlacement({ avoidsKeyboard: false });
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, safe.cardPadding(24), placement.style]}>
        <SheetBackdrop onPress={onClose} hasCloseButton />
        <View style={styles.card} onLayout={placement.onCardLayout}>
          <Text style={styles.title}>Coordinator playbook</Text>
          <Text style={styles.body}>
            What this coordinator follows: Ghostex&apos;s playbook and your reply format, then your overrides, which it
            follows over the playbook. Edit your overrides in Settings &gt; Coordinators.
          </Text>
          {guide === null && loadingVisible && error === null ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={appearance.muted} />
              <Text style={styles.loadingText}>{`Loading playbook from ${computer}…`}</Text>
            </View>
          ) : null}
          {guide !== null ? (
            <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
              {guide.length > 0 ? (
                <MarkdownBox text={guide} />
              ) : (
                <Text style={styles.guide}>{`No playbook came from ${computer}.`}</Text>
              )}
            </ScrollView>
          ) : null}
          {error !== null ? (
            <Text style={styles.error}>
              <Masked text={error} />
            </Text>
          ) : null}
          {error !== null ? (
            <DialogButtonPair>
              <DialogButton label="Close" kind="neutral" onPress={onClose} />
              <DialogButton label="Try again" kind="primary" onPress={startLoad} />
            </DialogButtonPair>
          ) : (
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.closeButton, pressed && styles.closeButtonPressed]}
              onPress={onClose}
            >
              <Text style={styles.closeLabel}>Close</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    // The same card as the Goal & Instructions and Memory sheets (CoordinatorDetailsSheet.tsx).
    backdrop: {
      flex: 1,
      justifyContent: 'center',
      padding: 24,
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    card: {
      backgroundColor: appearance.background,
      borderRadius: 12,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      maxHeight: '100%',
      overflow: 'hidden',
      padding: 16,
    },
    title: {
      color: appearance.foreground,
      fontSize: 17,
      fontWeight: 'bold',
    },
    body: {
      color: appearance.muted,
      fontSize: 12,
      marginTop: 8,
      lineHeight: 17,
    },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 14,
    },
    loadingText: {
      color: appearance.muted,
      fontSize: 13,
    },
    error: {
      color: appearance.muted,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 14,
    },
    scroll: {
      marginTop: 12,
      flexGrow: 0,
      flexShrink: 1,
      borderRadius: 8,
      backgroundColor: appearance.card,
    },
    scrollContent: {
      padding: 12,
    },
    guide: {
      color: appearance.foreground,
      fontSize: 13,
      lineHeight: 19,
    },
    closeButton: {
      marginTop: 16,
      borderRadius: 8,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      paddingVertical: 10,
    },
    closeButtonPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    closeLabel: {
      color: appearance.foreground,
      fontSize: 14,
    },
  });
