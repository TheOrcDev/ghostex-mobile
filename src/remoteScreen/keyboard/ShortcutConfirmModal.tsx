/**
 * Dangerous shortcut confirmation dialog.
 * Reused both for keyboard shortcuts (on-screen ⌘Q, ⌘W, ⌥⌘Esc, ⌃⌘Q, Alt+F4, Super+L via strip,
 * panel, or armed modifier + letter) and from `ActionsSheet.tsx` ("Close, quit or lock").
 * Built directly on the shared always-dark `ViewerDialog` primitive.
 */

import type { ReactNode } from 'react';
import { Image, StyleSheet } from 'react-native';

import { ViewerDialog, type RemoteScreenIconName } from '../ui';
import { RemoteScreenKeyboardCopy } from './copy';
import type { DangerousShortcutKind, DangerousShortcutSpec } from './keysyms';

export type ShortcutConfirmTarget = {
  /** Computer display name (`machineDisplayLabel`). */
  computerName?: string;
  /** Frontmost application name when known (e.g. `Safari`). */
  appName?: string;
  /** Frontmost window title when known (e.g. `Launch notes`). */
  windowTitle?: string;
  /** Optional 44 × 44 app icon image URI (e.g. from host metadata). */
  appIconUri?: string;
  /** Optional custom 44 × 44 leading icon node. */
  appIconNode?: ReactNode;
};

export type ShortcutConfirmModalProps = {
  visible: boolean;
  spec: DangerousShortcutSpec | null;
  target?: ShortcutConfirmTarget;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
};

function defaultIconForKind(kind: DangerousShortcutKind): RemoteScreenIconName {
  switch (kind) {
    case 'quit':
      return 'square-rounded-x';
    case 'closeWindow':
      return 'browser-x';
    case 'forceQuit':
      return 'alert-triangle';
    case 'lock':
      return 'lock';
    case 'logOut':
    case 'lockAndEnd':
      return 'logout';
  }
}

export default function ShortcutConfirmModal({
  visible,
  spec,
  target,
  onConfirm,
  onCancel,
  testID,
}: ShortcutConfirmModalProps) {
  const activeSpec = spec;
  const computerName =
    target?.computerName !== undefined && target.computerName.trim().length > 0
      ? target.computerName.trim()
      : RemoteScreenKeyboardCopy.defaultComputer;

  const copy =
    activeSpec !== null
      ? RemoteScreenKeyboardCopy.confirmDialog(activeSpec.kind, {
          computerName,
          appName: target?.appName,
          windowTitle: target?.windowTitle,
        })
      : { title: '', message: '', confirmLabel: '' };

  const showAppIcon = activeSpec !== null && (activeSpec.kind === 'quit' || activeSpec.kind === 'closeWindow');
  const iconNode =
    showAppIcon && target?.appIconNode !== undefined ? (
      target.appIconNode
    ) : showAppIcon && target?.appIconUri !== undefined && target.appIconUri.length > 0 ? (
      <Image source={{ uri: target.appIconUri }} style={styles.appIcon} resizeMode="contain" />
    ) : undefined;

  const icon = iconNode === undefined && activeSpec !== null ? defaultIconForKind(activeSpec.kind) : undefined;
  const shortcutKeys = activeSpec?.keyCaps ?? [];
  const subtitle = shortcutKeys.length > 0 ? RemoteScreenKeyboardCopy.onComputer(computerName) : undefined;

  return (
    <ViewerDialog
      visible={visible && activeSpec !== null}
      onDismiss={onCancel}
      title={copy.title}
      shortcutKeys={shortcutKeys}
      subtitle={subtitle}
      message={copy.message}
      icon={icon}
      iconNode={iconNode}
      testID={testID ?? 'shortcut-confirm-modal'}
      actions={[
        { label: copy.confirmLabel, kind: 'destructive', onPress: onConfirm },
        { label: RemoteScreenKeyboardCopy.cancel, kind: 'neutral', onPress: onCancel },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  appIcon: {
    width: 44,
    height: 44,
    borderRadius: 10,
  },
});
