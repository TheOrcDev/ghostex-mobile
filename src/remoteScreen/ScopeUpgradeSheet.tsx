/**
 * Explicit confirmation dialog before widening scope from a single window to a full display
 * . Built on `ViewerDialog` so it presents cleanly over
 * `WindowPickerSheet` in always-dark viewer appearance on both iOS and Android.
 */

import { SnapshotCopy } from './snapshotCopy';
import { ViewerDialog } from './ui';

export type ScopeUpgradeSheetProps = {
  visible: boolean;
  currentWindowLabel: string;
  targetDisplayLabel: string;
  computerName: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function ScopeUpgradeSheet({
  visible,
  currentWindowLabel,
  targetDisplayLabel,
  computerName,
  onConfirm,
  onCancel,
}: ScopeUpgradeSheetProps) {
  return (
    <ViewerDialog
      testID="scope-upgrade-dialog"
      visible={visible}
      onDismiss={onCancel}
      icon="device-desktop"
      title={SnapshotCopy.scopeUpgradeTitle}
      message={SnapshotCopy.scopeUpgradeBody(
        currentWindowLabel || SnapshotCopy.oneWindowFallback,
        targetDisplayLabel,
        computerName,
      )}
      actions={[
        {
          label: SnapshotCopy.scopeUpgradeConfirm(targetDisplayLabel),
          kind: 'primary',
          onPress: onConfirm,
        },
        {
          label: SnapshotCopy.cancel,
          kind: 'neutral',
          onPress: onCancel,
        },
      ]}
    />
  );
}
