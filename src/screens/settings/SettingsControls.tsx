/**
 * Building blocks shared by the Settings home and every Settings page. Colors
 * come from the current appearance (Settings > Interface), never the static palette.
 */

import { createContext, useContext, useEffect, useState, type ReactElement, type ReactNode, type Ref } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '../../chat/native/cards/icons';
import ActionSheet from '../../components/common/ActionSheet';
import { NoticeCard, type NoticeAction } from '../../components/common/NoticeCard';
import Chevron from '../../components/common/Chevron';
import { AppSwitch } from '../../components/common/AppSwitch';
import { SwitchRow, type SwitchRowAccessibility } from '../../components/common/SwitchRow';
import SteppedSlider from '../../components/common/SteppedSlider';
import { FoldListFrame } from '../../components/common/foldGap';
import KeyboardAwareScrollView from '../../components/common/keyboard/KeyboardAwareScrollView';
import type { HorizontalInsets } from '../../components/common/verticalBar/layout';
import { useLaptopFold } from '../../components/common/verticalBar/laptopFold';
import { useHeaderPlacement, useScrollToBarEdges } from '../../components/common/verticalBar/VerticalBarArea';
import { useSettingsStore, type GhostexSettings } from '../../settings/store';
import { GhostexUiScale, colorOver, GhostexRadii, GhostexStrokeWidth, SetupPalette } from '../../theme/palette';
import { normalizeHexColor } from '../../theme/sidebarAppearance';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { useAppearanceHeader } from './useAppearanceHeader';
import { t } from '../../i18n';
import { SettingsSearchAnchor, SettingsSearchAnchorsProvider, useSettingsSearchLanding } from './search/SettingsSearchAnchor';
import { dismissRowCard, loadDismissedRowCards, useDismissedRowCards } from './rowCardDismissals';
import { useRowHelp, type RowHelp } from './rowHelp';
import { SettingsIcon, type SettingsIconName } from './settingsIcons';

export type BooleanSettingKey = {
  [Key in keyof GhostexSettings]-?: GhostexSettings[Key] extends boolean ? Key : never;
}[keyof GhostexSettings];

const stylesByAppearance = new WeakMap<Appearance, ReturnType<typeof createSettingsStyles>>();

function createSettingsStyles(appearance: Appearance) {
  const card = {
    borderRadius: GhostexUiScale.chat,
    backgroundColor: appearance.panel,
    borderWidth: GhostexStrokeWidth,
    borderColor: 'transparent',
  } as const;
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: appearance.page,
    },
    list: {
      padding: 12,
      paddingBottom: 28,
      gap: 8,
    },
    intro: {
      color: appearance.muted,
      fontSize: 12,
      marginBottom: 4,
    },
    sectionHeader: {
      color: appearance.foreground,
      fontSize: 14,
      fontWeight: '500',
      marginTop: 12,
      paddingHorizontal: 4,
    },
    caption: {
      color: appearance.muted,
      fontSize: 11,
      paddingHorizontal: 4,
    },
    card: {
      ...card,
      gap: 10,
      padding: 12,
    },
    row: {
      ...card,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 6,
      gap: 10,
    },
    rowPressed: {
      backgroundColor: appearance.cardActive,
    },
    /** A row with a card inside it (`RowWithCard`): this frame is the row's card, around the row and the card. */
    rowFrame: {
      ...card,
      overflow: 'hidden',
    },
    sectionHeaderLine: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 12,
    },
    sectionHeaderText: {
      marginTop: 0,
      flexShrink: 1,
    },
    /**
     * The rows of a group inside its card: every row draws a line above itself, and the first one's lies under the
     * card's edge, so a row that comes or goes never leaves a stray line.
     */
    groupRows: {
      marginTop: -GhostexStrokeWidth,
    },
    groupedRow: {
      minHeight: 48,
      borderWidth: 0,
      borderTopWidth: GhostexStrokeWidth,
      borderRadius: 0,
      backgroundColor: 'transparent',
    },
    /** The line above a grouped row that has cards of its own (`RowWithCard`). */
    groupedLine: {
      borderTopWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
    },
    /** A label with its i, and the control it names below them. */
    labelledControl: {
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 10,
      paddingBottom: 12,
    },
    labelLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      flex: 1,
    },
    /** The same line over a second one (`detail`). */
    labelLineAbove: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    labelText: {
      color: appearance.foreground,
      fontSize: 14,
      flexShrink: 1,
    },
    /** What a dependent row starts with, as on the desktop. */
    dependent: {
      color: appearance.muted,
      fontSize: 14,
      marginRight: 4,
    },
    /** A row (or a card-style row) drawn inside `rowFrame`: the frame already draws its card. */
    framed: {
      borderWidth: 0,
      borderRadius: 0,
      backgroundColor: 'transparent',
    },
    /** A card-style row (label over a control) inside `rowFrame`: its bottom padding matches a row's. */
    cardFramed: {
      paddingBottom: 6,
    },
    /** A bare control (a segmented control) inside `rowFrame`, with the yellow i beside it when folded. */
    framedControl: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 12,
      paddingBottom: 6,
    },
    framedControlGrow: {
      flex: 1,
    },
    /** The row cards under the row: the row's own vertical padding above them, its side padding around them. */
    rowCardSlot: {
      paddingHorizontal: 12,
      paddingTop: 6,
      paddingBottom: 12,
      gap: 8,
    },
    rowCardInfo: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowDisabled: {
      opacity: 0.5,
    },
    rowLabel: {
      color: appearance.foreground,
      fontSize: 14,
      flex: 1,
    },
    /** A label sized to its text: stacked above a control, or a plain link row's title. */
    cardLabel: {
      color: appearance.foreground,
      fontSize: 14,
    },
    linkText: {
      flex: 1,
      gap: 2,
      paddingVertical: 6,
    },
    linkTitle: {
      color: appearance.foreground,
      fontSize: 15,
      fontWeight: '600',
    },
    titleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    titleBadge: {
      borderWidth: 1,
      borderColor: appearance.border,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 1,
      color: appearance.muted,
      fontSize: 11,
      overflow: 'hidden',
    },
    linkDescription: {
      color: appearance.muted,
      fontSize: 12,
    },
    linkDescriptionAccent: {
      color: appearance.accent,
    },
    value: {
      color: appearance.muted,
      fontSize: 14,
      fontVariant: ['tabular-nums'],
    },
    input: {
      minHeight: 40,
      paddingHorizontal: 10,
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.field,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      color: appearance.foreground,
      fontSize: 14,
    },
    segments: {
      flexDirection: 'row',
      height: 36,
      borderRadius: GhostexRadii.row,
      borderWidth: GhostexStrokeWidth,
      borderColor: 'transparent',
      backgroundColor: appearance.panel,
      overflow: 'hidden',
    },
    segment: {
      flex: 1,
      flexDirection: 'row',
      gap: 6,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segmentDivider: {
      borderLeftWidth: GhostexStrokeWidth,
      borderLeftColor: appearance.border,
    },
    // The picked segment is a neutral wash of the ink, as desktop `segmented` (foreground at 13%), never the theme's
    // selection colour: some themes tint that, and buttons are never accent-coloured.
    segmentOn: {
      backgroundColor: appearance.neutralFillPressed,
    },
    segmentText: {
      color: appearance.muted,
      fontSize: 14,
    },
    segmentTextOn: {
      color: appearance.foreground,
      fontWeight: '600',
    },
    rowText: {
      flex: 1,
      gap: 2,
    },
    hexInput: {
      width: 104,
      fontFamily: 'monospace',
    },
    hexSwatch: {
      width: 24,
      height: 24,
      borderRadius: 5,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
    },
    radioOuter: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 2,
      borderColor: appearance.control,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioOuterSelected: {
      borderColor: appearance.accent,
    },
    radioInner: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: appearance.accent,
    },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    stepperButton: {
      width: 32,
      height: 32,
      borderRadius: GhostexRadii.pill,
      backgroundColor: appearance.field,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperButtonDisabled: {
      opacity: 0.4,
    },
    stepperGlyph: {
      color: appearance.foreground,
      fontSize: 18,
      lineHeight: 20,
    },
    stepperValue: {
      color: appearance.muted,
      fontSize: 14,
      minWidth: 44,
      textAlign: 'center',
    },
  });
}

