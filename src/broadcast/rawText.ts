/**
 * React Native's own `Text` and `TextInput`, which draw exactly what they are given, also in Broadcast mode. Only
 * three places may use them: the chat box (its field draws the draft it edits and masks it itself), an editable
 * field's own text, and the transcript, which the chat core has already masked (src/broadcast/reactNative.tsx).
 * metro.config.js lets this file, and only it besides the shim, import React Native itself.
 */

export { Text as RawText, TextInput as RawTextInput } from 'react-native';
