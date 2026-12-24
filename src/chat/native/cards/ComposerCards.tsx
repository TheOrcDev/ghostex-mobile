/**
 * The cards above the chat box the chat core makes itself (`composerCards` in its document,
 * `packages/gx-chat-core/src/extras/composer_cards.rs`): Agent not responding with Keep waiting
 * and Force stop, and Branch changed with Switch back and a close button. Each is the notices'
 * tone card. Port of desktop `composer_cards.rs`.
 *
 * `warnings` picks the group: the warning card stacks with the error banners above the dock
 * (`NativeChatErrorCards`), the others with the cards just above the chat box (`NativeChatCards`).
 */

import { Text } from 'react-native';

import type { ChatDocument } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { ErrorLine } from './ErrorLine';
import type { GlyphName } from './icons';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import type { UserAction } from '../../rust/actions';
import type { CardHostAction } from './types';
import { ToneButton, ToneCard, ToneDismiss } from './ToneCard';
import { themedStyles } from '../transcript/theme';

function cardsOf(document: ChatDocument | null, warnings: boolean): JsonRecord[] {
  return arr(document?.composerCards)
    .map(obj)
    .filter(
      (card): card is JsonRecord =>
        card !== null && str(card, 'id').length > 0 && (str(card, 'tone') === 'warning') === warnings,
    );
}

/** Whether the group draws anything (`chatCardsShown` / `chatErrorCardsShown`). */
export function composerCardsShown(document: ChatDocument | null, warnings: boolean): boolean {
  return cardsOf(document, warnings).length > 0;
}

export function ComposerCards({
  chat,
  document,
  warnings,
  onHostAction,
}: {
  chat: RustChat;
  document: ChatDocument;
  warnings: boolean;
  onHostAction?: CardHostAction | undefined;
}) {
  const cards = cardsOf(document, warnings);
  if (cards.length === 0) return null;
  return (
    <>
      {cards.map((card) => (
        <ComposerCard key={str(card, 'id')} chat={chat} card={card} {...(onHostAction !== undefined ? { onHostAction } : {})} />
      ))}
    </>
  );
}

function ComposerCard({
  chat,
  card,
  onHostAction,
}: {
  chat: RustChat;
  card: JsonRecord;
  onHostAction?: CardHostAction;
}) {
  const styles = useStyles();
  const press = (command: JsonRecord | null) => {
    // The settings pages are the screen's to open, on this chat's computer.
    const type = command === null ? '' : str(command, 'type');
    if (type === 'openAccountsSettings' || type === 'openAgentSettings') onHostAction?.(type);
    else chat.dispatch(command as UserAction);
  };
  const busy = isTrue(card, 'busy');
  const error = str(card, 'error');
  const icon = str(card, 'icon');
  const close = obj(card.close);
  const actions = arr(card.actions)
    .map(obj)
    .filter((action): action is JsonRecord => action !== null);
  return (
    <ToneCard
      tone={str(card, 'tone')}
      icon={icon.length > 0 ? (icon as GlyphName) : undefined}
      title={str(card, 'title')}
      trailing={
        close === null ? undefined : (
          <ToneDismiss
            onPress={() => {
              if (!busy) chat.dispatch(close.command as UserAction);
            }}
          />
        )
      }
      body={[
        <Text key="body" style={styles.body}>
          {str(card, 'body')}
        </Text>,
        error.length > 0 ? <ErrorLine key="error" message={error} /> : null,
      ]}
      footerEnd={actions.map((action) => (
        <ToneButton
          key={str(action, 'id')}
          kind={isTrue(action, 'primary') ? 'primary' : isTrue(action, 'danger') ? 'danger' : 'secondary'}
          label={str(action, 'label')}
          disabled={busy}
          onPress={() => press(obj(action.command))}
        />
      ))}
    />
  );
}

const useStyles = themedStyles((P) => ({
  body: {
    color: P.cardMuted,
    fontSize: 13,
    lineHeight: 19,
  },
}));
