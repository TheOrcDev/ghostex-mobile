/**
 * What was sent from a Live page and still waits on the phone, because its computer can't be reached or is busy
 * (pageAnswers.ts, where the user's decision is): a card above the chat box of the chat the page was open in, and one
 * at the top of the Inbox. It looks like the card under a message that waits for its computer
 * (`transcript/DeliveryCard.tsx`): a grey clock, the title, one or two sentences, Cancel.
 */

import { ScrollView, Text, View } from 'react-native';

import { useWasmMaskedText } from '../../../broadcast/wasmMask';
import { NoticeCard } from '../../../components/common/NoticeCard';
import { PageAnswersCopy } from '../../../copy';
import { machineNameById } from '../../../machines/store';
import { themedStyles } from '../transcript/theme';
import { cancelPageAnswers, sendPageAnswersAgain, useWaitingPages, type WaitingPage } from './pageAnswers';
import { ToneButton, ToneCard } from './ToneCard';

const words = ({ kind, stopped, title, machineId }: WaitingPage): { title: string; text: string } => {
  const named = [title.length > 0 ? title : PageAnswersCopy.untitled, machineNameById(machineId)] as const;
  return stopped
    ? { title: PageAnswersCopy.stoppedTitle[kind], text: PageAnswersCopy.stopped(...named) }
    : { title: PageAnswersCopy.waitingTitle[kind], text: PageAnswersCopy.waiting(...named) };
};

function WaitingCard({ page }: { page: WaitingPage }) {
  const styles = useStyles();
  const { title, text } = words(page);
  const shown = useWasmMaskedText(text, { chat: true });
  return (
    <ToneCard
      tone="terminal"
      icon="clock"
      title={title}
      accessibilityLabel={`${title}. ${shown}`}
      body={[
        <Text key="text" style={styles.text}>
          {shown}
        </Text>,
      ]}
      footerEnd={[
        <ToneButton
          key="cancel"
          label={PageAnswersCopy.cancel}
          kind="secondary"
          onPress={() => cancelPageAnswers(page.id)}
        />,
        page.stopped ? (
          <ToneButton
            key="again"
            label={PageAnswersCopy.sendAgain}
            kind="primary"
            onPress={() => sendPageAnswersAgain(page.id)}
          />
        ) : null,
      ]}
    />
  );
}

/** The cards of one chat. What an earlier app kept does not say which chat it is from: every chat of its computer shows it. */
export function PageAnswersWaiting({
  machineId,
  sessionId,
  gapBelow,
}: {
  machineId: string;
  sessionId: string;
  gapBelow: number;
}) {
  const styles = useStyles();
  const waiting = useWaitingPages((state) => state.pages);
  const pages = waiting.filter(
    (page) => page.machineId === machineId && (page.from === undefined || page.from.sessionId === sessionId),
  );
  if (pages.length === 0) return null;
  return (
    <ScrollView
      style={styles.band}
      contentContainerStyle={[styles.stack, { paddingBottom: gapBelow }]}
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
    >
      {pages.map((page) => (
        <WaitingCard key={page.id} page={page} />
      ))}
    </ScrollView>
  );
}

/** Every one of them, on the Inbox page. */
export function PageAnswersWaitingNotices() {
  const pages = useWaitingPages((state) => state.pages);
  if (pages.length === 0) return null;
  return (
    <View style={{ gap: 8, paddingHorizontal: 8, paddingBottom: 10 }}>
      {pages.map((page) => {
        const { title, text } = words(page);
        const cancel = { label: PageAnswersCopy.cancel, onPress: () => cancelPageAnswers(page.id) };
        const again = { label: PageAnswersCopy.sendAgain, onPress: () => sendPageAnswersAgain(page.id) };
        return (
          <NoticeCard
            key={page.id}
            icon="clock"
            title={title}
            detail={text}
            lightAction={!page.stopped}
            action={page.stopped ? again : cancel}
            secondaryAction={page.stopped ? cancel : null}
          />
        );
      })}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  // Two cards fit; more scroll.
  band: { flexGrow: 0, width: '100%', maxHeight: 300 },
  stack: { gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  text: { color: P.cardMuted, fontSize: 13, lineHeight: 18 },
}));
