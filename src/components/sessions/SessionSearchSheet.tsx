/**
 * The search over everything (Search in the Sessions screen's bar): the phone's counterpart of the desktop's Quick
 * Access search. A panel over the Sessions list with an autofocused field, a row of kinds under it, and what every
 * visible computer has for the words typed, in groups: chats by name, what was said in them, projects, the Inbox and
 * Live pages, settings, files, GBots and automations, saved prompts. Nothing typed lists the chats, newest first by
 * day; a project's History lists only its closed ones. A tap opens the row the way its own list does (a closed chat is
 * brought back on its computer first, a found message opens its chat there); a long press on a chat shows its messages.
 *
 * What is found and in what order is src/search/; the panel is search/SearchPanel.tsx, loaded on the first opening so
 * the Sessions screen starts without the settings, pages and Markdown it needs.
 */

import { useRef } from 'react';

import type { GhostexSession } from '../../contract/mobileSummary';
import type { MachineRecord } from '../../machines/store';
import type { ChatFind, OtherTarget } from '../../search/rows';
import type { ClosedSession } from '../../sessions/sessionSearch';
import Modal from '../common/AppModal';
import type * as SearchPanelModule from './search/SearchPanel';

export type ProjectHistoryScope = {
  machineId: string;
  projectId: string;
  title: string;
};

export type SessionSearchSheetProps = {
  visible: boolean;
  /** The computers the Sessions list shows (hidden ones are never searched). */
  machines: readonly MachineRecord[];
  /** When set, lists only this project's closed sessions (e.g. Main Hub's History). */
  projectHistory?: ProjectHistoryScope | null;
  onOpen: (machine: MachineRecord, session: GhostexSession, find: ChatFind | null) => void;
  /** Bring a closed session back and open it; rejects with the message to show when it cannot. */
  onRestore: (machine: MachineRecord, session: ClosedSession, find: ChatFind | null) => Promise<void>;
  /** Open anything that is no chat. */
  onOpenTarget: (target: OtherTarget) => void;
  onClose: () => void;
  /** iOS: the search finished going away, so another sheet can present. */
  onDismissed?: () => void;
};

export default function SessionSearchSheet(props: SessionSearchSheetProps) {
  const { visible, onDismissed } = props;
  const panel = useRef<SearchPanelModule.SearchPanelHandle | null>(null);
  // While it goes away it keeps what it showed: the screen empties `projectHistory` as it closes.
  const lastProps = useRef(props);
  if (visible) lastProps.current = props;
  const opened = useRef(false);
  opened.current ||= visible;
  const SearchPanel = opened.current
    ? (require('./search/SearchPanel') as typeof SearchPanelModule).default
    : null;
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => panel.current?.close()}
      onShow={() => panel.current?.focus()}
      {...(onDismissed !== undefined ? { onDismiss: onDismissed } : {})}
    >
      {SearchPanel === null ? null : <SearchPanel {...lastProps.current} visible={visible} handle={panel} />}
    </Modal>
  );
}