/** Styles for the current appearance, shared by every control on screen. */
export function useSettingsStyles(): ReturnType<typeof createSettingsStyles> {
  const appearance = useAppearance();
  let styles = stylesByAppearance.get(appearance);
  if (styles === undefined) {
    styles = createSettingsStyles(appearance);
    stylesByAppearance.set(appearance, styles);
  }
  return styles;
}

/**
 * One-column Settings pages keep a readable column of at most 640 pt, centred, wherever the app's header
 * stands in the Duo's chrome (status band or side bar), so a wide single column (the unfolded Duo in
 * portrait) is not stretched across the window; regular iPhones stay as they were, and a window
 * narrower than the column is not affected. Where the window holds the list and a page the page
 * stands beside the Settings list instead (`SettingsColumnsFrame`), in a
 * column narrower than this one. The 640 pt is this fallback, not the Settings layout.
 */
export const READABLE_COLUMN = { width: '100%', maxWidth: 640, alignSelf: 'center' } as const;

/**
 * The side bar's insets a Settings page's scroll view reaches over: both of them, or in two
 * columns only the one beside the page column (`SettingsColumnsFrame` provides it; the list column
 * takes the other).
 */
export const SettingsPageEdgesContext = createContext<HorizontalInsets | null>(null);

/**
 * A Settings page's scroll view (the pages' and the editors'): it spans the window under the side bar
 * and its content keeps its own padding clear of it; unchanged without a side bar.
 * `keyboardAware` for a page with text fields. Half folded like a laptop it ends above the fold (fold gap).
 */
export function SettingsPageScrollView({
  keyboardAware = false,
  scrollRef,
  style,
  contentContainerStyle,
  children,
  ...props
}: ScrollViewProps & { keyboardAware?: boolean; scrollRef?: Ref<ScrollViewInstance> }) {
  const edges = useScrollToBarEdges(contentContainerStyle, useContext(SettingsPageEdgesContext));
  const fold = useLaptopFold();
  const Scroll = keyboardAware ? KeyboardAwareScrollView : ScrollView;
  return (
    <FoldListFrame fold={fold}>
      <Scroll
        {...props}
        ref={scrollRef}
        style={[style, edges.scroll]}
        contentContainerStyle={[contentContainerStyle, edges.content]}
      >
        {children}
      </Scroll>
    </FoldListFrame>
  );
}

/** A scrolling Settings screen whose page and header follow the appearance. */
/**
 * The open Settings page's one-line intro (`SETTINGS_PAGES[page].description`), drawn under its title
 * by `SettingsScreenLayout` unless the page passes its own.
 *
 * CDXC:Settings 2026-11-08 DECISION: User (Q1712 "Page title and line"): every Settings page shows its title with a one-line intro under it, on the desktop and on the phone's pages; the phone's lines are the ones its Settings list already shows (`pages.ts`).
 */
export const SettingsPageIntro = createContext<string | undefined>(undefined);

/** The open Settings page's product-state label (`SETTINGS_PAGES[page].badge`), drawn above its intro. */
export const SettingsPageBadge = createContext<string | undefined>(undefined);

/** A small outlined label beside a title ("Beta"), like the desktop Settings row's badge. */
export function TitleBadge({ label }: { label: string }) {
  const styles = useSettingsStyles();
  return <Text style={styles.titleBadge}>{t(label)}</Text>;
}

