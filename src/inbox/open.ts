/** Opens an Inbox item in its chat: a ping at what it asks, finished work just the chat. */

import { sessionDeepLink } from '../app/deepLinkHandler';
import type * as DeepLinksModule from '../app/deepLinks';
import { aimAskDetails } from '../notifications/pendingAskDetails';
import { attachSessionKey } from '../terminal/sessions';
import type { InboxItem, InboxProject } from './list';

export function openInboxItem({ machineId }: Pick<InboxProject, 'machineId'>, { sessionId, id, finished }: InboxItem): void {
  // The app's link module (with its navigation container) loads on the first item opened here: the Sessions screen
  // loads without it.
  const { openDeepLink } = require('../app/deepLinks') as typeof DeepLinksModule;
  if (!finished) aimAskDetails(attachSessionKey(machineId, sessionId), id);
  openDeepLink(sessionDeepLink({ machineId, sessionId, ...(finished ? {} : { view: 'question' as const }) }));
}

/** The chat on its own, not aimed at one of its questions: a prepared message waits in its box. */
export function openInboxChat({ machineId }: Pick<InboxProject, 'machineId'>, { sessionId }: InboxItem): void {
  const { openDeepLink } = require('../app/deepLinks') as typeof DeepLinksModule;
  openDeepLink(sessionDeepLink({ machineId, sessionId }));
}
