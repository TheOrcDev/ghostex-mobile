/**
 * The (i) beside Switch to Terminal-based, Switch to Native and the Switch to Native chip: who each mode is for.
 * The same words as gx-chat-core `SWITCH_MODES_INFO` (CDXC:AgentProviders 2026-12-09 in
 * packages/gx-chat-core/src/extras/native_switch.rs): Native talks to the agent directly and is more stable;
 * Terminal-based runs the agent's own CLI with all its options. Never call Native faster.
 */
export const SWITCH_MODES_INFO =
  "Native: Best for most people. Ghostex talks to the agent directly, so it's more stable.\nTerminal-based: Best if you prefer the terminal. Runs the agent's own CLI, with all its options.\nSame conversation either way.";
export const SWITCH_TO_TERMINAL_BASED_INFO = SWITCH_MODES_INFO;
export const SWITCH_TO_NATIVE_INFO = SWITCH_MODES_INFO;