export function SettingsScreenLayout({ intro, children }: { intro?: string; children: ReactNode }) {
  useAppearanceHeader();
  const styles = useSettingsStyles();
  const { bottom } = useSafeAreaInsets();
  const pageIntro = useContext(SettingsPageIntro);
  const pageBadge = useContext(SettingsPageBadge);
  const shownIntro = intro ?? pageIntro;
  // The iPhone Duo's chrome (status band, side bar) gives the pages wide windows (unfolded, landscape):
  // they keep a readable column there, as on any wide screen. Narrower windows are unaffected.
  const readable = useHeaderPlacement().kind !== 'top';
  // A page opened from a Settings search result scrolls to the row it names and flashes it (search/).
  const landing = useSettingsSearchLanding();
  return (
    <View style={styles.container}>
      <SettingsPageScrollView
        keyboardAware
        scrollRef={landing.scrollRef}
        contentContainerStyle={[styles.list, { paddingBottom: 28 + bottom }, readable ? READABLE_COLUMN : null]}
        keyboardShouldPersistTaps="handled"
      >
        <SettingsSearchAnchorsProvider anchors={landing.anchors}>
          {pageBadge !== undefined ? (
            <View style={styles.titleLine}>
              <TitleBadge label={pageBadge} />
            </View>
          ) : null}
          {shownIntro !== undefined ? <Text style={styles.intro}>{t(shownIntro)}</Text> : null}
          {children}
        </SettingsSearchAnchorsProvider>
      </SettingsPageScrollView>
    </View>
  );
}

/** A group's title; `help` when the words behind its i are about every row under it. */
export function SectionHeader({ title, help }: { title: string; help?: RowHelp }) {
  const styles = useSettingsStyles();
  const { button, sheet } = useRowHelp(title, help);
  return (
    <SettingsSearchAnchor kind="header" label={title}>
      {button === null ? (
        <Text accessibilityRole="header" style={styles.sectionHeader}>
          {t(title)}
        </Text>
      ) : (
        <View style={styles.sectionHeaderLine}>
          <Text accessibilityRole="header" style={[styles.sectionHeader, styles.sectionHeaderText]}>
            {t(title)}
          </Text>
          {button}
        </View>
      )}
      {sheet}
    </SettingsSearchAnchor>
  );
}

export function Caption({ children }: { children: ReactNode }) {
  const styles = useSettingsStyles();
  return <Text style={styles.caption}>{typeof children === 'string' ? t(children) : children}</Text>;
}

/**
 * The one place a Settings page says something went wrong, is off or is still on its way: the phone's
 * shared notice card (components/common/NoticeCard.tsx), whose first action is the main button.
 *
 * CDXC:Settings 2026-11-19 DECISION: User (phone Updates page): "don't repeat the error here and make
 * errors here and in settings pages appear in nice cards". Errors on Settings pages are this card, not loose red or
 * grey text.
 */
export { NoticeCard, type NoticeAction } from '../../components/common/NoticeCard';

/**
 * A warning or an error about one setting, drawn inside that setting's row by `RowWithCard` (or a row's `card`). A
 * `warning` is a state that lasts (an engine that isn't installed, a computer too old for the setting); with a
 * `dismissKey` its Dismiss folds it into a yellow i beside the row's control, remembered on this phone
 * (rowCardDismissals.ts). An `error` is a save or read that failed: no Dismiss, it goes when the next try works.
 */
export type RowCardSpec = {
  tone: 'warning' | 'error';
  /** Two to six words: what happened. */
  title: string;
  /** At most two plain sentences: what happened, what to do. */
  detail?: string | null;
  action?: NoticeAction | null;
  secondaryAction?: NoticeAction | null;
  /** A warning the user may fold into the yellow i: the key it is remembered under (name the computer and problem). */
  dismissKey?: string;
  /** Draws the card itself (an Update Ghostex card) in the row card's `style`, with `dismiss` as a quiet button. */
  render?: (props: { style: StyleProp<ViewStyle>; dismiss: NoticeAction | null }) => ReactNode;
};

/** One card, several, or none (`null`, `false`) for a row. */
export type RowCards = RowCardSpec | null | undefined | false | readonly (RowCardSpec | null | undefined | false)[];

type RowFrame = {
  /** Drawn inside `RowWithCard`'s frame: the row leaves out its own card fill and border. */
  framed: boolean;
  /** Drawn straight in a `SettingsGroup`: no card of its own, a line above it. */
  grouped: boolean;
  /** The yellow i of a folded warning, which the row draws beside its control. */
  info: ReactNode;
};

const RowFrameContext = createContext<RowFrame>({ framed: false, grouped: false, info: null });

/** For a row drawn by hand: whether it sits in a `RowWithCard` frame, and the i to draw beside its control. */
export function useRowFrame(): RowFrame {
  return useContext(RowFrameContext);
}

/** `styles.row` for a row drawn by hand, without its own card while it sits in a `RowWithCard` frame. */
export function useRowStyle(): StyleProp<ViewStyle> {
  const styles = useSettingsStyles();
  const { framed, grouped } = useRowFrame();
  return grouped ? [styles.row, styles.groupedRow] : framed ? [styles.row, styles.framed] : styles.row;
}

/**
 * Where a row's value goes at a large text size: beside a long name it would leave the name a few letters a line, so it
 * takes a line of its own under it. Undefined while the two fit beside each other.
 */
export function useValueBelow(name: string, value: string | undefined) {
  const { width, fontScale } = useWindowDimensions();
  if (value === undefined || fontScale < 1.2) return undefined;
  // A letter is about half its 14 points wide; 110 is the card's sides, the i and the chevron.
  return (name.length + value.length) * 7.3 * fontScale > width - 110 ? valueBelowStyles : undefined;
}

const valueBelowStyles = StyleSheet.create({
  row: { flexWrap: 'wrap', rowGap: 0 },
  name: { flexBasis: '100%' },
  value: { flexGrow: 1, flexBasis: 0, maxWidth: '100%', marginLeft: 0 },
});

