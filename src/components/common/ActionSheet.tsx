/**
 * Generic action sheet: the app's dialog sheet (`HostedDialogSheet`) with a title/subtitle header and a scrollable
 * list of choice rows (label + optional detail line, destructive tint, disabled state, radio mark), the same rows
 * `showAlert()` draws for three or more choices. Half folded like a laptop it starts below the fold and its list
 * scrolls inside.
 */

import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { useConfirmInPlace } from './confirmInPlace';
import { HostedDialogSheet } from './dialog/AlertHost';
import { DialogMessage, DialogRow, DialogRows, DialogTitle } from './dialog/DialogParts';

export type ActionSheetItem = {
  key: string;
  label: string;
  /** The saved computer a row names: its label is drawn by `ComputerNameText`, which keeps that computer's own name. */
  machineId?: string;
  /** Muted description line under the label. */
  detail?: string;
  /** Keeps `detail` on one line, cut with an ellipsis. */
  detailOneLine?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  /** The quiet "Recommended" after the label. */
  recommended?: boolean;
  /** Set on every row of a sheet that picks one choice: the row is a radio button, on when true. */
  selected?: boolean;
  /**
   * The row asks "Are you sure?" in its own place before it acts (./confirmInPlace.ts): the first tap changes its
   * label and keeps the sheet open, a second tap at least 200 ms later runs `onPress`.
   */
  confirm?: boolean;
  onPress: () => void;
};

export type ActionSheetProps = {
  visible: boolean;
  title: string;
  subtitle?: string;
  items: ActionSheetItem[];
  onClose: () => void;
  /** The sheet has finished leaving: another sheet can open now (iOS shows one at a time). */
  onClosed?: () => void;
};

export default function ActionSheet({ visible, title, subtitle, items, onClose, onClosed }: ActionSheetProps) {
  const confirm = useConfirmInPlace(visible);
  // Sheets list sessions, projects, accounts, remotes and paths: every drawn string is masked in Broadcast mode.
  const masked = useWasmMaskedTexts([
    title,
    subtitle ?? '',
    ...items.flatMap((item) => [item.label, item.detail ?? '']),
  ]);
  return (
    <HostedDialogSheet visible={visible} onDismiss={onClose} onClosed={onClosed} accessibilityLabel={masked(title)}>
      <DialogTitle>{masked(title)}</DialogTitle>
      {subtitle !== undefined && subtitle.length > 0 ? <DialogMessage>{masked(subtitle)}</DialogMessage> : null}
      <DialogRows>
        {items.map((item) => (
          <DialogRow
            key={item.key}
            label={confirm.label(item.key, item.machineId !== undefined ? item.label : masked(item.label))}
            {...(item.machineId !== undefined ? { machineId: item.machineId } : {})}
            {...(item.detail !== undefined ? { detail: masked(item.detail) } : {})}
            destructive={item.destructive === true}
            disabled={item.disabled === true}
            recommended={item.recommended === true}
            detailOneLine={item.detailOneLine === true}
            {...(item.selected !== undefined ? { selected: item.selected } : {})}
            onPress={() => {
              if (item.confirm === true) confirm.press(item.key, item.onPress);
              else {
                confirm.disarm();
                item.onPress();
              }
            }}
          />
        ))}
      </DialogRows>
    </HostedDialogSheet>
  );
}
