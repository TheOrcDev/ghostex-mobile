/**
 * A chat extension's refused or failed action in the app's language: "Prompt Enhancer didn't finish. It needs the
 * “Change your draft” permission …". The chat core builds the first sentence and the computer the rest
 * (server/src/extensions/script/refusals.rs, whose exact sentences the language files translate). Anything else stays
 * as it came. Desktop: `translated_notice` in native_chat/chat_extensions.rs.
 */
import { t } from '../../i18n';

const FAILED = " didn't finish. ";

/** `title` is set for such an action, so the notice shows its reason on lines of its own. */
export function extensionNotice(message: string): { title?: string; message: string } {
  const at = message.indexOf(FAILED);
  if (at < 1) return { message };
  const title = t("{extension} didn't finish").replace('{extension}', () => message.slice(0, at));
  return { title, message: t(message.slice(at + FAILED.length)) };
}