const GROUPED: RowFrame = { framed: false, grouped: true, info: null };

/**
 * One card with a page's related rows, a thin line between them, as the desktop's Settings groups are drawn. Every
 * shared row can stand in it; a row drawn by hand takes `useRowStyle`.
 */
export function SettingsGroup({ children }: { children: ReactNode }) {
  const styles = useSettingsStyles();
  return (
    <View style={styles.rowFrame}>
      <View style={styles.groupRows}>
        <NamedControlContext.Provider value>
          <RowFrameContext.Provider value={GROUPED}>{children}</RowFrameContext.Provider>
        </NamedControlContext.Provider>
      </View>
    </View>
  );
}

/** A row's name with its i right after it, and the arrow of a row that depends on the one above. */
function RowLabel({
  label,
  help,
  dependent,
  lead,
  detail,
  style,
}: {
  label: string;
  help: ReactNode;
  dependent?: boolean;
  lead?: ReactNode;
  detail?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useSettingsStyles();
  const line = (
    <View style={detail === undefined ? [styles.labelLine, style] : styles.labelLineAbove}>
      {lead}
      {dependent === true ? (
        <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.dependent}>
          ↳
        </Text>
      ) : null}
      <Text style={styles.labelText}>{t(label)}</Text>
      {help}
    </View>
  );
  if (detail === undefined) return line;
  return (
    <View style={styles.rowText}>
      {line}
      <Text style={styles.linkDescription} numberOfLines={2}>
        {detail}
      </Text>
    </View>
  );
}

/** What a row says about itself besides its value: the words behind its i, and whether it depends on the row above. */
type RowExtras = {
  help?: RowHelp;
  /** A setting that only matters because of the one above it (AGENTS.md, Q3107): it starts with ↳. */
  dependent?: boolean;
};

const HELP_ACTION = 'help';

/** A row's i as a screen reader's action on the row, beside the row's own actions. */
function helpAccessibility(
  action: { label: string; run: () => void } | undefined,
  own?: SwitchRowAccessibility,
): SwitchRowAccessibility {
  if (action === undefined) return own ?? {};
  return {
    accessibilityActions: [...(own?.accessibilityActions ?? []), { name: HELP_ACTION, label: action.label }],
    onAccessibilityAction: (event) => {
      if (event.nativeEvent.actionName === HELP_ACTION) action.run();
      else own?.onAccessibilityAction?.(event);
    },
  };
}

/** A single settings card for related controls with their own press targets. */
export function SettingsRowGroup({ children }: { children: ReactNode }) {
  const styles = useSettingsStyles();
  return (
    <View style={styles.rowFrame}>
      <RowFrameContext.Provider value={{ framed: true, grouped: false, info: null }}>
        {children}
      </RowFrameContext.Provider>
    </View>
  );
}

const rowCardStyles = new WeakMap<Appearance, ViewStyle>();

/** A row card's look: one step off the row's card fill, with the notice card's hairline border. */
export function useRowCardStyle(): ViewStyle {
  const appearance = useAppearance();
  let style = rowCardStyles.get(appearance);
  if (style === undefined) {
    let fill = appearance.cardActive;
    try {
      fill = colorOver(appearance.neutralFill, appearance.card);
    } catch {
      // A card colour colorOver can't read keeps the selection fill, which is one step off the card too.
    }
    style = { backgroundColor: fill, padding: 12 };
    rowCardStyles.set(appearance, style);
  }
  return style;
}

/**
 * One warning or error card inside a setting's row: the shared notice card with a yellow alert triangle (warning) or
 * a grey alert circle (error), a fill one step off the row's, neutral buttons, and Dismiss on a dismissable warning.
 *
 * CDXC:Settings 2026-12-09 DECISION: User (Q976 "card-then-i"): "pls show the warning below in a card below the setting not as a section with separator line above it!! do this for all similar warnings/errors", and "make sure the spacing from the top is not as ugly". One card for every warning or error about one setting, inside that setting's row; a warning's Dismiss folds it into a yellow i beside the control. Same as the desktop (apps/desktop/src/app/window/settings_modal/fields/row_card.rs).
 */
export function RowCard({ card, onDismiss }: { card: RowCardSpec; onDismiss?: () => void }) {
  const appearance = useAppearance();
  const style = useRowCardStyle();
  const dismiss: NoticeAction | null = onDismiss === undefined ? null : { label: 'Dismiss', onPress: onDismiss };
  if (card.render !== undefined) return <>{card.render({ style, dismiss })}</>;
  const warning = card.tone === 'warning';
  return (
    <NoticeCard
      tone={warning ? 'neutral' : 'error'}
      icon={warning ? 'alert-triangle' : 'alert-circle'}
      iconColor={warning ? SetupPalette.WARN : appearance.mutedGlyph}
      title={card.title}
      detail={card.detail}
      action={card.action ?? null}
      secondaryAction={card.secondaryAction ?? null}
      moreActions={dismiss === null ? undefined : [dismiss]}
      style={style}
    />
  );
}

function rowCardKey(card: RowCardSpec): string {
  return card.dismissKey ?? `${card.tone}:${card.title}`;
}

function rowCardList(cards: RowCards): RowCardSpec[] {
  if (cards === null || cards === undefined || cards === false) return [];
  const list: readonly (RowCardSpec | null | undefined | false)[] = Array.isArray(cards)
    ? cards
    : [cards as RowCardSpec];
  return list.filter((card): card is RowCardSpec => card !== null && card !== undefined && card !== false);
}

/**
 * A setting's row with its warning and error cards inside the same row card: the row, then the cards a row's
 * vertical padding below it. A dismissed warning shows as a yellow i beside the row's control instead (the shared
 * rows draw it; a row drawn by hand reads it with `useRowFrame`); tapping the i shows the card again while the page
 * stays open. Without a card the row draws as always.
 */
