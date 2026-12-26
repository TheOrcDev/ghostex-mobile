/**
 * The larger table preview over the chat. Port of desktop `table_preview/`: a full-screen "Table"
 * sheet whose columns share the screen's width and wrap (`fitTableColumns`, the transcript's rule),
 * scrolling sideways only when even their floors are wider than the screen, and Copy as Markdown / CSV. The table source is the Markdown the
 * transcript's table carried; `tableCsv` is desktop's `table_csv` (React's `sessionChatTableToCsv`). Half folded
 * like a laptop the sheet starts below the fold and the table scrolls inside (`useFoldSheetTop`).
 */

import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';

import Modal from '../../../components/common/AppModal';
import { useFoldSheetTop } from '../../../components/common/foldAvoidance';
import { useModalSafeArea } from '../../../components/common/modalSafeArea';
import { Glyph } from './icons';
import { useChatOverlayStore, type TablePreviewSource } from './overlayStore';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { fitTableColumns } from '../transcript/markdown/tableLayout';
import { useHoldAutoReload } from '../../../updates/reloadRestore';

/** The 14pt cell text's average glyph width, for estimating column widths. */
const GLYPH_WIDTH = 7.6;
/** A cell's horizontal padding and rule. */
const CELL_INSET = 22;
/** The width the sheet keeps for itself: the backdrop's, the card border's and the body's horizontal padding. */
const SHEET_MARGIN_X = 12 * 2 + 1 * 2 + 20 * 2;

export function TablePreview() {
  const preview = useChatOverlayStore((state) => state.tablePreview);
  return <TablePreviewModal preview={preview} onClose={() => useChatOverlayStore.setState({ tablePreview: null })} />;
}

/** The same preview for a table no chat draws over: the owner holds it, inside its own window (`MarkdownBox`). */
export function TablePreviewModal({
  preview,
  onClose,
}: {
  preview: TablePreviewSource | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  useHoldAutoReload(preview !== null, 'table-preview');
  const safe = useModalSafeArea();
  const { width: screenWidth } = useWindowDimensions();
  const foldTop = useFoldSheetTop();
  const [copied, setCopied] = useState<string | null>(null);
  if (preview === null) return null;
  const close = () => {
    setCopied(null);
    onClose();
  };
  const rows = tableRows(preview.source);
  const [head, ...rest] = rows;
  const columns = Math.max(0, ...rows.map((row) => row.length));
  // A column's widths are estimated from the 14pt glyph width: its longest cell, and its longest
  // word. The sheet's own margins (backdrop, card border, body padding) are what the table cannot use.
  const extents = Array.from({ length: columns }, (_, column) => {
    const texts = rows.map((row) => tableCellText(row[column] ?? ''));
    const longest = (values: number[]) => Math.max(0, ...values) * GLYPH_WIDTH;
    return {
      max: Math.max(72 - CELL_INSET, longest(texts.map((text) => text.length))),
      min: longest(texts.flatMap((text) => text.split(/\s+/).map((word) => word.length))),
    };
  });
  const widths = fitTableColumns(extents, CELL_INSET, screenWidth - safe.frame.paddingLeft - safe.frame.paddingRight - SHEET_MARGIN_X, 14);
  const copySource = preview.realSource ?? preview.source;
  const copy = (label: string, text: string) => {
    void Clipboard.setStringAsync(text).then(() => setCopied(label));
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: foldTop ?? safe.frame.paddingTop + 12, paddingBottom: safe.bottom + 12 }]}>
        <View style={[styles.card, safe.sideMargins]}>
          <View style={styles.header}>
            <Text style={styles.title}>Table</Text>
            <View style={styles.headerActions}>
              <CopyAction label={copied === 'MD' ? 'Copied' : 'MD'} onPress={() => copy('MD', copySource)} />
              <CopyAction
                label={copied === 'CSV' ? 'Copied' : 'CSV'}
                onPress={() => copy('CSV', tableCsv(copySource))}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close table preview"
                hitSlop={8}
                onPress={close}
                style={styles.close}
              >
                <Glyph name="x" size={16} color={P.muted} />
              </Pressable>
            </View>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            <ScrollView horizontal nestedScrollEnabled>
              <View style={styles.table}>
                {head !== undefined ? <TableRow cells={head} widths={widths} header /> : null}
                {rest.map((row, index) => (
                  <TableRow key={index} cells={row} widths={widths} />
                ))}
              </View>
            </ScrollView>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function TableRow({ cells, widths, header }: { cells: string[]; widths: number[]; header?: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.row, header && styles.headerRow]}>
      {widths.map((width, index) => (
        <View key={index} style={[styles.cell, index === 0 && styles.firstCell, { width }]}>
          <Text style={[styles.cellText, header && styles.headerText]} selectable>
            {tableCellText(cells[index] ?? '')}
          </Text>
        </View>
      ))}
    </View>
  );
}

