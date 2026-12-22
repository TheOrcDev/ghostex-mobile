/**
 * React Native's own `Text` and `TextInput`, which draw exactly what they are given, also in Broadcast mode. Only the
 * chat box may use them, since its field draws the draft it edits, which the masked `Text` would change (masking the
 * draft is the follow-up chat box PR, `feat/broadcast-mode-composer`),
 * and `ComputerNameText` (src/broadcast/ComputerName.tsx), for a computer's own name drawn as its label.
 * metro.config.js lets this file, and only it besides the shim, import React Native itself.
 */

export { Text as RawText, TextInput as RawTextInput } from 'react-native';