export function RowWithCard({ card, children }: { card: RowCards; children: ReactNode }) {
  const styles = useSettingsStyles();
  const cards = rowCardList(card);
  const loaded = useDismissedRowCards((state) => state.loaded);
  const dismissed = useDismissedRowCards((state) => state.keys);
  // Warnings shown again from the i, for this visit of the page.
  const [reopened, setReopened] = useState<readonly string[]>([]);
  const anyDismissable = cards.some((entry) => entry.tone === 'warning' && entry.dismissKey !== undefined);

  useEffect(() => {
    if (anyDismissable) loadDismissedRowCards();
  }, [anyDismissable]);

  const dismissable = (entry: RowCardSpec) => entry.tone === 'warning' && entry.dismissKey !== undefined;
  const folded = cards.filter(
    (entry) => dismissable(entry) && dismissed.includes(rowCardKey(entry)) && !reopened.includes(rowCardKey(entry)),
  );
  // A dismissable warning waits for the saved dismissals, so a folded one never flashes open first.
  const shown = cards.filter((entry) => !folded.includes(entry) && (!dismissable(entry) || loaded));
  const info =
    folded.length > 0 ? (
      <RowCardInfo
        title={folded[0].title}
        onPress={() => setReopened((known) => [...known, ...folded.map(rowCardKey)])}
      />
    ) : null;
  const { grouped } = useRowFrame();
  const framed = grouped || shown.length > 0 || info !== null;
  // The same tree with or without a card, so the row keeps its state when one comes or goes.
  return (
    <RowFrameContext.Provider value={framed ? { framed: true, grouped: false, info } : NOT_FRAMED}>
      <View style={grouped ? styles.groupedLine : framed ? styles.rowFrame : null}>
        {children}
        {shown.length > 0 ? (
          <View style={styles.rowCardSlot}>
            {shown.map((entry) => (
              <RowCard
                key={rowCardKey(entry)}
                card={entry}
                onDismiss={
                  dismissable(entry)
                    ? () => {
                        const key = rowCardKey(entry);
                        setReopened((known) => known.filter((other) => other !== key));
                        dismissRowCard(key);
                      }
                    : undefined
                }
              />
            ))}
          </View>
        ) : null}
      </View>
    </RowFrameContext.Provider>
  );
}

const NOT_FRAMED: RowFrame = { framed: false, grouped: false, info: null };

