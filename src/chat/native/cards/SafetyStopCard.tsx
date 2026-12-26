/**
 * The card above the chat box after a safety check stopped Claude (`safetyStop`, gx-chat-core
 * `questions/model_switch.rs`): what happened, and a button per way out. The stopped message waits in the box under it,
 * so the composer stays. Port of desktop `safety_stop.rs`.
 */
import { Text } from 'react-native';

import { safetyStopWords } from '../../../copy/safetyStop';
import type { ChatDocument } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { useAnswerGuard } from './AnswerGuard';
import { RECONNECTING_NOTE } from './answers';
import { realOf, realStr } from './json';
import { useCardText } from './primitives';
import { ToneButton, ToneCard } from './ToneCard';

export function SafetyStopCard({ chat, document }: { chat: RustChat; document: ChatDocument }) {
  const cardText = useCardText();
  const card = document.safetyStop ?? null;
  // Named by the question itself: two stops can read the same, and the words drawn are translated.
  const guard = useAnswerGuard(
    card === null ? '' : JSON.stringify(realOf(document.prompt)),
    card?.options.map((option) => realStr(option, 'label')) ?? [],
  );
  if (card === null) return null;
  return (
    <ToneCard
      tone="warning"
      title={safetyStopWords(card.title)}
      body={[
        // In the body, not `detail`, which is one line and cut the sentence off.
        <Text key="text" style={cardText.prose}>
          {safetyStopWords(card.text)}
        </Text>,
        ...(card.reconnecting
          ? [
              <Text key="reconnecting" style={cardText.prose}>
                {RECONNECTING_NOTE}
              </Text>,
            ]
          : []),
      ]}
      footerEnd={card.options.map((option, index) => (
        <ToneButton
          key={index}
          kind={option.primary ? 'primary' : 'secondary'}
          label={safetyStopWords(option.label)}
          disabled={card.busy}
          onPress={guard.press(() => chat.dispatch({ type: 'questionOption', index }))}
        />
      ))}
    />
  );
}
