/**
 * Shared now, on Pages & ports: every Live page and port the computer shares by link, as the computer's Settings >
 * Sharing lists them, with one Stop all. A row opens the same sheet as Share, where that one link is copied or stopped.
 */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Masked } from '../../broadcast/Masked';
import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { showToast } from '../../components/common/appToast';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { CountBadge } from '../../components/common/CountBadge';
import { ChevronRightGlyph } from '../../components/onboarding/SetupIcons';
import { SharedNowCopy } from '../../copy/sharedNow';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { formatShareRemaining, sharingRpc, type ShareItem } from '../../sharing/api';
import type { ShareSheetTarget } from '../../sharing/ShareLinkSheet';
import { useAppearance } from '../../theme/useAppearance';
import { useWebPreviewStyles } from './styles';

function targetOf(share: ShareItem): ShareSheetTarget | null {
  if (share.kind === 'page') {
    return share.pageId === undefined ? null : { kind: 'page', pageId: share.pageId, title: share.title };
  }
  return share.port === undefined ? null : { kind: 'port', port: share.port, title: share.title };
}

function shareTitle(share: ShareItem): string {
  if (share.title.trim().length > 0) return share.title;
  return share.port === undefined ? SharedNowCopy.livePage : `localhost:${share.port}`;
}

/** "Live page · Expires in 3 h", "localhost:3000 · Until stopped · Passcode on". */
function shareDetail(share: ShareItem): string {
  return [
    share.kind === 'port' && share.port !== undefined ? `localhost:${share.port}` : SharedNowCopy.livePage,
    formatShareRemaining(share.expiresAtMs ?? null),
    share.passcodeRequired === true || share.hasPasscode === true ? SharedNowCopy.passcodeOn : null,
  ]
    .filter((part) => part !== null)
    .join(' · ');
}

export function SharedNow({
  machine,
  shares,
  onManage,
}: {
  machine: MachineConnectionTarget;
  shares: readonly ShareItem[];
  onManage: (target: ShareSheetTarget) => void;
}) {
  const appearance = useAppearance();
  const styles = useWebPreviewStyles();
  const masked = useWasmMaskedTexts(shares.map(shareTitle));
  const [confirming, setConfirming] = useState(false);
  const [stopping, setStopping] = useState(false);

  const stopAll = () => {
    setConfirming(false);
    setStopping(true);
    void sharingRpc(machine, { op: 'stopAll' }).then((answer) => {
      setStopping(false);
      if (answer.error !== null) showToast(SharedNowCopy.failed, { error: true, title: SharedNowCopy.failedTitle });
    });
  };

  return (
    <>
      <View style={styles.sectionHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
          <Text style={styles.sectionHeaderTitle}>{SharedNowCopy.title}</Text>
          <CountBadge count={shares.length} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: stopping, busy: stopping }}
          disabled={stopping}
          onPress={() => setConfirming(true)}
          style={({ pressed }) => [
            styles.pillButton,
            pressed && styles.pillButtonPressed,
            stopping && styles.openButtonDisabled,
          ]}
        >
          <Text style={styles.pillButtonLabel}>{SharedNowCopy.stopAll}</Text>
        </Pressable>
      </View>
      <View style={styles.listSection}>
        {shares.map((share, index) => {
          const target = targetOf(share);
          return (
            <Pressable
              key={share.shareId}
              accessibilityRole="button"
              accessibilityLabel={`${masked(shareTitle(share))}, ${shareDetail(share)}`}
              accessibilityHint={target === null ? undefined : SharedNowCopy.manageHint}
              disabled={target === null}
              onPress={() => {
                if (target !== null) onManage(target);
              }}
              style={({ pressed }) => [
                styles.portRow,
                index > 0 && styles.portRowDivided,
                pressed && styles.portRowPressed,
              ]}
            >
              <View style={styles.portRowBody}>
                <Text numberOfLines={2} style={styles.portPageTitle}>
                  {masked(shareTitle(share))}
                </Text>
                <Text style={styles.portRowDescription}>
                  <Masked text={shareDetail(share)} />
                </Text>
              </View>
              {target === null ? null : <ChevronRightGlyph size={16} color={appearance.muted} />}
            </Pressable>
          );
        })}
      </View>
      <ConfirmDialog
        visible={confirming}
        title={SharedNowCopy.confirmTitle}
        body={SharedNowCopy.confirmBody}
        confirmLabel={SharedNowCopy.stopAll}
        destructive
        onConfirm={stopAll}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