/** The yellow i a dismissed warning folds into, beside its row's control. */
function RowCardInfo({ title, onPress }: { title: string; onPress: () => void }) {
  const styles = useSettingsStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('Show the warning')}: ${t(title)}`}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.rowCardInfo, pressed ? { opacity: 0.6 } : null]}
    >
      <Glyph name="info-circle" size={18} color={SetupPalette.WARN} />
    </Pressable>
  );
}

/** Wraps a shared row in `RowWithCard` when it was given a `card` prop (even an empty one, to keep its tree). */
function withRowCard(card: RowCards | undefined, row: ReactElement): ReactElement {
  return card === undefined ? row : <RowWithCard card={card}>{row}</RowWithCard>;
}

/** Inside a `SettingsGroup`, also in a row's `RowWithCard` there: a control shows its name. */
const NamedControlContext = createContext(false);

/** Whether the row stands in a `SettingsGroup`: every name in one card has the same weight, with a line under it or not. */
export function useInSettingsGroup(): boolean {
  return useContext(NamedControlContext);
}

type ToggleRowProps = RowExtras & {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  /** A symbol before the label (a Session Tags status entry's). */
  icon?: ReactNode;
  /** Which one the row is, under its label (a session's project). What a setting does goes in `help`. */
  detail?: string;
  /** VoiceOver's actions on the row besides its switch (a Session Tags entry's Move Up and Move Down). */
  accessibilityActions?: SwitchRowAccessibility['accessibilityActions'];
  onAccessibilityAction?: SwitchRowAccessibility['onAccessibilityAction'];
  /** Warnings and errors about this setting, drawn inside its row (`RowWithCard`). */
  card?: RowCards;
};

export function ToggleRow({ card, ...props }: ToggleRowProps) {
  return withRowCard(card, <ToggleRowBody {...props} />);
}

function ToggleRowBody({
  label,
  help,
  dependent,
  value,
  onValueChange,
  icon,
  detail,
  accessibilityActions,
  onAccessibilityAction,
}: Omit<ToggleRowProps, 'card'>) {
  const { button, sheet, action } = useRowHelp(label, help);
  const styles = useSettingsStyles();
  const row = useRowStyle();
  const { info } = useRowFrame();
  return (
    <SettingsSearchAnchor label={label}>
      <SwitchRow
        value={value}
        onValueChange={onValueChange}
        label={label}
        style={row}
        pressedStyle={styles.rowPressed}
        {...helpAccessibility(action, { accessibilityActions, onAccessibilityAction })}
      >
        {icon}
        <RowLabel label={label} help={button} dependent={dependent} detail={detail} />
        {info}
        <AppSwitch value={value} onValueChange={onValueChange} />
      </SwitchRow>
      {sheet}
    </SettingsSearchAnchor>
  );
}

type SegmentedRowProps<Value extends string> = RowExtras & {
  label: string;
  /** Drawn before the name (a notification kind's dot). */
  lead?: ReactNode;
  options: readonly { value: Value; label: string; icon?: SettingsIconName }[];
  value: Value;
  onChange: (value: Value) => void;
};

/**
 * Pick exactly one of a few options, drawn as one bordered row of segments (as the chat's worktree tray). In a
 * `SettingsGroup` its name stands above it, with its i; alone it is only the segments.
 */
export function SegmentedRow<Value extends string>({
  card,
  ...props
}: SegmentedRowProps<Value> & {
  /** Warnings and errors about this setting, drawn inside its row (`RowWithCard`). */
  card?: RowCards;
}) {
  return withRowCard(card, <SegmentedRowBody {...props} />);
}

function SegmentedRowBody<Value extends string>({
  label,
  help,
  dependent,
  lead,
  options,
  value,
  onChange,
}: SegmentedRowProps<Value>) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const { framed, grouped, info } = useRowFrame();
  // `RowWithCard` turns a grouped row into a framed one; only a group's rows have their name on screen.
  const named = useContext(NamedControlContext) || grouped;
  const { button, sheet } = useRowHelp(label, help);
  const segments = (
    <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option, index) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t(option.label)}
            onPress={() => {
              if (!on) onChange(option.value);
            }}
            style={[styles.segment, index > 0 ? styles.segmentDivider : null, on ? styles.segmentOn : null]}
          >
            {option.icon !== undefined ? (
              <SettingsIcon name={option.icon} size={16} color={on ? appearance.foreground : appearance.muted} />
            ) : null}
            <Text
              style={[styles.segmentText, on ? styles.segmentTextOn : null]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {t(option.label)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
  return (
    <SettingsSearchAnchor label={label}>
      {named ? (
        <View style={[styles.labelledControl, grouped && styles.groupedLine]}>
          <View style={styles.titleLine}>
            <RowLabel label={label} help={button} dependent={dependent} lead={lead} />
            {info}
          </View>
          {segments}
          {sheet}
        </View>
      ) : framed ? (
        <View style={styles.framedControl}>
          <View style={styles.framedControlGrow}>{segments}</View>
          {info}
        </View>
      ) : (
        segments
      )}
    </SettingsSearchAnchor>
  );
}

/**
 * An on/off setting whose two states are two named behaviours: its label over a two-choice
 * segmented control, in place of a switch. `choices` is in the order they show, each with the
 * value it saves.
 *
 * CDXC:Settings 2026-11-26 SEE-ALSO: the user's decision (Q5019) is on `bool_segmented_field` in the
 * desktop's apps/desktop/src/app/window/settings_modal/fields/segmented.rs.
 */
type BoolChoiceRowProps = RowExtras & {
  label: string;
  choices: readonly [readonly [string, boolean], readonly [string, boolean]];
  value: boolean;
  onChange: (value: boolean) => void;
  /** Warnings and errors about this setting, drawn inside its row (`RowWithCard`). */
  card?: RowCards;
};

export function BoolChoiceRow({ card, ...props }: BoolChoiceRowProps) {
  return withRowCard(card, <BoolChoiceRowBody {...props} />);
}

function BoolChoiceRowBody({ label, help, dependent, choices, value, onChange }: Omit<BoolChoiceRowProps, 'card'>) {
  const styles = useSettingsStyles();
  const { framed, grouped, info } = useRowFrame();
  const named = useContext(NamedControlContext) || grouped;
  const { button, sheet } = useRowHelp(label, help);
  const options = choices.map(([choice, on]) => ({ value: on ? 'on' : 'off', label: choice }) as const);
  if (named) {
    return (
      <SegmentedRow
        label={label}
        help={help}
        dependent={dependent}
        options={options}
        value={value ? 'on' : 'off'}
        onChange={(next) => onChange(next === 'on')}
      />
    );
  }
  return (
    <SettingsSearchAnchor label={label}>
      <View style={framed ? [styles.card, styles.framed, styles.cardFramed] : styles.card}>
        <View style={choiceHeadStyles.head}>
          <RowLabel label={label} help={button} dependent={dependent} />
          {info}
        </View>
        {/* The frame and the i belong to this row, not to its segments. */}
        <RowFrameContext.Provider value={NOT_FRAMED}>
          <SegmentedRow
            label={label}
            options={options}
            value={value ? 'on' : 'off'}
            onChange={(next) => onChange(next === 'on')}
          />
        </RowFrameContext.Provider>
        {sheet}
      </View>
    </SettingsSearchAnchor>
  );
}

const choiceHeadStyles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

/** A boolean setting drawn as a [`BoolChoiceRow`]. */
export function SettingBoolChoice({
  settingKey,
  ...props
}: RowExtras & {
  settingKey: BooleanSettingKey;
  label: string;
  choices: readonly [readonly [string, boolean], readonly [string, boolean]];
}) {
  const value = useSettingsStore((state) => state.settings[settingKey]);
  const setSetting = useSettingsStore((state) => state.setSetting);
  return <BoolChoiceRow {...props} value={value} onChange={(next) => setSetting(settingKey, next)} />;
}

/** A switch bound to one boolean setting. */
export function SettingToggle({
  settingKey,
  ...props
}: RowExtras & {
  settingKey: BooleanSettingKey;
  label: string;
  /** Warnings and errors about this setting, drawn inside its row (`RowWithCard`). */
  card?: RowCards;
}) {
  const value = useSettingsStore((state) => state.settings[settingKey]);
  const setSetting = useSettingsStore((state) => state.setSetting);
  return <ToggleRow {...props} value={value} onValueChange={(next) => setSetting(settingKey, next)} />;
}

export function ChoiceRow({
  card,
  ...props
}: {
  label: string;
  help?: RowHelp;
  selected: boolean;
  onPress: () => void;
  /** Warnings and errors about this setting, drawn inside its row (`RowWithCard`). */
  card?: RowCards;
}) {
  return withRowCard(card, <ChoiceRowBody {...props} />);
}

function ChoiceRowBody({
  label,
  help,
  selected,
  onPress,
}: {
  label: string;
  help?: RowHelp;
  selected: boolean;
  onPress: () => void;
}) {
  const { button, sheet, action } = useRowHelp(label, help);
  const styles = useSettingsStyles();
  const row = useRowStyle();
  const { info } = useRowFrame();
  return (
    <SettingsSearchAnchor label={label}>
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        {...helpAccessibility(action)}
        style={({ pressed }) => [row, pressed && styles.rowPressed]}
        onPress={onPress}
      >
        <RowLabel label={label} help={button} />
        {info}
        <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
          {selected && <View style={styles.radioInner} />}
        </View>
      </Pressable>
      {sheet}
    </SettingsSearchAnchor>
  );
}

/**
 * A setting that is one of a few choices: the row shows the current one, and a tap opens the shared pick-one sheet
 * (`ActionSheet`) with a radio row per choice.
 *
 * CDXC:Settings 2026-12-01 DECISION: user (Q345, after Settings › Autopilot's choices moved to bottom sheets): "for
 * all dropdowns the same pls". Every list of choices that sat open on a page as radio rows under a header is one
 * row that opens this sheet, and the older sheets that marked the choice with a tick in its label mark it with the
 * sheet's radio. Segmented controls, the screens that are a list to pick from, and picture grids and swatches are
 * no dropdowns and stay as they are.
 */
type PickerRowProps<Value extends string | number> = RowExtras & {
  label: string;
  /** The current choice; `null` (or a value no option has) shows none. */
  value: Value | null;
  options: readonly { value: Value; label: string; detail?: string }[];
  onChange: (value: Value) => void;
  /** The sheet's title where the row's label alone reads poorly there (a row called "Style"). */
  sheetTitle?: string;
  subtitle?: string;
  /** What the row says while nothing is chosen. */
  unset?: string;
  /** Warnings and errors about this setting, drawn inside its row (`RowWithCard`). */
  card?: RowCards;
};

export function PickerRow<Value extends string | number>({ card, ...props }: PickerRowProps<Value>) {
  return withRowCard(card, <PickerRowBody {...props} />);
}

function PickerRowBody<Value extends string | number>({
  label,
  help,
  dependent,
  value,
  options,
  onChange,
  sheetTitle,
  subtitle,
  unset = '',
}: Omit<PickerRowProps<Value>, 'card'>) {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  const { info } = useRowFrame();
  const { button, sheet, action } = useRowHelp(label, help);
  const [open, setOpen] = useState(false);
  const current = t(options.find((option) => option.value === value)?.label ?? unset);
  const below = useValueBelow(t(label), current);
  return (
    <SettingsSearchAnchor label={label}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t(label)}: ${current}`}
        accessibilityHint="Opens the choices"
        {...helpAccessibility(action)}
        style={({ pressed }) => [row, below?.row, pressed && styles.rowPressed]}
        onPress={() => setOpen(true)}
      >
        <RowLabel label={label} help={button} dependent={dependent} style={below?.name} />
        {info}
        <Text style={[styles.value, pickerStyles.value, below?.value]} numberOfLines={1}>
          {current}
        </Text>
        <Chevron down />
      </Pressable>
      {sheet}
      <ActionSheet
        visible={open}
        title={t(sheetTitle ?? label)}
        {...(subtitle !== undefined ? { subtitle: t(subtitle) } : {})}
        items={options.map((option) => ({
          key: String(option.value),
          label: t(option.label),
          ...(option.detail !== undefined ? { detail: t(option.detail) } : {}),
          selected: option.value === value,
          onPress: () => {
            setOpen(false);
            if (option.value !== value) onChange(option.value);
          },
        }))}
        onClose={() => setOpen(false)}
      />
    </SettingsSearchAnchor>
  );
}

