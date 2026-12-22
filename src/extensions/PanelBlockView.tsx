/**
 * One block of a sidebar extension's panel on the phone (contract/extensionPanels.ts): rows, an editable checklist, a
 * map, a progress bar, text, buttons and an empty state, drawn with the sessions list's own row geometry and ink
 * (rows.tsx). A map is always the indented tree here: the phone is narrower than the desktop's two-column map.
 *
 * Taps run the item's action; everything else an item offers (its own menu, a checklist item's Rename and Delete, a
 * project's or a session's usual menu) opens on a long press, never as an always-visible button.
 *
 * CDXC:Extensions 2026-11-14 SEE-ALSO: apps/desktop/src/app/native_sidebar/extension_panel/ (the desktop's blocks).
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, TextInput, View, type ViewInstance } from 'react-native';

import { Masked } from '../broadcast/Masked';
import { fixedMask, screenSpans, useScreenKnownValues, type ScreenKnownValue } from '../broadcast/screenSpans';
import { useWasmMaskedText } from '../broadcast/wasmMask';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import type { MenuAnchor } from '../components/sessions/ContextMenu';
import { measureInWindow } from '../components/common/measureInWindow';
import { CircleCheckGlyph, PlusGlyph } from '../components/sessions/icons';
import {
  TOUCH_ROW_HEIGHT,
  ds,
  inkStyleSheets,
  inkWash,
  useSidebarInk,
  type SidebarInk,
} from '../components/sessions/rows';
import { SidebarPalette } from '../theme/palette';
import {
  TEXT_PREVIEW_LINES,
  parseText,
  isPanelReview,
  panelReviewKey,
  splitPanelReviews,
  type PanelReview,
  type ChecklistItem,
  type PanelAction,
  type PanelBlock,
  type PanelDot,
  type PanelRow,
  type TextLine,
} from '../contract/extensionPanels';
import { PanelIcon } from './panelIcons';

/** Which extension, on which computer, a block belongs to. */
export type PanelPlace = {
  machineId: string;
  extensionId: string;
  granted: readonly string[];
  revision: number;
};

/** What the phone knows about a project or session an item names, from the computer's sessions list. */
export type PanelRefFacts = { title: string; dot: string | null };

export type PanelHandlers = {
  reviews: ReadonlyMap<string, 'Sending…' | 'Sent'>;
  run: (place: PanelPlace, blockId: string, itemId: string | undefined, action: PanelAction) => void;
  /** Long press on a row or map item: its own menu, then the project's or session's menu. */
  rowMenu: (place: PanelPlace, blockId: string, row: PanelRow, anchor: MenuAnchor) => void;
  /** Long press on a checklist item: its own menu, then Rename and Delete while editable. */
  itemMenu: (place: PanelPlace, blockId: string, item: ChecklistItem, editable: boolean, anchor: MenuAnchor) => void;
  check: (place: PanelPlace, blockId: string, item: ChecklistItem, done: boolean) => void;
  add: (place: PanelPlace, blockId: string) => void;
  /** A new text for an editable text block. */
  editText: (place: PanelPlace, blockId: string, text: string) => void;
  /** A tick the computer has not confirmed yet wins over the item's `done`. */
  done: (place: PanelPlace, blockId: string, item: ChecklistItem) => boolean;
  project: (place: PanelPlace, reference: string) => PanelRefFacts | null;
  session: (place: PanelPlace, reference: string) => PanelRefFacts | null;
};

const DOT_COLORS: Record<PanelDot, string> = {
  green: '#4ADE80',
  yellow: SidebarPalette.ROW_WORKING,
  red: SidebarPalette.ROW_FAILED,
  blue: SidebarPalette.ROW_ATTENTION,
  gray: '#64748B',
};

