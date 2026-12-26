/**
 * Readers for the document's untyped subtrees, the same lenient reads desktop does with
 * `text(value, key)` and `value["key"] == true`: a missing or mistyped field reads as empty.
 */

import type { Json } from '../../rust/document';

export type JsonRecord = { [key: string]: unknown };

/** The value as an object, or null. */
export function obj(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonRecord) : null;
}

/** The value as an array, or `[]`. */
export function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** `text(value, key)`: the string at `key`, or `''`. */
export function str(value: unknown, key: string): string {
  const field = obj(value)?.[key];
  return typeof field === 'string' ? field : '';
}

/** Where Broadcast mode puts a masked field's real value (gx-chat-core `real_twin_key`). */
function realKey(key: string): string {
  return key === 'command' ? 'copyCommand' : `real${key.charAt(0).toUpperCase()}${key.slice(1)}`;
}

/** The string at `key` without Broadcast mode's mask, to tell two apart or to send. Never drawn or spoken. */
export function realStr(value: unknown, key: string): string {
  return str(value, realKey(key)) || str(value, key);
}

/**
 * The whole of `value` without Broadcast mode's masks, to tell two apart. It reads the same whether Broadcast mode is
 * on or off, so text runs (`full`, `fullText`), masked without a real value, are left out: their text stands beside them.
 */
export function realOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(realOf);
  const fields = obj(value);
  if (fields === null) return value;
  if (Array.isArray(fields.full) && typeof fields.fullText === 'string') return null;
  const keys = Object.keys(fields).filter((key) => key !== 'copyCommand' && !/^real[A-Z]/u.test(key));
  return Object.fromEntries(keys.map((key) => [key, realOf(fields[realKey(key)] ?? fields[key])]));
}

/** The number at `key`, or null. */
export function num(value: unknown, key: string): number | null {
  const field = obj(value)?.[key];
  return typeof field === 'number' && Number.isFinite(field) ? field : null;
}

/** `value[key] == true`. */
export function isTrue(value: unknown, key: string): boolean {
  return obj(value)?.[key] === true;
}

/** Narrows an unknown to the document's JSON type for an action payload. */
export function asJson(value: unknown): Json {
  return (value === undefined ? null : value) as Json;
}