const pickerStyles = StyleSheet.create({
  /** The choice may be long (a computer's name): it gives way to the label, never the other way round. */
  value: { flexShrink: 1, maxWidth: '55%', marginRight: -4 },
});

export function StepperRow({
  label,
  help,
  dependent,
  value,
  canDecrease,
  canIncrease,
  onStep,
  disabled = false,
}: RowExtras & {
  label: string;
  value: string;
  canDecrease: boolean;
  canIncrease: boolean;
  onStep: (delta: 1 | -1) => void;
  disabled?: boolean;
}) {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  const { button, sheet } = useRowHelp(label, help);
  return (
    <SettingsSearchAnchor label={label}>
      <View style={[row, disabled && styles.rowDisabled]}>
        <RowLabel label={label} help={button} dependent={dependent} />
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Decrease ${label.toLowerCase()}`}
            style={[styles.stepperButton, (disabled || !canDecrease) && styles.stepperButtonDisabled]}
            disabled={disabled || !canDecrease}
            onPress={() => onStep(-1)}
          >
            <Text style={styles.stepperGlyph}>−</Text>
          </Pressable>
          <Text style={styles.stepperValue}>{value}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Increase ${label.toLowerCase()}`}
            style={[styles.stepperButton, (disabled || !canIncrease) && styles.stepperButtonDisabled]}
            disabled={disabled || !canIncrease}
            onPress={() => onStep(1)}
          >
            <Text style={styles.stepperGlyph}>+</Text>
          </Pressable>
        </View>
        {sheet}
      </View>
    </SettingsSearchAnchor>
  );
}

/**
 * A row that opens another screen; `description` is the one-line summary under the title. `external` rows open a
 * web page in the browser instead and end in an arrow out of the app rather than the chevron.
 */
type LinkRowProps = RowExtras & {
  title: string;
  /** Drawn before the title. */
  icon?: ReactNode;
  /** What the row is set to, at its end. */
  value?: string;
  /** Draws `value` in the accent colour (an update is ready). */
  valueAccent?: boolean;
  description?: string;
  descriptionAccent?: boolean;
  /** The page open beside the list (Settings in two columns). */
  selected?: boolean;
  /** What VoiceOver says instead of the title, where the title alone reads poorly (a crash report's time). */
  accessibilityLabel?: string;
  external?: boolean;
  /** The row opens a list of choices over the page, not another page. */
  choices?: boolean;
  /** Whether the part of the page this row folds is open. */
  expanded?: boolean;
  /** A product-state label beside the title ("Beta"). */
  badge?: string;
  onPress: () => void;
  /** Warnings and errors about this setting, drawn inside its row (`RowWithCard`). */
  card?: RowCards;
};

