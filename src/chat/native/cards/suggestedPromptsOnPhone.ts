/**
 * Whether the phone shows Claude's suggested next message (`SuggestedPromptPill.tsx`). Off for everyone, whatever the
 * computer's Suggested prompts setting says: that setting still decides what chats on the computer and in the browser show.
 *
 * CDXC:SessionChat 2026-12-26 DECISION:
 * User: "Let's please disable the suggested prompts on the mobile app. They are often very useless, and the actual
 * feature does not look good, so please, let's disable them. Don't take out the code, just disable it somehow for now."
 * Turns off the pill of 2026-12-03 (Q5975, Q5976); set it to true to bring the pill and its Settings words back.
 */
export const SUGGESTED_PROMPTS_ON_PHONE: boolean = false;
