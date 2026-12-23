/**
 * An opened web or file search's results as rows (desktop `native_chat/search_results.rs`), in the
 * shape of an opened "Edited N files" fold's file rows (`FileFoldEntryRow` in `FileChanges.tsx`).
 * What is listed comes from gx-chat-core `transcript/search_results.rs` (its CDXC:SessionChat
 * 2026-11-28 DECISION). A web result opens onto its snippet and link with a tap; a file opens at its
 * first match with a tap, and holding it opens the file's menu.
 */

import { memo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useWasmMaskedText } from '../../../broadcast/wasmMask';
import { useTranscriptEnv } from './context';
import { Glyph } from './icons';
import { arr, num, str, type JsonRecord } from './json';
import { PROSE_SIZE } from './theme';
import { ShowAllLines } from './ToolCard';
import { ToolBodyHeader } from './ToolBody';
import { steadyHold } from './steadyHold';
import { openTranscriptMenu } from './transcriptMenuStore';

/** The tool row's horizontal padding, icon tile size, and described label opacity (`ToolRows.tsx`). */
const ROW_PAD_X = 8;
const TILE = 22;
const DESCRIBED_LABEL_OPACITY = 0.8;

/** A `#rrggbb` theme colour at an alpha (`ToolRows.tsx`). */
function dimmed(hex: string, alpha: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  return `${hex}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}`;
}

/** The "Results" label with the call's copy button, then the rows and "Show all" while some are hidden. */
export function SearchResults({
  results,
  copyText,
  copyPending,
}: {
  results: JsonRecord;
  copyText: string;
  copyPending: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const items = arr(results.items) as JsonRecord[];
  const shown = num(results, 'shown') ?? items.length;
  const capped = !showAll && items.length > shown;
  const web = results.kind === 'web';
  return (
    <View style={styles.group}>
      <ToolBodyHeader label="Results" copyText={copyText} copyPending={copyPending} />
      <View style={styles.rows}>
        {(capped ? items.slice(0, shown) : items).map((item, index) =>
          web ? <WebResultRow key={index} item={item} /> : <FileResultRow key={index} item={item} />,
        )}
      </View>
      {capped ? (
        <ShowAllLines count={items.length} label={str(results, 'showAllLabel')} onPress={() => setShowAll(true)} />
      ) : null}
    </View>
  );
}

/** One web result: the globe tile, the title and the site; a tap opens it onto its snippet and link. */
const WebResultRow = memo(function WebResultRow({ item }: { item: JsonRecord }) {
  const { theme, dispatch } = useTranscriptEnv();
  const [open, setOpen] = useState(false);
  const title = str(item, 'title');
  const site = str(item, 'site');
  const url = str(item, 'url');
  const shownUrl = useWasmMaskedText(url);
  const snippet = str(item, 'snippet');
  return (
    <View style={styles.entry}>
      <Pressable
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${site}`}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.pressed }]}
      >
        <View style={[styles.tile, { backgroundColor: theme.ink(0.05) }]}>
          <Glyph name="world" size={13} color={theme.muted} />
        </View>
        <Text numberOfLines={1} style={[styles.title, { color: dimmed(theme.prose, DESCRIBED_LABEL_OPACITY) }]}>
          {title}
        </Text>
        <Text numberOfLines={1} style={[styles.site, { color: theme.muted }]}>
          {site}
        </Text>
      </Pressable>
      {open ? (
        <View style={styles.more}>
          {snippet.length > 0 ? (
            <Text selectable style={[styles.snippet, { color: theme.muted }]}>
              {snippet}
            </Text>
          ) : null}
          <Text
            numberOfLines={1}
            accessibilityRole="link"
            accessibilityLabel={`Open ${shownUrl}`}
            onPress={() => dispatch({ type: 'openMarkdownLink', href: url, external: false })}
            style={[styles.snippet, { color: theme.link.url }]}
          >
            {shownUrl}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

/** One file a search found: the file tile, its name and folder, how many lines matched. */
const FileResultRow = memo(function FileResultRow({ item }: { item: JsonRecord }) {
  const { theme, dispatch } = useTranscriptEnv();
  const filename = str(item, 'filename');
  const parent = str(item, 'parent');
  const meta = str(item, 'meta');
  const path = str(item, 'path');
  const href = str(item, 'href');
  return (
    <Pressable
      onPress={() => dispatch({ type: 'openMarkdownLink', href, external: false })}
      {...(path.length > 0 ? steadyHold(() => openTranscriptMenu({ href: path })) : {})}
      accessibilityRole="button"
      accessibilityLabel={`Open ${parent}${filename}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.pressed }]}
    >
      <View style={[styles.tile, { backgroundColor: theme.ink(0.05) }]}>
        <Glyph name="file" size={13} color={theme.muted} />
      </View>
      <Text numberOfLines={1} style={[styles.fileName, { color: dimmed(theme.prose, DESCRIBED_LABEL_OPACITY) }]}>
        {filename}
      </Text>
      {parent.length > 0 ? (
        <Text numberOfLines={1} ellipsizeMode="head" style={[styles.parent, { color: theme.muted }]}>
          {parent}
        </Text>
      ) : null}
      <View style={styles.spacer} />
      {meta.length > 0 ? <Text style={[styles.meta, { color: theme.muted }]}>{meta}</Text> : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  group: { gap: 4, minWidth: 0 },
  rows: { gap: 2, minWidth: 0 },
  entry: { minWidth: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: ROW_PAD_X,
    paddingVertical: 5,
    borderRadius: 8,
    minWidth: 0,
  },
  tile: { width: TILE, height: TILE, borderRadius: 6, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  title: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE, lineHeight: 20, fontWeight: '400' },
  site: { fontSize: 12.5, flexShrink: 0, maxWidth: '40%' },
  fileName: { fontSize: PROSE_SIZE, lineHeight: 20, fontWeight: '400', flexShrink: 0, maxWidth: '50%' },
  parent: { fontSize: 12.5, flexShrink: 1, minWidth: 0 },
  spacer: { flex: 1 },
  meta: { fontSize: 12, flexShrink: 0 },
  more: { gap: 2, paddingLeft: ROW_PAD_X + TILE + 8, paddingRight: ROW_PAD_X, paddingBottom: 5, minWidth: 0 },
  snippet: { fontSize: 12.5, lineHeight: 18 },
});
