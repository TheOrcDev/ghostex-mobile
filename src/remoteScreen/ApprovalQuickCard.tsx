/**
 * One-tap typed approval card shown under the waiting-window snapshot.
 * Built from `src/remoteScreen/ui/` primitives (`DeckButton`, `RemoteScreenIcon`, dark tokens)
 * and reuses `ApprovalCommandBox` / `ApprovalSpansText` so long commands and hidden/bidi
 * characters are always disclosed before one-tap approval.
 * CDXC:SessionChat 2026-11-29 WHY: Quick approval cards must never silently truncate commands
 * with `numberOfLines` or drop hidden/bidi markers; they draw the `gx-chat-core` compact
 * start + counted gap + real-end view (`ApprovalCommandBox` with `compact`) and allow opening
 * the complete command in place.
 */

import { useIsFocused } from '@react-navigation/native';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAnswerGuard } from '../chat/native/cards/AnswerGuard';
import { ApprovalCommandBox, ApprovalSpansText } from '../chat/native/cards/ApprovalText';
import { isShellTool } from '../chat/native/cards/ToneCard';
import { useTranscriptTheme } from '../chat/native/transcript/theme';
import { GhostexStrokeWidth } from '../theme/palette';
import type { Appearance } from '../theme/useAppearance';
import { SnapshotCopy } from './snapshotCopy';
import { resolveFailedRetryDecision, type ApprovalUiState, type TypedApprovalTarget } from './snapshotModel';
import { DeckButton, REMOTE_SCREEN_COLORS, RemoteScreenIcon, useRemoteScreenAppearance, viewerFg74 } from './ui';

export type ApprovalQuickCardProps = {
  approval: TypedApprovalTarget | null;
  state: ApprovalUiState;
  computerName: string;
  onAllow: () => void;
  onDeny: () => void;
  onOpenChat?: () => void;
};

