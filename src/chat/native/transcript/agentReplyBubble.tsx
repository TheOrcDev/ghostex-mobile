/**
 * Agent replies in a bubble (`chatLook.agentBubble`, gx-chat-core `transcript/chat_look.rs`): a turn's final reply
 * (an id in `finalIds`) draws its words inside a bubble shaped like your message bubble, filled with your bubble's
 * own colour (see-through over the theme's artwork, as yours is); its thinking, tool calls and cards stay outside it.
 * Port of desktop `agent_reply_bubble.rs`.
 *
 * CDXC:SessionChat 2026-12-10 DECISION: User: "please make the bg color of agent chat bubble match the user's message
 * bg". Supersedes the neutral grey lift of 2026-12-09.
 *
 * CDXC:SessionChat 2026-12-09 SEE-ALSO:
 * packages/gx-chat-core/src/transcript/chat_look.rs (the user decision), packages/gx-chat-core/visual/agent-reply-bubble.json (the
 * tones below), apps/desktop/src/app/native_chat/agent_reply_bubble.rs (the desktop draws the same bubble).
 */

import type { ReactNode } from 'react';
import { View } from 'react-native';

import { GhostexUiScale } from '../../../theme/palette';
import type { ChatLook } from '../../rust/document';
import { useChatGlassFills } from './glassFills';
import type { TranscriptTheme } from './theme';

/** `packages/gx-chat-core/visual/agent-reply-bubble.json`. */
const BUBBLE = { padding: 12 };

/** Agent replies in a bubble is on. */
export function agentBubble(look: ChatLook): boolean {
  return look.agentBubble === true;
}

/** `children` (a reply's words) inside the agent reply bubble, across the reply's column. */
export function AgentReplyBubble({ theme, children }: { theme: TranscriptTheme; children: ReactNode }) {
  const fills = useChatGlassFills(theme);
  return (
    <View
      style={{
        alignSelf: 'stretch',
        minWidth: 0,
        borderRadius: GhostexUiScale.chat,
        padding: BUBBLE.padding,
        backgroundColor: fills.userBubble,
      }}
    >
      {children}
    </View>
  );
}