export function LinkRow({ card, ...props }: LinkRowProps) {
  return withRowCard(card, <LinkRowBody {...props} />);
}

function LinkRowBody({
  title,
  help,
  dependent,
  icon,
  value,
  valueAccent = false,
  description,
  descriptionAccent = false,
  selected,
  accessibilityLabel,
  external = false,
  choices = false,
  expanded,
  badge,
  onPress,
}: Omit<LinkRowProps, 'card'>) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const row = useRowStyle();
  const { info } = useRowFrame();
  const inGroup = useInSettingsGroup();
  const { button, sheet, action } = useRowHelp(title, help);
  return (
    <SettingsSearchAnchor label={title}>
      <Pressable
        accessibilityRole={external ? 'link' : 'button'}
        accessibilityLabel={accessibilityLabel ?? (value === undefined ? t(title) : `${t(title)}, ${value}`)}
        accessibilityHint={description}
        {...helpAccessibility(action)}
        // Only a list beside its page (two columns) has a selected row; a plain list reports no selection.
        accessibilityState={selected === undefined && expanded === undefined ? undefined : { selected, expanded }}
        style={({ pressed }) => [row, (pressed || selected === true) && styles.rowPressed]}
        onPress={onPress}
      >
        {icon}
        <View style={styles.linkText}>
          <View style={styles.titleLine}>
            {dependent === true ? <Text style={styles.dependent}>↳</Text> : null}
            <Text
              style={[description !== undefined && !inGroup ? styles.linkTitle : styles.cardLabel, linkStyles.title]}
            >
              {t(title)}
            </Text>
            {button}
            {badge !== undefined ? <TitleBadge label={badge} /> : null}
          </View>
          {description !== undefined ? (
            <Text style={[styles.linkDescription, descriptionAccent && styles.linkDescriptionAccent]}>
              {t(description)}
            </Text>
          ) : null}
        </View>
        {info}
        {value !== undefined ? (
          <Text
            style={[styles.value, pickerStyles.value, valueAccent && styles.linkDescriptionAccent]}
            numberOfLines={1}
          >
            {value}
          </Text>
        ) : null}
        {external ? (
          <Glyph name="arrow-up-right" size={18} color={appearance.mutedGlyph} />
        ) : (
          <Chevron down={choices || expanded === true} />
        )}
      </Pressable>
      {sheet}
    </SettingsSearchAnchor>
  );
}

const linkStyles = StyleSheet.create({ title: { flexShrink: 1 } });

/** A read-only label and value, such as the installed version. */
export function ValueRow({ card, ...props }: RowExtras & { label: string; value: string; card?: RowCards }) {
  return withRowCard(card, <ValueRowBody {...props} />);
}

function ValueRowBody({ label, help, dependent, value }: RowExtras & { label: string; value: string }) {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  const { info } = useRowFrame();
  const { button, sheet } = useRowHelp(label, help);
  return (
    <SettingsSearchAnchor label={label}>
      <View style={row}>
        <RowLabel label={label} help={button} dependent={dependent} />
        {info}
        <Text style={[styles.value, pickerStyles.value]}>{value}</Text>
        {sheet}
      </View>
    </SettingsSearchAnchor>
  );
}

/**
 * A `#rrggbb` colour typed as hex, with a swatch of the saved colour: a complete colour (with or without `#`) saves
 * at once; leaving a partial entry shows the saved value again. The custom theme tints and the custom terminal
 * background use it.
 */
export function HexColourField({
  label,
  help,
  dependent,
  value,
  onChange,
}: RowExtras & {
  label: string;
  /** The saved colour, or `''` when none is set. */
  value: string;
  onChange: (hex: string) => void;
}) {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  const { button, sheet } = useRowHelp(label, help);
  const appearance = useAppearance();
  const [draft, setDraft] = useState(value.toUpperCase());

  useEffect(() => {
    setDraft(value.toUpperCase());
  }, [value]);

  const colour = (text: string): string => normalizeHexColor(text, '');
  const commit = (): void => {
    const next = colour(draft);
    if (next === '') setDraft(value.toUpperCase());
    else if (next !== value) onChange(next);
  };

  return (
    <SettingsSearchAnchor label={label}>
      <View style={row}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.hexSwatch, value === '' ? null : { backgroundColor: value }]}
        />
        <RowLabel label={label} help={button} dependent={dependent} />
        <TextInput
          accessibilityLabel={`${label}, hex colour`}
          autoCapitalize="characters"
          autoCorrect={false}
          keyboardAppearance={appearance.light ? 'light' : 'dark'}
          maxLength={7}
          placeholder="#RRGGBB"
          placeholderTextColor={appearance.muted}
          returnKeyType="done"
          spellCheck={false}
          style={[styles.input, styles.hexInput]}
          value={draft}
          onBlur={commit}
          onChangeText={(next) => {
            setDraft(next);
            const hex = colour(next);
            if (hex !== '' && hex !== value) onChange(hex);
          }}
          onSubmitEditing={commit}
        />
        {sheet}
      </View>
    </SettingsSearchAnchor>
  );
}

/** SteppedSlider in the current appearance. */
export function SettingsSlider({
  help,
  dependent,
  ...props
}: RowExtras & Omit<Parameters<typeof SteppedSlider>[0], 'appearance' | 'bare' | 'heading'>) {
  const appearance = useAppearance();
  const styles = useSettingsStyles();
  const { grouped } = useRowFrame();
  const { button, sheet } = useRowHelp(props.label, help);
  return (
    <SettingsSearchAnchor label={props.label}>
      <View style={grouped ? styles.groupedLine : null}>
        <SteppedSlider
          {...props}
          appearance={appearance}
          bare={grouped}
          heading={<RowLabel label={props.label} help={button} dependent={dependent} />}
        />
        {sheet}
      </View>
    </SettingsSearchAnchor>
  );
}