export default function ApprovalQuickCard({
  approval,
  state,
  computerName,
  onAllow,
  onDeny,
  onOpenChat,
}: ApprovalQuickCardProps) {
  const appearance = useRemoteScreenAppearance();
  const darkTranscriptTheme = useTranscriptTheme(false);
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg74 = viewerFg74(appearance);

  const commandDisplay = approval?.commandDisplay ?? null;
  const reasonDisplay = approval?.reasonDisplay ?? null;
  const hasSummary = approval?.summary !== null && approval?.summary !== undefined && approval.summary.length > 0;
  // Without server-produced `commandDisplay` (hidden/bidi markers from `gx-chat-core`), send the
  // user to chat instead of allowing one-tap approval on uninspected raw command text.
  const canAnswerHere = !hasSummary || commandDisplay !== null;

  // A command asked again after its answer can look the same, so its answers are out of sight behind the receipt.
  const inSight = useIsFocused() && (state.kind !== 'receipt' || state.receipt.status === 'failed');
  const guard = useAnswerGuard(JSON.stringify(approval), [SnapshotCopy.deny, SnapshotCopy.allowOnce], inSight);

  // Non-approval waiting prompt (no typed approval card on the server): offer Open the chat.
  if (approval === null) {
    return (
      <View testID="snapshot-waiting-card" style={styles.card}>
        <Text style={styles.title}>{SnapshotCopy.waitingTitle}</Text>
        <Text style={[styles.sub, styles.reason]}>{SnapshotCopy.waitingBody(computerName)}</Text>
        {onOpenChat !== undefined ? (
          <View style={styles.actions}>
            <DeckButton
              testID="snapshot-card-open-chat"
              label={SnapshotCopy.openChat}
              icon="message-circle"
              variant="primary"
              radius={12}
              onPress={onOpenChat}
              style={styles.actionButton}
            />
          </View>
        ) : null}
      </View>
    );
  }

  const actor = approval.actorName ?? SnapshotCopy.agentFallback;

  // Settled terminal receipt (Allowed once / Denied / Already answered / Expired / Permission denied).
  if (state.kind === 'receipt' && state.receipt.status !== 'failed') {
    const receipt = state.receipt;
    let iconName: 'circle-check' | 'square-rounded-x' | 'clock' | 'shield-lock' = 'circle-check';
    let iconColor: string = REMOTE_SCREEN_COLORS.good;
    let title: string = SnapshotCopy.allowedTitle;
    let line: string = SnapshotCopy.allowedLine(
      actor,
      // The marked and shortened text the card showed, never the raw command.
      isShellTool(approval.tool) ? (commandDisplay?.previewText ?? null) : null,
    );

    if (receipt.status === 'denied') {
      iconName = 'square-rounded-x';
      iconColor = fg74;
      title = SnapshotCopy.deniedTitle;
      line = SnapshotCopy.deniedLine(actor);
    } else if (receipt.status === 'alreadyAnswered') {
      iconName = 'circle-check';
      iconColor = fg74;
      title = SnapshotCopy.alreadyAnsweredTitle;
      line = SnapshotCopy.alreadyAnsweredLine;
    } else if (receipt.status === 'expired') {
      iconName = 'clock';
      iconColor = REMOTE_SCREEN_COLORS.slow;
      title = SnapshotCopy.expiredTitle;
      line = SnapshotCopy.expiredLine(computerName);
    } else if (receipt.status === 'permissionDenied') {
      iconName = 'shield-lock';
      iconColor = appearance.danger;
      title = SnapshotCopy.permissionDeniedTitle;
      line = SnapshotCopy.permissionDeniedLine(computerName);
    }

    return (
      <View testID={`snapshot-approval-receipt-${receipt.status}`} style={[styles.card, styles.receiptCard]}>
        <RemoteScreenIcon name={iconName} size={30} color={iconColor} strokeWidth={1.7} />
        <View style={styles.receiptText}>
          <Text style={styles.receiptTitle}>{title}</Text>
          <Text style={styles.sub}>{line}</Text>
        </View>
      </View>
    );
  }

  const submitting = state.kind === 'submitting';
  const submittingDecision = state.kind === 'submitting' ? state.decision : null;
  const failedDecision = resolveFailedRetryDecision(state);

  const denyLabel =
    submittingDecision === 'deny'
      ? SnapshotCopy.sending
      : failedDecision === 'deny'
        ? SnapshotCopy.tryAgain
        : SnapshotCopy.deny;

  const allowLabel =
    submittingDecision === 'allow'
      ? SnapshotCopy.sending
      : failedDecision === 'allow'
        ? SnapshotCopy.tryAgain
        : SnapshotCopy.allowOnce;

  return (
    <View testID="snapshot-approval-card" style={styles.card}>
      <View style={styles.header}>
        <RemoteScreenIcon name="shield-check" size={18} color={REMOTE_SCREEN_COLORS.confirm} strokeWidth={1.9} />
        <View style={styles.headerText}>
          <Text style={styles.title}>{SnapshotCopy.approvalTitle(actor, isShellTool(approval.tool))}</Text>
          <Text style={styles.caption}>{SnapshotCopy.approvalSub(approval.tool, approval.projectName)}</Text>
        </View>
      </View>

      {approval.summary !== null && approval.summary.length > 0 ? (
        <View testID="snapshot-approval-command" style={styles.commandWrap}>
          <ApprovalCommandBox
            display={commandDisplay}
            command={approval.summary}
            shell={isShellTool(approval.tool)}
            cut={approval.commandCut ?? undefined}
            compact
            theme={darkTranscriptTheme}
          />
        </View>
      ) : null}

      {approval.reason !== null && approval.reason.length > 0 ? (
        <ApprovalSpansText
          display={reasonDisplay}
          fallback={approval.reason}
          style={[styles.sub, styles.reason]}
          theme={darkTranscriptTheme}
        />
      ) : null}

      {failedDecision !== null ? (
        <View testID="snapshot-approval-error" style={styles.errorRow}>
          <RemoteScreenIcon name="alert-triangle" size={16} color={appearance.danger} />
          <Text style={[styles.errorText, { color: appearance.danger }]}>
            {SnapshotCopy.sendFailedTitle}. {SnapshotCopy.sendFailedLine}
          </Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        {canAnswerHere ? (
          <>
            <DeckButton
              key="deny"
              testID="snapshot-approval-deny"
              label={denyLabel}
              variant={failedDecision === 'deny' ? 'primary' : 'neutral'}
              radius={12}
              disabled={submitting}
              onPress={guard.press(onDeny)}
              style={styles.actionButton}
            />
            <DeckButton
              key="allow"
              testID="snapshot-approval-allow"
              label={allowLabel}
              variant={failedDecision === 'deny' ? 'neutral' : 'primary'}
              radius={12}
              disabled={submitting}
              onPress={guard.press(onAllow)}
              style={styles.actionButton}
            />
          </>
        ) : onOpenChat !== undefined ? (
          <DeckButton
            testID="snapshot-card-open-chat"
            label={SnapshotCopy.openChat}
            icon="message-circle"
            variant="primary"
            radius={12}
            onPress={onOpenChat}
            style={styles.actionButton}
          />
        ) : null}
      </View>
    </View>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  return StyleSheet.create({
    card: {
      borderRadius: 12,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      paddingVertical: 13,
      paddingHorizontal: 14,
    },
    receiptCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 16,
    },
    receiptText: {
      flex: 1,
      minWidth: 0,
    },
    receiptTitle: {
      color: appearance.foreground,
      fontSize: 16,
      lineHeight: 21,
      fontWeight: '600',
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
    },
    headerText: {
      flex: 1,
      minWidth: 0,
    },
    title: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 19,
      fontWeight: '600',
    },
    caption: {
      color: fg74,
      fontSize: 12,
      lineHeight: 16,
      marginTop: 1,
    },
    commandWrap: {
      marginTop: 10,
    },
    sub: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
    },
    reason: {
      marginTop: 9,
    },
    errorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 9,
    },
    errorText: {
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '500',
    },
    actions: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 13,
    },
    actionButton: {
      flex: 1,
    },
  });
};