function CopyAction({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Copy table as ${label}`}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.copy, pressed && { backgroundColor: P.border }]}
    >
      <Text style={styles.copyLabel}>{label}</Text>
    </Pressable>
  );
}

/** The table's rows as their cells read (header first), for the table's Copy as picture (`Markdown.tsx`). */
export function tableTextRows(source: string): string[][] {
  return tableRows(source).map((cells) => cells.map(tableCellText));
}

/** Which columns the delimiter row aligns to the right (`--:`). */
export function tableRightAligned(source: string): boolean[] {
  const line = source.split('\n').find((row) => row.includes('|') && isTableDelimiterRow(row));
  return line === undefined ? [] : tableRowCells(line).map((cell) => cell.endsWith(':') && !cell.startsWith(':'));
}

/** How many monospace columns `text` takes: two for a wide character (CJK, full-width forms, most emoji). */
function monospaceWidth(text: string): number {
  let width = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0x303e) ||
      (code >= 0x3041 && code <= 0x33ff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0xa000 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x1f300 && code <= 0x1faff) ||
      (code >= 0x20000 && code <= 0x3fffd);
    width += wide ? 2 : 1;
  }
  return width;
}

/**
 * The table as lined-up plain text in a code block, which chat apps (Slack, Discord, Teams) show in
 * a monospace box, so its columns stay straight when pasted there: the header, a dashed rule, then
 * one line per row, two spaces between columns, a right-aligned column padded on the left. The same
 * text as the desktop's `table_chat_text` (apps/desktop/src/app/helpers/markdown_table_csv.rs).
 *
 * CDXC:SessionChat 2026-12-03 DECISION:
 * The user picked "Lined-up columns in a code block" for For chat apps (Q5872, "code block") and the table copy menu on the phone too (Q5876, "both").
 */
export function tableChatText(source: string): string {
  const rows = tableTextRows(source);
  const columns = Math.max(0, ...rows.map((row) => row.length));
  const widths = Array.from({ length: columns }, (_, column) =>
    Math.max(0, ...rows.map((row) => monospaceWidth(row[column] ?? ''))),
  );
  const right = tableRightAligned(source);
  const line = (cells: string[]) =>
    widths
      .map((width, column) => {
        const cell = cells[column] ?? '';
        const pad = ' '.repeat(Math.max(0, width - monospaceWidth(cell)));
        return right[column] === true ? pad + cell : cell + pad;
      })
      .join('  ')
      .trimEnd();
  const [head, ...body] = rows;
  const lines =
    head === undefined
      ? []
      : [line(head), widths.map((width) => '-'.repeat(Math.max(1, width))).join('  '), ...body.map(line)];
  return '```\n' + lines.join('\n') + '\n```';
}

/** The table's content rows (the delimiter row dropped), each split into cells. */
function tableRows(source: string): string[][] {
  return source
    .split('\n')
    .filter((line) => line.includes('|') && !isTableDelimiterRow(line))
    .map(tableRowCells);
}

function tableRowCells(line: string): string[] {
  const body = line.trim().replace(/^\|+|\|+$/g, '');
  const cells = [''];
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (character === '\\' && body[index + 1] === '|') {
      cells[cells.length - 1] += '|';
      index += 1;
    } else if (character === '|') {
      cells.push('');
    } else {
      cells[cells.length - 1] += character;
    }
  }
  return cells.map((cell) => cell.trim());
}

/** A cell as it reads: bold marks, code ticks and link targets dropped. */
function tableCellText(cell: string): string {
  return cell
    .replaceAll('**', '')
    .replaceAll('`', '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
}

function isTableDelimiterRow(line: string): boolean {
  const body = line.trim();
  return body.length > 0 && /^[|\-: ]+$/.test(body) && body.includes('-');
}

export function tableCsv(source: string): string {
  return tableRows(source)
    .map((cells) =>
      cells
        .map((cell) => {
          const value = tableCellText(cell);
          return /["\n,]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
        })
        .join(','),
    )
    .join('\n');
}

const useStyles = themedStyles((P) => ({
  backdrop: {
    flex: 1,
    paddingHorizontal: 12,
    backgroundColor: P.modalBackdrop,
  },
  card: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.border,
    backgroundColor: P.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
  },
  title: {
    color: P.foreground,
    fontSize: 18,
    fontWeight: '600',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  copy: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  copyLabel: {
    color: P.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  close: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  table: {
    borderWidth: 1,
    borderColor: P.border,
    borderRadius: 8,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: P.border,
  },
  headerRow: {
    borderTopWidth: 0,
    backgroundColor: P.input,
  },
  cell: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderLeftWidth: 1,
    borderLeftColor: P.border,
  },
  firstCell: {
    borderLeftWidth: 0,
  },
  cellText: {
    color: P.prose,
    fontSize: 14,
    lineHeight: 21,
  },
  headerText: {
    color: P.foreground,
    fontWeight: '600',
  },
}));
