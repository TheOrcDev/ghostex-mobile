/**
 * Post-session lock verification receipt sheet.
 * Built directly on `ViewerDialog` from `src/remoteScreen/ui/`.
 * - Closing without a lock request renders nothing (`lockReceipt === 'not_requested'`).
 * - `confirmed_locked` shows a green-tinted `lock` tile and `"<computer> is locked"`.
 * - `lock_unknown` / `lock_failed` never claims the computer is locked: shows an amber-tinted
 *   `lock-open` tile, `"<computer> may not be locked"`, **Lock it again**, and **Done**.
 * - `lock_denied` and `lock_skipped` state plainly why the computer was not locked.
 */

import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { colorWithOpacity } from '../theme/palette';
import { RemoteScreenSecurityCopy, resolveLockReceiptCopy } from './securityCopy';
import type { LockReceiptKind } from './sessionState';
import {
  REMOTE_SCREEN_COLORS,
  RemoteScreenIcon,
  ViewerDialog,
  type ViewerDialogAction,
} from './ui';

export type EndSessionSheetProps = {
  /** Controls sheet visibility; hidden automatically when `lockReceipt === 'not_requested'`. */
  visible: boolean;
  computerName: string;
  lockReceipt: LockReceiptKind;
  /** True while "Lock it again" is calling `/api/remoteScreenLock`. */
  retryingLock?: boolean;
  onRetryLock?: () => void;
  onDone: () => void;
  testID?: string;
};

export default function EndSessionSheet({
  visible,
  computerName,
  lockReceipt,
  retryingLock = false,
  onRetryLock,
  onDone,
  testID,
}: EndSessionSheetProps) {
  const show = visible && lockReceipt !== 'not_requested';
  const effectiveReceipt: Exclude<LockReceiptKind, 'not_requested'> =
    lockReceipt === 'not_requested' ? 'confirmed_locked' : lockReceipt;
  const copy = useMemo(
    () => resolveLockReceiptCopy(effectiveReceipt, computerName),
    [effectiveReceipt, computerName],
  );

  const tint = copy.tone === 'confirmed' ? REMOTE_SCREEN_COLORS.good : REMOTE_SCREEN_COLORS.slow;
  const iconNode = (
    <View style={[styles.iconTile, { backgroundColor: colorWithOpacity(tint, 15) }]}>
      <RemoteScreenIcon name={copy.tone === 'confirmed' ? 'lock' : 'lock-open'} size={23} color={tint} />
    </View>
  );

  const actions: ViewerDialogAction[] = [];
  if (copy.canRetryLock && onRetryLock !== undefined) {
    actions.push({
      label: retryingLock ? RemoteScreenSecurityCopy.locking : RemoteScreenSecurityCopy.lockItAgain,
      kind: 'primary',
      disabled: retryingLock,
      onPress: onRetryLock,
    });
    actions.push({
      label: RemoteScreenSecurityCopy.done,
      kind: 'neutral',
      disabled: retryingLock,
      onPress: onDone,
    });
  } else {
    actions.push({
      label: RemoteScreenSecurityCopy.done,
      kind: 'primary',
      onPress: onDone,
    });
  }

  return (
    <ViewerDialog
      visible={show}
      onDismiss={onDone}
      title={copy.title}
      message={copy.body}
      iconNode={iconNode}
      actions={actions}
      testID={testID ?? 'remote-screen-end-session-sheet'}
    />
  );
}

const styles = StyleSheet.create({
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