export default function PanelBlockView({
  block,
  place,
  handlers,
  heading = true,
}: {
  block: PanelBlock;
  place: PanelPlace;
  handlers: PanelHandlers;
  /** A section in the Projects list draws its heading like the list's own section headings. */
  heading?: boolean;
}): ReactElement {
  const ink = useSidebarInk();
  const styles = blockInkStyles(ink);
  const { body } = block;
  const trailing =
    body.type === 'checklist' && body.items.length > 0
      ? `${body.items.filter((item) => handlers.done(place, block.id, item)).length}/${body.items.length}`
      : null;
  // An empty block's title is its message.
  const title = heading && body.type !== 'empty' ? block.title : undefined;
  return (
    <View style={styles.block}>
      {title !== undefined ? (
        <View style={styles.heading} accessibilityRole="header">
          <Text style={styles.headingText} numberOfLines={1}>
            <Masked text={title} />
          </Text>
          {trailing !== null ? <Text style={styles.headingText}>{trailing}</Text> : null}
        </View>
      ) : null}
      {body.type === 'rows'
        ? body.items.map((row, index) => (
            <PanelRowView
              key={row.id ?? `row-${index}`}
              row={row}
              blockId={block.id}
              place={place}
              handlers={handlers}
            />
          ))
        : null}
      {body.type === 'checklist' ? (
        <>
          {body.items.map((item) => (
            <ChecklistRow
              key={item.id}
              item={item}
              editable={body.editable}
              blockId={block.id}
              place={place}
              handlers={handlers}
            />
          ))}
          {body.editable ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add item"
              onPress={() => handlers.add(place, block.id)}
              style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
            >
              <View style={styles.slot}>
                <PlusGlyph size={ds(14)} color={ink.muted} />
              </View>
              <Text style={[styles.title, styles.mutedText]}>Add item</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
      {body.type === 'map' ? (
        <View>
          {body.root !== undefined ? (
            <View style={styles.row}>
              <View style={styles.slot}>
                <PanelIcon source={place} name={body.root.icon} size={ds(15)} color={ink.muted} />
              </View>
              <Text style={[styles.title, styles.strong]} numberOfLines={1}>
                <Masked text={body.root.title} />
              </Text>
              {body.root.subtitle !== undefined ? (
                <Text style={styles.trailing} numberOfLines={1}>
                  <Masked text={body.root.subtitle} />
                </Text>
              ) : null}
            </View>
          ) : null}
          {body.groups.map((group, groupIndex) => (
            <View key={`${group.title}-${groupIndex}`} style={body.root !== undefined ? styles.indent : null}>
              <View style={styles.row}>
                <View style={styles.slot}>
                  <PanelIcon source={place} name={group.icon ?? 'folder'} size={ds(14)} color={ink.muted} />
                </View>
                <Text style={[styles.title, styles.mutedText]} numberOfLines={1}>
                  <Masked text={group.title} />
                </Text>
                {group.subtitle !== undefined ? (
                  <Text style={styles.trailing} numberOfLines={1}>
                    <Masked text={group.subtitle} />
                  </Text>
                ) : null}
              </View>
              <View style={styles.indent}>
                {group.items.map((row, index) => (
                  <PanelRowView
                    key={row.id ?? `item-${index}`}
                    row={row}
                    blockId={block.id}
                    place={place}
                    handlers={handlers}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>
      ) : null}
      {body.type === 'progress' ? <Progress value={body.value} max={body.max} label={body.label} ink={ink} /> : null}
      {body.type === 'text' ? (
        <PanelText
          source={body.text}
          ink={ink}
          onEdit={body.editable ? (text) => handlers.editText(place, block.id, text) : undefined}
        />
      ) : null}
      {body.type === 'buttons' ? (
        <View style={styles.buttons}>
          {body.items.map((button, index) =>
            isPanelReview(button.action) ? (
              <Review
                key={button.id ?? index}
                action={button.action}
                blockId={block.id}
                itemId={button.id}
                place={place}
                handlers={handlers}
              />
            ) : (
              <Pressable
                key={button.id ?? `button-${index}`}
                accessibilityRole="button"
                onPress={() => handlers.run(place, block.id, button.id, button.action)}
                style={({ pressed }) => [
                  styles.button,
                  button.style === 'primary' ? styles.buttonPrimary : null,
                  pressed ? styles.rowPressed : null,
                ]}
              >
                <PanelIcon source={place} name={button.icon} size={ds(13)} color={ink.text} />
                <Text style={styles.buttonText} numberOfLines={1}>
                  <Masked text={button.title} />
                </Text>
              </Pressable>
            ),
          )}
        </View>
      ) : null}
      {/* An extension's own page shows on the computer; the phone draws no extension pages. */}
      {body.type === 'web' ? (
        <View style={styles.row} accessibilityRole="text">
          <View style={styles.slot}>
            <PanelIcon name="world" size={ds(14)} color={ink.muted} />
          </View>
          <Text style={[styles.title, styles.mutedText]} numberOfLines={1}>
            Open on computer
          </Text>
        </View>
      ) : null}
      {body.type === 'empty' ? (
        <View style={styles.empty}>
          <PanelIcon source={place} name={body.icon} size={ds(20)} color={ink.muted} />
          {block.title !== undefined ? (
            <Text style={styles.emptyTitle}>
              <Masked text={block.title} />
            </Text>
          ) : null}
          {body.subtitle !== undefined ? (
            <Text style={styles.emptySubtitle}>
              <Masked text={body.subtitle} />
            </Text>
          ) : null}
          {isPanelReview(body.action) ? (
            <Review action={body.action} blockId={block.id} place={place} handlers={handlers} />
          ) : body.action !== undefined ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => handlers.run(place, block.id, undefined, body.action!)}
              style={({ pressed }) => [styles.button, pressed ? styles.rowPressed : null]}
            >
              <Text style={styles.buttonText}>Open</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** A row of a rows block or an item of a map group; a `project` or `session` item shows the computer's own name and dot. */
function PanelRowView(props: Parameters<typeof BasePanelRow>[0]): ReactElement {
  const { base, reviews } = splitPanelReviews(props.row);
  return (
    <>
      <BasePanelRow {...props} row={base} />
      {reviews.map((action, index) => (
        <Review key={index} {...props} action={action} itemId={base.id} />
      ))}
    </>
  );
}

function Review({
  action,
  blockId,
  itemId,
  place,
  handlers,
}: {
  action: PanelReview;
  blockId: string;
  itemId?: string;
  place: PanelPlace;
  handlers: PanelHandlers;
}): ReactElement {
  const styles = blockInkStyles(useSidebarInk());
  const canSend = place.granted.includes('coordinators.message');
  const status = handlers.reviews.get(panelReviewKey(place, blockId, itemId, action));
  return (
    <View style={styles.review}>
      <Text style={styles.subtitle}>Coordinator · {action.project}</Text>
      <Text style={styles.buttonText}>{action.draft}</Text>
      {status ? (
        <Text style={styles.subtitle}>{status}</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => handlers.run(place, blockId, itemId, action)}
          style={({ pressed }) => [styles.button, styles.buttonPrimary, pressed ? styles.rowPressed : null]}
        >
          <Text style={styles.buttonText}>{canSend ? 'Send review' : 'Open draft'}</Text>
        </Pressable>
      )}
    </View>
  );
}

function BasePanelRow({
  row,
  blockId,
  place,
  handlers,
}: {
  row: PanelRow;
  blockId: string;
  place: PanelPlace;
  handlers: PanelHandlers;
}): ReactElement {
  const ink = useSidebarInk();
  const styles = blockInkStyles(ink);
  const ref = useRef<ViewInstance | null>(null);
  let title = row.title ?? '';
  let dot = row.dot !== undefined ? DOT_COLORS[row.dot] : null;
  let open: PanelAction | undefined;
  let missing = false;
  let isRef = false;
  if (row.project !== undefined) {
    isRef = true;
    const facts = handlers.project(place, row.project);
    if (facts === null) missing = true;
    else {
      title = row.title ?? facts.title;
      dot = facts.dot;
      open = { kind: 'openProject', project: row.project };
    }
    if (title.length === 0) title = row.project;
  } else if (row.session !== undefined) {
    isRef = true;
    const facts = handlers.session(place, row.session);
    if (facts === null) missing = true;
    else {
      title = row.title ?? facts.title;
      dot = facts.dot;
      open = { kind: 'focusSession', session: row.session };
    }
    if (title.length === 0) title = 'Session not found';
  }
  // A row's own action wins over opening what it names.
  const action = row.action ?? open;
  const hasMenu = row.menu !== undefined || (isRef && !missing);
  const icon = row.icon ?? (row.project !== undefined ? 'folder' : row.session !== undefined ? 'message' : undefined);
  const content = (
    <>
      <View style={styles.slot}>
        {dot !== null ? (
          <View style={[styles.dot, { backgroundColor: dot }]} />
        ) : (
          <PanelIcon source={place} name={icon} size={ds(14)} color={ink.muted} />
        )}
      </View>
      <View style={styles.texts}>
        <Text style={[styles.title, missing ? styles.mutedText : null]} numberOfLines={1}>
          <Masked text={title} />
        </Text>
        {row.subtitle !== undefined ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            <Masked text={row.subtitle} />
          </Text>
        ) : null}
      </View>
      {row.badge !== undefined ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>
            <Masked text={row.badge} />
          </Text>
        </View>
      ) : null}
      {row.trailing !== undefined ? (
        <Text style={styles.trailing} numberOfLines={1}>
          <Masked text={row.trailing} />
        </Text>
      ) : null}
    </>
  );
  if (action === undefined && !hasMenu) {
    return <View style={[styles.row, row.subtitle !== undefined ? styles.rowTall : null]}>{content}</View>;
  }
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityHint={hasMenu ? 'Touch and hold for more' : undefined}
      onPress={action === undefined ? undefined : () => handlers.run(place, blockId, row.id, action)}
      onLongPress={
        hasMenu ? () => measureInWindow(ref, (anchor) => handlers.rowMenu(place, blockId, row, anchor)) : undefined
      }
      style={({ pressed }) => [
        styles.row,
        row.subtitle !== undefined ? styles.rowTall : null,
        pressed ? styles.rowPressed : null,
      ]}
    >
      {content}
    </Pressable>
  );
}

function ChecklistRow(props: Parameters<typeof BaseChecklistRow>[0]): ReactElement {
  const { base, reviews } = splitPanelReviews(props.item);
  return (
    <>
      <BaseChecklistRow {...props} item={base} />
      {reviews.map((action, index) => (
        <Review key={index} {...props} action={action} itemId={base.id} />
      ))}
    </>
  );
}

function BaseChecklistRow({
  item,
  editable,
  blockId,
  place,
  handlers,
}: {
  item: ChecklistItem;
  editable: boolean;
  blockId: string;
  place: PanelPlace;
  handlers: PanelHandlers;
}): ReactElement {
  const ink = useSidebarInk();
  const styles = blockInkStyles(ink);
  const ref = useRef<ViewInstance | null>(null);
  const done = handlers.done(place, blockId, item);
  const hasMenu = editable || item.menu !== undefined;
  // A tap ticks an editable item; on a read-only list it runs the item's action.
  const onPress = editable
    ? () => handlers.check(place, blockId, item, !done)
    : item.action !== undefined
      ? () => handlers.run(place, blockId, item.id, item.action!)
      : undefined;
  return (
    <Pressable
      ref={ref}
      accessibilityRole={editable ? 'checkbox' : 'button'}
      accessibilityState={{ checked: done }}
      accessibilityHint={hasMenu ? 'Touch and hold for more' : undefined}
      disabled={onPress === undefined && !hasMenu}
      onPress={onPress}
      onLongPress={
        hasMenu
          ? () => measureInWindow(ref, (anchor) => handlers.itemMenu(place, blockId, item, editable, anchor))
          : undefined
      }
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
    >
      <View style={styles.slot}>
        {done ? <CircleCheckGlyph size={ds(15)} color={ink.muted} /> : <View style={styles.circle} />}
      </View>
      <Text style={[styles.title, done ? styles.doneText : null]} numberOfLines={2}>
        <Masked text={item.text} />
      </Text>
    </Pressable>
  );
}

function trimNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

function Progress({
  value,
  max,
  label,
  ink,
}: {
  value: number;
  max: number;
  label?: string;
  ink: SidebarInk;
}): ReactElement {
  const styles = blockInkStyles(ink);
  const fraction = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const amount = max === 100 ? `${Math.round(fraction * 100)}%` : `${trimNumber(value)} of ${trimNumber(max)}`;
  const shownLabel = useWasmMaskedText(label ?? '');
  return (
    <View
      style={styles.progress}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
      accessibilityLabel={label !== undefined ? shownLabel : amount}
    >
      {/* The panel's label, or how far along it is when it gives none (never both: a label usually says the same). */}
      <Text style={[styles.progressLabel, label === undefined ? styles.mutedText : null]} numberOfLines={1}>
        <Masked text={label ?? amount} />
      </Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${fraction * 100}%` }]} />
      </View>
    </View>
  );
}

/**
 * A text block. With `onEdit` (an editable one) a tap opens it in an inline field; Done or leaving the field sends the
 * new text, which shows until the computer's panel catches up.
 *
 * CDXC:Extensions 2026-11-16 DECISION: user (Thread brief, after Q3433): "yes, the phone should let you edit the
 * objective too", the way the desktop does (apps/desktop/src/app/native_sidebar/extension_panel/text.rs): a tap opens
 * an inline field, the edit goes to the computer as `{op: "text"}` and the extension hears `textEdited`.
 */
function PanelText({
  source,
  ink,
  onEdit,
}: {
  source: string;
  ink: SidebarInk;
  onEdit?: (text: string) => void;
}): ReactElement {
  const styles = blockInkStyles(ink);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(source);
  // What was sent, shown until the computer's panel carries it (or anything newer).
  const [sent, setSent] = useState<string | null>(null);
  // Done blurs the field too: the first of the two ends the edit.
  const finished = useRef(true);
  useEffect(() => setSent(null), [source]);
  const shownSource = sent ?? source;
  const lines = parseText(shownSource);
  const truncated = !expanded && lines.length > TEXT_PREVIEW_LINES;
  const shown = truncated ? lines.slice(0, TEXT_PREVIEW_LINES) : lines;
  const finish = (): void => {
    if (finished.current) return;
    finished.current = true;
    setEditing(false);
    const text = draft.trim();
    if (onEdit === undefined || text.length === 0 || text === shownSource.trim()) return;
    setSent(text);
    onEdit(text);
  };
  if (editing) {
    return (
      <View style={styles.text}>
        <TextInput
          style={[styles.paragraph, styles.textField]}
          value={draft}
          onChangeText={setDraft}
          autoFocus
          multiline
          submitBehavior="blurAndSubmit"
          returnKeyType="done"
          onSubmitEditing={finish}
          onBlur={finish}
          placeholderTextColor={ink.muted}
          selectionColor={ink.text}
          accessibilityLabel="Edit text"
        />
      </View>
    );
  }
  const body = (
    <>
      {shown.map((line, index) => (
        <TextLineView key={index} line={line} ink={ink} />
      ))}
      {truncated ? (
        <Pressable accessibilityRole="button" onPress={() => setExpanded(true)} hitSlop={ds(6)}>
          <Text style={[styles.paragraph, styles.mutedText]}>Show more</Text>
        </Pressable>
      ) : null}
    </>
  );
  if (onEdit === undefined) return <View style={styles.text}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Edits the text"
      onPress={() => {
        finished.current = false;
        setDraft(shownSource);
        setEditing(true);
      }}
      style={({ pressed }) => [styles.text, styles.textEditable, pressed ? styles.rowPressed : null]}
    >
      {body}
    </Pressable>
  );
}

/**
 * A line's styled runs masked as one text, then cut back into the runs: a mask is drawn in the run where it starts and
 * the rest of it drawn in no run. CDXC:ScreenshotMode 2026-12-19 WHY: each run was masked alone, so a value split by
 * styling (`**alice**@example.com`) was no value in either run and stayed readable (CodeRabbit review).
 */
function maskedRuns(texts: readonly string[], known: readonly ScreenKnownValue[]): string[] {
  const joined = texts.join('');
  const spans = screenSpans(joined, known);
  if (spans.length === 0) return [...texts];
  const out: string[] = [];
  let start = 0;
  for (const text of texts) {
    const end = start + text.length;
    let piece = '';
    let cursor = start;
    for (const span of spans) {
      if (span.end <= start || span.start >= end) continue;
      piece += joined.slice(cursor, Math.max(span.start, start));
      if (span.start >= start) piece += fixedMask(joined.slice(span.start, span.end), span);
      cursor = Math.min(span.end, end);
    }
    out.push(piece + joined.slice(cursor, end));
    start = end;
  }
  return out;
}

function TextLineView({ line, ink }: { line: TextLine; ink: SidebarInk }): ReactElement {
  const styles = blockInkStyles(ink);
  const broadcastMode = useBroadcastMode();
  const known = useScreenKnownValues();
  if (line.kind === 'gap') return <View style={styles.gap} />;
  const shown = broadcastMode ? maskedRuns(line.spans.map((span) => span.text), known) : null;
  const spans = line.spans.map((span, index) => (
    <Text
      key={index}
      style={[
        span.bold ? styles.strong : null,
        span.italic ? styles.italic : null,
        span.code ? styles.code : null,
        span.link !== undefined ? styles.link : null,
      ]}
      onPress={span.link === undefined ? undefined : () => void Linking.openURL(span.link!).catch(() => {})}
    >
      {shown !== null ? shown[index] : span.text}
    </Text>
  ));
  if (line.kind === 'bullet') {
    return (
      <View style={styles.bulletLine}>
        <Text style={[styles.paragraph, styles.mutedText]}>{line.number !== undefined ? `${line.number}.` : '•'}</Text>
        <Text style={[styles.paragraph, styles.bulletText]}>{spans}</Text>
      </View>
    );
  }
  return <Text style={styles.paragraph}>{spans}</Text>;
}

const blockInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    block: {
      paddingBottom: ds(8),
    },
    /* The list's section heading look (rows.tsx SessionKindLabelRow), in sentence case. */
    heading: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: ds(6),
      height: ds(24),
      paddingLeft: ds(5),
      paddingRight: ds(6),
    },
    headingText: {
      color: ink.sectionLabel,
      fontSize: ds(12),
      fontWeight: '400',
      lineHeight: ds(16),
    },
    /* A session card's box (SessionRow): 44pt, 5px corners. */
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: TOUCH_ROW_HEIGHT,
      paddingLeft: ds(5),
      paddingRight: ds(6),
      gap: ds(8),
      borderRadius: ds(5),
    },
    rowTall: {
      paddingVertical: ds(4),
    },
    rowPressed: {
      backgroundColor: inkWash(ink, 0.06),
    },
    slot: {
      width: ds(16),
      alignItems: 'center',
      justifyContent: 'center',
    },
    dot: {
      width: ds(7),
      height: ds(7),
      borderRadius: ds(3.5),
    },
    circle: {
      width: ds(12),
      height: ds(12),
      borderRadius: ds(6),
      borderWidth: 1.5,
      borderColor: ink.muted,
    },
    texts: {
      flex: 1,
      minWidth: 0,
    },
    title: {
      flex: 1,
      color: ink.text,
      fontSize: ds(15.55),
      fontWeight: '300',
      lineHeight: ds(20),
    },
    strong: {
      fontWeight: '600',
    },
    italic: {
      fontStyle: 'italic',
    },
    mutedText: {
      color: ink.muted,
    },
    doneText: {
      color: ink.muted,
      textDecorationLine: 'line-through',
    },
    subtitle: {
      color: ink.muted,
      fontSize: ds(12.5),
      lineHeight: ds(16),
    },
    trailing: {
      flexShrink: 0,
      maxWidth: '40%',
      color: ink.muted,
      fontSize: ds(12.5),
      lineHeight: ds(16),
    },
    badge: {
      paddingHorizontal: ds(6),
      borderRadius: ds(8),
      backgroundColor: inkWash(ink, 0.1),
    },
    badgeText: {
      color: ink.text,
      fontSize: ds(11.5),
      lineHeight: ds(16),
    },
    /* A map's groups sit a step in from its root, and their items a step in from the group. */
    indent: {
      marginLeft: ds(12),
      paddingLeft: ds(6),
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderLeftColor: ink.threadLine,
    },
    review: {
      width: '100%',
      alignItems: 'flex-start',
      padding: ds(8),
      gap: ds(5),
    },
    buttons: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: ds(6),
      paddingHorizontal: ds(5),
      paddingTop: ds(2),
    },
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: ds(5),
      minHeight: ds(32),
      paddingHorizontal: ds(10),
      borderRadius: ds(6),
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: inkWash(ink, 0.18),
    },
    buttonPrimary: {
      backgroundColor: inkWash(ink, 0.1),
    },
    buttonText: {
      color: ink.text,
      fontSize: ds(13),
      lineHeight: ds(17),
    },
    empty: {
      alignItems: 'center',
      gap: ds(6),
      paddingVertical: ds(14),
      paddingHorizontal: ds(10),
    },
    emptyTitle: {
      color: ink.text,
      fontSize: ds(14),
      fontWeight: '500',
      textAlign: 'center',
    },
    emptySubtitle: {
      color: ink.muted,
      fontSize: ds(12.5),
      lineHeight: ds(17),
      textAlign: 'center',
    },
    progress: {
      gap: ds(5),
      paddingHorizontal: ds(6),
      paddingVertical: ds(4),
    },
    progressLabel: {
      color: ink.text,
      fontSize: ds(12.5),
      lineHeight: ds(16),
    },
    track: {
      height: ds(4),
      borderRadius: ds(2),
      backgroundColor: inkWash(ink, 0.1),
      overflow: 'hidden',
    },
    fill: {
      height: '100%',
      borderRadius: ds(2),
      backgroundColor: inkWash(ink, 0.55),
    },
    text: {
      gap: ds(2),
      paddingHorizontal: ds(6),
    },
    paragraph: {
      color: ink.text,
      fontSize: ds(13.5),
      lineHeight: ds(19),
    },
    /* An editable text: the row's pressed wash on a tap, nothing drawn at rest (the desktop's hover). */
    textEditable: {
      borderRadius: ds(5),
      paddingVertical: ds(2),
    },
    /* The inline field: a hairline outline like the panel's buttons, no fill. */
    textField: {
      paddingHorizontal: ds(6),
      paddingVertical: ds(4),
      borderRadius: ds(6),
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: inkWash(ink, 0.18),
    },
    bulletLine: {
      flexDirection: 'row',
      gap: ds(6),
    },
    bulletText: {
      flex: 1,
    },
    code: {
      fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
      fontSize: ds(12.5),
      backgroundColor: inkWash(ink, 0.08),
    },
    link: {
      textDecorationLine: 'underline',
    },
    gap: {
      height: ds(8),
    },
  }),
);
