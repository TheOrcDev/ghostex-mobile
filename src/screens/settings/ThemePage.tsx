/**
 * Settings > Themes: full desktop-matching Themes screen.
 *
 * Order matches desktop Settings > Themes (the 2026-12-06 redesign), with the Dark and Light setups:
 * 1. Design any theme with AI (ThemeAiCard: Ghostex AI designs a theme on the connected computer)
 * 2. Ghostex uses (Dark / Light / Auto, `sidebarTheme`)
 * 3. The setup's title, "Dark setup" or "Light setup", with the sun/moon button in Auto only
 * 4. Compact live mini-chat preview (with dimmed still artwork backdrop behind the card)
 * 5. Use a computer's look (UseComputerLookRow): one tap copies the only computer's colours; with more than one the
 *    Copy sheet asks which (live swatch preview over chatMachineLink + SSH fallback)
 * 6. Themes library: Built-in, Community and Your themes, one row at a time, with the trial bar under the cards
 * 7. Artwork: None and the artworks one row at a time, the Show artwork toggle and the Dimming slider
 * 8. Customize this look: Colours, Chat colours, Fine-tune colours and Terminal colours, each a row that opens in
 *    place
 *
 * Reset is the button in the page's header (`ThemeResetHeaderButton`); a second one at the bottom of the page went on
 * 2026-12-24 (the user approved every fix of phone Settings page 3).
 *
 * Desktop-only, so not here: Window transparency, the Theme editor button (it opens a floating editor over the
 * desktop app), Your image and Animated artwork, and Submit to Community themes (it needs the desktop's window picture).
 *
 * CDXC:Theming 2026-12-03 DECISION: User: "let's completely separate this into 2. light mode and dark mode ...
 * basically i wanna work just on light and just on dark fully separate ... i dont wanna show light mode themes when i'm
 * in dark mode configuration ... user can pick either to use dark or light mode (or auto) also separately from
 * configuring these 2", and on the Live page (Q5954 to Q5960): "There's no reason for him to be selecting dark as his
 * display mode and then have see the light setup." The page starts with "Ghostex uses" (Dark, Light or Auto). With Dark
 * it is the Dark setup only, titled "Dark setup", with no switch; with Light the Light setup only. Only in Auto does a
 * round sun/moon button by the title flip between the two, and the setup the phone is not showing is previewed live
 * while the page is open (../../theme/setupPreview.ts; nothing is saved for it). Every look setting here edits only the
 * shown setup's value (../../theme/setups.ts); fonts, sizes, text strength and the chat and terminal theme override stay
 * shared.
 */

import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useId, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Glyph, type GlyphName } from '../../chat/native/cards/icons';
import { useChatGlassFills } from '../../chat/native/transcript/glassFills';
import { useTranscriptTheme } from '../../chat/native/transcript/theme';
import type { RootStackParamList } from '../../navigation/types';
import { useSettingsStore, type GhostexSettings } from '../../settings/store';
import { isAppearanceSyncActive } from '../../settingsSync/appearanceSync';
import { patchThemeSettings } from '../../settingsSync/settingsSync';
import { appearanceOffByPrimary } from '../../settingsSync/primary';
import { useSyncedEntriesStore } from '../../settingsSync/syncedEntries';
import {
  artworkById,
  artworkThumbSource,
  isKnownArtworkId,
  THEME_ARTWORKS,
  YOUR_IMAGE_ART_ID,
  type ThemeArtwork,
} from '../../theme/artworks';
import { colorWithOpacity, GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { ScreenArtBackdrop } from '../../theme/ScreenArtBackdrop';
import {
  areaColourfulnessPatch,
  COLOURFULNESS_LAST_POSITION,
  colourfulnessDisplayStep,
  colourfulnessName,
  colourfulnessPatch,
  colourfulnessPoints,
  colourfulnessStepForPoints,
  colourfulnessStepIndex,
  CONTENT_COLOR_SCHEMES,
  setupContrasts,
  themeSquares,
  type ContentColorScheme,
  type DarkThemePreset,
  type LightThemePreset,
  type SidebarThemeSetting,
} from '../../theme/sidebarAppearance';
import { setSetupPreview } from '../../theme/setupPreview';
import { setupKey } from '../../theme/setups';
import { terminalPaletteLabel } from '../../theme/terminalPalettes';
import {
  ALL_THEME_LOOKS,
  defaultSetupMatches,
  QUICK_ACCENT_SWATCHES,
  resetThemeToDefaultPatch,
  themeLookMatches,
} from '../../theme/themeLooks';
import {
  countThemeRoleOverrides,
  parseRoleValue,
  resolveRoleOverBase,
  rolesForAppearance,
  setThemeRole,
  THEME_ROLES,
  type ThemeRoleDefinition,
  type ThemeRoleId,
} from '../../theme/themeRoles';
import { useAppearance, useAppearanceIsLight, type Appearance } from '../../theme/useAppearance';
import { ThemeAiCard } from './ThemeAiCard';
import { ThemeLibrarySection } from './ThemeLibrary';
import { TerminalBackgroundRows } from './TerminalBackgroundRows';
import { UseComputerLookRow } from './UseComputerLookRow';
import { useRowHelp } from './rowHelp';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  HexColourField,
  LinkRow,
  PickerRow,
  SectionHeader,
  SegmentedRow,
  SettingsGroup,
  SettingsScreenLayout,
  SettingsSlider,
  ToggleRow,
  useSettingsStyles,
  ValueRow,
} from './SettingsControls';
import { FromPrimaryLine } from './FromPrimaryLine';
import { SettingsSearchAnchor, useSettingsSearchFocus } from './search/SettingsSearchAnchor';
import type { SettingsSearchFocus } from './search/settingsSearchFocus';
import { useConfirmInPlace } from '../../components/common/confirmInPlace';

/** What Ghostex uses: Dark, Light, or Auto (`system`, the phone's own light or dark mode). */
const APPEARANCE_CHOICES: ReadonlyArray<{ value: SidebarThemeSetting; label: string }> = [
  { value: 'dark-2', label: 'Dark' },
  { value: 'plain-light', label: 'Light' },
  { value: 'system', label: 'Auto' },
];

const setupName = (light: boolean): string => (light ? 'Light setup' : 'Dark setup');

const CONTENT_SCHEME_LABELS: Readonly<Record<ContentColorScheme, string>> = {
  app: 'Follow app',
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

/** Primary chat & chrome roles shown directly in the Fine-tune card; the rest sit under More theme colours. */
const PRIMARY_ROLE_IDS: readonly ThemeRoleId[] = [
  'userMessage',
  'chatBox',
  'surface',
  'border',
  'text',
  'mutedText',
  'link',
  'codeBlock',
];

const PRIMARY_ROLES: readonly ThemeRoleDefinition[] = PRIMARY_ROLE_IDS.map(
  (id) => THEME_ROLES.find((role) => role.id === id)!,
);
const EXTRA_ROLES: readonly ThemeRoleDefinition[] = THEME_ROLES.filter(
  (role) => role.id !== 'accent' && !PRIMARY_ROLE_IDS.includes(role.id),
);

function activeThemeBadge(settings: GhostexSettings, light: boolean): string {
  if (light) {
    if (defaultSetupMatches(settings, true)) return 'Default';
  } else {
    const matchedLook = ALL_THEME_LOOKS.find((look) => themeLookMatches(settings, look));
    if (matchedLook !== undefined) return matchedLook.badge;
  }
  const preset = light ? settings.lightThemePreset : settings.darkThemePreset;
  if (preset === 'custom') return 'Custom · Uncapped';
  const sq = themeSquares(light).find((entry) => entry.id === preset);
  return `${sq?.label ?? 'Graphite'} · Subtle`;
}

/** Compact live mini-chat preview at the top of Settings > Themes, showing the still artwork backdrop behind it. */
function LiveMiniChatPreview({ light }: { light: boolean }) {
  const settings = useSettingsStore((state) => state.settings);
  const appearance = useAppearance();
  const chatTheme = useTranscriptTheme();
  const fills = useChatGlassFills(chatTheme);
  const badge = activeThemeBadge(settings, light);
  const activeArtId = chatTheme.light ? settings.windowArtLight : settings.windowArt;
  const dim = chatTheme.light ? settings.windowArtDimLight : settings.windowArtDim;
  const hasArt = settings.showHeaderArtworkBackdrop && isKnownArtworkId(activeArtId);
  const art = hasArt ? artworkById(activeArtId) : undefined;

  return (
    <View
      accessibilityLabel={`Live preview: ${badge}`}
      style={[
        styles.previewCard,
        {
          backgroundColor: chatTheme.background,
          borderColor: chatTheme.border,
        },
      ]}
    >
      <ScreenArtBackdrop baseColor={chatTheme.background} area="preview" lightOverride={chatTheme.light} />
      <View
        style={[
          styles.previewHeader,
          {
            backgroundColor: hasArt ? 'transparent' : appearance.background,
            borderBottomColor: chatTheme.border,
          },
        ]}
      >
        <Text style={[styles.previewTitle, { color: appearance.foreground }]} numberOfLines={1}>
          Live preview
        </Text>
        <Text style={[styles.previewBadge, { color: appearance.accent }]} numberOfLines={1}>
          {art !== undefined ? `${badge} · ${dim}% dim` : badge}
        </Text>
      </View>

      <View style={styles.previewBody}>
        <View style={[styles.previewBubble, { backgroundColor: fills.userBubble }]}>
          <Text style={[styles.previewBubbleText, { color: chatTheme.foreground }]}>
            Show my open PRs on Ghostex
          </Text>
        </View>

        <View style={styles.previewReply}>
          <Text style={[styles.previewThinking, { color: chatTheme.muted }]}>Checked 2 branches in 0.4s</Text>
          <Text style={[styles.previewReplyText, { color: chatTheme.foreground }]}>
            Ready to review{' '}
            <Text style={{ color: chatTheme.link.url, fontWeight: '600' }}>#1842</Text> and merge.
          </Text>
        </View>

        <View
          style={[
            styles.previewComposer,
            {
              backgroundColor: fills.composerBackground,
              borderColor: 'transparent',
            },
          ]}
        >
          <Text style={[styles.previewComposerText, { color: chatTheme.muted }]}>Message Claude…</Text>
          <View style={[styles.previewSendDot, { backgroundColor: chatTheme.send.fill }]}>
            <Text style={[styles.previewSendGlyph, { color: chatTheme.send.ink }]}>↑</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

type ArtworkStripItem = { kind: 'none' } | { kind: 'art'; artwork: ThemeArtwork };

/** A tile's narrowest width, the gap between tiles, and a thumbnail's height to its width. */
const ARTWORK_TILE_MIN = 68;
const ARTWORK_TILE_GAP = 10;
const ARTWORK_THUMB_RATIO = 46 / 72;

const ARTWORK_STRIP_ITEMS: readonly ArtworkStripItem[] = [
  { kind: 'none' },
  ...THEME_ARTWORKS.map((artwork): ArtworkStripItem => ({ kind: 'art', artwork })),
];

function ArtworkTile({
  item,
  selected,
  width,
  appearance,
  onPress,
}: {
  item: ArtworkStripItem;
  selected: boolean;
  width: number;
  appearance: Appearance;
  onPress: () => void;
}) {
  const gradId = useId().replace(/[^a-zA-Z0-9_-]/gu, '');
  const thumbBorder = selected ? appearance.accent : colorWithOpacity(appearance.foreground, 14);
  const tileSize = { width };
  const thumbSize = { width, height: Math.round(width * ARTWORK_THUMB_RATIO) };

  if (item.kind === 'none') {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="No artwork"
        accessibilityState={{ selected }}
        style={[styles.lookTile, tileSize]}
        onPress={onPress}
      >
        <View
          style={[
            styles.lookThumb,
            thumbSize,
            styles.artworkNoneThumb,
            {
              borderColor: thumbBorder,
              borderWidth: selected ? 2 : 1.5,
              backgroundColor: appearance.background,
            },
          ]}
        >
          <Text style={[styles.artworkNoneGlyph, { color: appearance.mutedGlyph }]}>∅</Text>
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.lookName,
            {
              color: selected ? appearance.foreground : appearance.muted,
              fontWeight: selected ? '600' : '400',
            },
          ]}
        >
          None
        </Text>
      </Pressable>
    );
  }

  const { artwork } = item;
  const thumbSource = artworkThumbSource(artwork.id);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${artwork.name} artwork`}
      accessibilityState={{ selected }}
      style={[styles.lookTile, tileSize]}
      onPress={onPress}
    >
      <View
        style={[
          styles.lookThumb,
          thumbSize,
          {
            borderColor: thumbBorder,
            borderWidth: selected ? 2 : 1.5,
            backgroundColor: artwork.previewStops[0],
          },
        ]}
      >
        <Svg style={StyleSheet.absoluteFill} viewBox="0 0 1 1" preserveAspectRatio="none" pointerEvents="none">
          <Defs>
            <LinearGradient id={`art-${gradId}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor={artwork.previewStops[0]} />
              <Stop offset="55%" stopColor={artwork.previewStops[1]} />
              <Stop offset="100%" stopColor={artwork.previewStops[2]} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="1" height="1" fill={`url(#art-${gradId})`} />
        </Svg>
        {thumbSource !== null ? (
          <Image source={thumbSource} resizeMode="cover" style={StyleSheet.absoluteFill} />
        ) : null}
        <View style={[styles.lookAccentDot, { backgroundColor: artwork.previewAccent }]} />
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.lookName,
          {
            color: selected ? appearance.foreground : appearance.muted,
            fontWeight: selected ? '600' : '400',
          },
        ]}
      >
        {artwork.label}
      </Text>
    </Pressable>
  );
}

/**
 * The setup's Artwork row: None first, then the artworks one row at a time with arrows and "N / M" in the header,
 * opening at the page holding the picked one; then the local screen toggle and the Dimming slider.
 *
 * CDXC:Theming 2026-12-06 DECISION: User, on the Themes page redesign, picked the Paged row for Artwork (Q699): "None
 * first, the artworks paged with arrows and N / M in the header", and "same stuff on phone please also" (Q702). The
 * desktop ends the row with Your image and Animated; the phone has neither (a computer's own picture stays on it, and
 * the phone draws no animated backdrops), so its row ends with the last artwork.
 * SEE-ALSO: apps/desktop/src/app/window/settings_modal/tabs/theme/artwork.rs (the desktop's row).
 */
function ArtworkPickerSection({ light }: { light: boolean }) {
  const settings = useSettingsStore((state) => state.settings);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const settingsStyles = useSettingsStyles();
  const appearance = useAppearance();
  const [width, setWidth] = useState(0);

  const artKey = light ? 'windowArtLight' : 'windowArt';
  const dimKey = setupKey('windowArtDim', light);
  const dim = light ? settings.windowArtDimLight : settings.windowArtDim;
  const currentArtId = light ? settings.windowArtLight : settings.windowArt;
  const currentArt = artworkById(currentArtId);
  const isYourImage = currentArtId === YOUR_IMAGE_ART_ID;
  const hasArt = currentArt !== undefined;
  const modeLabel = light ? 'Light mode' : 'Dark mode';

  const columns = width > 0 ? Math.max(3, Math.floor((width + ARTWORK_TILE_GAP) / (ARTWORK_TILE_MIN + ARTWORK_TILE_GAP))) : 4;
  const tileWidth = width > 0 ? Math.floor((width - ARTWORK_TILE_GAP * (columns - 1)) / columns) : ARTWORK_TILE_MIN;
  const pages = Math.max(1, Math.ceil(ARTWORK_STRIP_ITEMS.length / columns));
  const pickedIndex = Math.max(
    0,
    ARTWORK_STRIP_ITEMS.findIndex((item) =>
      item.kind === 'none' ? !hasArt : currentArt !== undefined && item.artwork.id === currentArt.id,
    ),
  );
  const [page, setPage] = useState<number | null>(null);
  // The page holding the picked artwork until an arrow is used, and again for the other setup.
  const shownPage = Math.min(page ?? Math.floor(pickedIndex / columns), pages - 1);
  useEffect(() => setPage(null), [light]);
  const row = ARTWORK_STRIP_ITEMS.slice(shownPage * columns, shownPage * columns + columns);

  const selectArtwork = (id: string): void => {
    patchThemeSettings({
      [artKey]: id,
      ...(id !== 'none' ? { windowLiveStyle: 'none' } : {}),
    });
  };

  const arrow = (direction: -1 | 1) => {
    const disabled = direction < 0 ? shownPage === 0 : shownPage >= pages - 1;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={direction < 0 ? 'Previous artworks' : 'Next artworks'}
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={6}
        onPress={() => setPage(Math.max(0, Math.min(pages - 1, shownPage + direction)))}
        style={({ pressed }) => [
          styles.pageArrow,
          { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
          disabled && styles.pageArrowOff,
        ]}
      >
        <Glyph name={direction < 0 ? 'chevron-left' : 'chevron-right'} size={15} color={appearance.foreground} />
      </Pressable>
    );
  };

  return (
    <>
      <SettingsSearchAnchor label="Artwork">
        <View style={settingsStyles.card}>
          <View style={styles.artworkHeader}>
            <Text style={[settingsStyles.cardLabel, styles.artworkTitle]}>Artwork</Text>
            {arrow(-1)}
            <Text
              accessibilityLabel={`Page ${shownPage + 1} of ${pages}`}
              style={[styles.pageCount, { color: appearance.muted }]}
            >
              {`${shownPage + 1} / ${pages}`}
            </Text>
            {arrow(1)}
          </View>
          <View
            accessibilityLabel="Artwork backgrounds"
            style={styles.artworkRow}
            onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}
          >
            {row.map((item) => (
              <ArtworkTile
                key={item.kind === 'none' ? 'none' : item.artwork.id}
                item={item}
                selected={
                  item.kind === 'none'
                    ? !hasArt
                    : currentArt !== undefined && currentArt.id === item.artwork.id
                }
                width={tileWidth}
                appearance={appearance}
                onPress={() => selectArtwork(item.kind === 'none' ? 'none' : item.artwork.id)}
              />
            ))}
          </View>
          {isYourImage ? (
            <Caption>
              Your computer uses a local custom image for {modeLabel.toLowerCase()}. Pick an artwork above to show one on this phone.
            </Caption>
          ) : null}
        </View>
      </SettingsSearchAnchor>

      <SettingsGroup>
        <ToggleRow
          label="Show artwork behind screens"
          help="Paints the picked artwork softly dimmed behind the sessions list and chat. An artwork downloads the first time you pick it."
          value={settings.showHeaderArtworkBackdrop}
          onValueChange={(next) => setSetting('showHeaderArtworkBackdrop', next)}
        />

        {hasArt && settings.showHeaderArtworkBackdrop ? (
          <SettingsSlider
            label="Artwork dimming"
            dependent
            minimumValue={0}
            maximumValue={85}
            step={5}
            value={Math.min(85, Math.max(0, dim))}
            valueLabel={`${dim}%`}
            rangeLabels={['Lighter', 'Darker']}
            onValueChange={(next) => patchThemeSettings({ [dimKey]: next })}
          />
        ) : null}
      </SettingsGroup>
    </>
  );
}

/** Ghostex uses: Dark, Light or Auto, apart from which setup the page edits. */
function AppearanceRow() {
  const sidebarTheme = useSettingsStore((state) => state.settings.sidebarTheme);
  const carrying = useSettingsStore((state) => state.settings.settingsSyncThroughPhone);
  const syncing = useSyncedEntriesStore(
    (state) =>
      isAppearanceSyncActive(state.categoriesByMachine, state.values) &&
      !appearanceOffByPrimary(state.values, state.hlcs),
  );

  return (
    <SettingsGroup>
      <SegmentedRow
        label="Ghostex uses"
        help={
          carrying && syncing
            ? 'Auto follows your phone\u2019s light or dark mode. Both setups sync with your computers.'
            : 'Auto follows your phone\u2019s light or dark mode.'
        }
        options={APPEARANCE_CHOICES}
        value={sidebarTheme}
        onChange={(next) => patchThemeSettings({ sidebarTheme: next })}
      />
    </SettingsGroup>
  );
}

/**
 * The setup's title, "Dark setup" or "Light setup". In Auto only, a round sun/moon button beside it turns the page to
 * the other setup, which the app then previews (`previewing`).
 */
function SetupTitle({
  light,
  auto,
  previewing,
  onFlip,
}: {
  light: boolean;
  auto: boolean;
  previewing: boolean;
  onFlip: () => void;
}) {
  const appearance = useAppearance();
  const other = setupName(!light);
  const { button, sheet } = useRowHelp(
    setupName(light),
    `Everything below changes the ${setupName(light)} only. Fonts, sizes and the chat and terminal theme are shared by both.`,
  );
  return (
    <View style={styles.setupTitleWrap}>
      <View style={styles.setupTitleRow}>
        <Text accessibilityRole="header" style={[styles.setupTitle, { color: appearance.foreground }]}>
          {setupName(light)}
        </Text>
        {button}
        {auto ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Show the ${other}`}
            hitSlop={8}
            onPress={onFlip}
            style={({ pressed }) => [
              styles.setupFlip,
              { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
            ]}
          >
            <Glyph name={light ? 'moon' : 'sun'} size={17} color={appearance.foreground} />
          </Pressable>
        ) : null}
      </View>
      {previewing ? (
        <Caption>
          {`Showing the ${setupName(light)} while you edit it. Leaving this page goes back to your phone\u2019s mode.`}
        </Caption>
      ) : null}
      {sheet}
    </View>
  );
}

/**
 * The setup's colour (Dark mode colour or Light mode colour): the sixteen Stage 1 subtle OKLCH squares plus uncapped
 * Custom hex. Picking one changes this setup only; the other setup keeps its own colour.
 */
function ColourRow({ dark }: { dark: boolean }) {
  const settings = useSettingsStore((state) => state.settings);
  const settingsStyles = useSettingsStyles();
  const appearance = useAppearance();
  const mode = dark ? 'dark' : 'light';
  const selected = dark ? settings.darkThemePreset : settings.lightThemePreset;
  const tintKey = dark ? 'customSidebarTitlebarBackgroundTintColor' : 'customSidebarTitlebarLightBackgroundTintColor';
  const squares = themeSquares(!dark);
  const name = selected === 'custom' ? 'Custom' : (squares.find((square) => square.id === selected)?.label ?? selected);
  const choose = (preset: DarkThemePreset | LightThemePreset): void => {
    patchThemeSettings(
      dark
        ? {
            darkThemePreset: preset as DarkThemePreset,
            ...(preset !== 'custom' ? { windowLiveStyle: 'none' } : {}),
          }
        : { lightThemePreset: preset as LightThemePreset },
    );
  };

  const square = (id: string, label: string, fill: string | null, isSelected: boolean, onPress: () => void) => (
    <Pressable
      key={id}
      accessibilityRole="radio"
      accessibilityLabel={`${label}, ${mode} mode colour`}
      accessibilityState={{ selected: isSelected }}
      hitSlop={4}
      style={[styles.squareFrame, isSelected ? { borderColor: appearance.foreground } : null]}
      onPress={onPress}
    >
      <View
        style={[
          styles.square,
          { borderColor: colorWithOpacity(appearance.foreground, 18) },
          fill === null ? null : { backgroundColor: fill },
        ]}
      >
        {fill === null ? <Text style={[styles.squarePlus, { color: appearance.mutedGlyph }]}>+</Text> : null}
      </View>
    </Pressable>
  );

  return (
    <SettingsSearchAnchor label={dark ? 'Dark mode colour' : 'Light mode colour'}>
      <View style={settingsStyles.card}>
        <View style={styles.colourHeader}>
          <Text style={settingsStyles.cardLabel}>{dark ? 'Dark mode colour' : 'Light mode colour'}</Text>
          <Text style={[styles.readout, { color: appearance.muted }]}>{name}</Text>
        </View>
        <View style={styles.squares}>
          {squares.map((entry) =>
            square(entry.id, entry.label, entry.swatch, selected === entry.id, () => choose(entry.id)),
          )}
          {square('custom', 'Custom', selected === 'custom' ? settings[tintKey] : null, selected === 'custom', () =>
            choose('custom'),
          )}
        </View>
        {selected === 'custom' ? (
          <View style={styles.uncappedWrap}>
            <HexColourField
              label="Custom tint"
              help="The other colours stay subtle. A custom colour is used exactly as you type it."
              value={settings[tintKey]}
              onChange={(hex) => patchThemeSettings({ [tintKey]: hex })}
            />
          </View>
        ) : null}
      </View>
    </SettingsSearchAnchor>
  );
}

/** The setup's Colourfulness, and its sidebar and work area set apart. */
function ColourfulnessRows({ light }: { light: boolean }) {
  const settings = useSettingsStore((state) => state.settings);
  const contrasts = setupContrasts(settings, light);
  const [split, setSplit] = useState(
    () => contrasts.sidebar !== contrasts.workArea || colourfulnessStepForPoints(contrasts.sidebar) === null,
  );
  const step = colourfulnessStepIndex(settings, light);

  return (
    <>
      <SettingsGroup>
        {step === null ? (
          <ValueRow label="Colourfulness" value="Set per area" />
        ) : (
          <SettingsSlider
            label="Colourfulness"
            help="How much of the colour shows in the sidebar and work area. Subtle is nearly neutral; Full reaches the picked colour."
            minimumValue={0}
            maximumValue={COLOURFULNESS_LAST_POSITION}
            step={1}
            value={step}
            valueLabel={colourfulnessName(colourfulnessPoints(step))}
            rangeLabels={['Subtle', 'Full']}
            onValueChange={(next) => patchThemeSettings(colourfulnessPatch(next, light))}
          />
        )}
        <ToggleRow
          label="Set the sidebar and work area separately"
          value={split}
          onValueChange={(checked) => {
            setSplit(checked);
            if (!checked) patchThemeSettings(colourfulnessPatch(colourfulnessDisplayStep(contrasts.sidebar), light));
          }}
        />
        {split
          ? (
              [
                ['sidebar', 'Sidebar colourfulness'],
                ['workArea', 'Work area colourfulness'],
              ] as const
            ).map(([area, label]) => {
              const position = colourfulnessDisplayStep(contrasts[area]);
              return (
                <SettingsSlider
                  key={area}
                  label={label}
                  dependent
                  minimumValue={0}
                  maximumValue={COLOURFULNESS_LAST_POSITION}
                  step={1}
                  value={position}
                  valueLabel={colourfulnessName(colourfulnessPoints(position))}
                  rangeLabels={['Subtle', 'Full']}
                  onValueChange={(next) => patchThemeSettings(areaColourfulnessPatch(area, next, light))}
                />
              );
            })
          : null}
      </SettingsGroup>
    </>
  );
}

/** Single editable theme role row accepting `#rrggbb`, `#rrggbbaa`, `base+N%`, `base-N%`, `base+N%/A%`, or `N%`. */
function ThemeRoleEditorRow({
  role,
  value,
  light,
  baseHex,
  appearance,
  onChange,
}: {
  role: ThemeRoleDefinition;
  value: string | undefined;
  light: boolean;
  baseHex: string;
  appearance: Appearance;
  onChange: (next: string | null) => void;
}) {
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => {
    setDraft(value ?? '');
  }, [value]);

  const resolvedSwatch = resolveRoleOverBase(value, light, baseHex);

  const commit = (): void => {
    const trimmed = draft.trim();
    if (trimmed === '' || trimmed.toLowerCase() === 'default') {
      if (value !== undefined) onChange(null);
      setDraft('');
      return;
    }
    if (parseRoleValue(trimmed) !== null) {
      if (trimmed !== value) onChange(trimmed);
    } else {
      setDraft(value ?? '');
    }
  };

  return (
    <View style={[styles.roleRow, { borderTopColor: appearance.border }]}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.roleSwatch,
          {
            borderColor: colorWithOpacity(appearance.foreground, 22),
            backgroundColor: resolvedSwatch ?? 'transparent',
          },
        ]}
      />
      <View style={styles.roleInfo}>
        <Text style={[styles.roleTitle, { color: appearance.foreground }]}>{role.title}</Text>
        <Text style={[styles.roleAbout, { color: appearance.muted }]} numberOfLines={2}>
          {role.about}
        </Text>
      </View>
      <TextInput
        accessibilityLabel={`${role.title} role value`}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardAppearance={appearance.light ? 'light' : 'dark'}
        placeholder="default"
        placeholderTextColor={appearance.muted}
        returnKeyType="done"
        spellCheck={false}
        style={[
          styles.roleInput,
          {
            backgroundColor: appearance.field,
            borderColor: appearance.border,
            color: appearance.foreground,
          },
        ]}
        value={draft}
        onBlur={commit}
        onSubmitEditing={commit}
        onChangeText={(next) => {
          setDraft(next);
          const trimmed = next.trim();
          if (trimmed === '') {
            if (value !== undefined) onChange(null);
            // Avoid committing bare "base" mid-keystroke while the user is typing e.g. "base+7%".
          } else if (trimmed.toLowerCase() !== 'base' && parseRoleValue(trimmed) !== null && trimmed !== value) {
            onChange(trimmed);
          }
        }}
      />
      {value !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Clear ${role.title}`}
          hitSlop={6}
          onPress={() => onChange(null)}
          style={[styles.roleClearBtn, { backgroundColor: appearance.neutralFill }]}
        >
          <Text style={[styles.roleClearText, { color: appearance.muted }]}>×</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Fine-tune accents & fills (`themeRoles`) of the setup: quick accent dots, fills, and expandable More theme colours. */
function FineTuneSection({ light }: { light: boolean }) {
  const settings = useSettingsStore((state) => state.settings);
  const settingsStyles = useSettingsStyles();
  const appearance = useAppearance();
  const activeRoles = rolesForAppearance(settings.themeRoles, light);
  const overrideCount = countThemeRoleOverrides(settings.themeRoles, light);
  const [showMore, setShowMore] = useState(() =>
    EXTRA_ROLES.some((role) => activeRoles[role.id] !== undefined),
  );

  const updateRole = (role: ThemeRoleId, next: string | null): void => {
    patchThemeSettings({ themeRoles: setThemeRole(settings.themeRoles, light, role, next) });
  };

  const { button, sheet } = useRowHelp(
    'Accent & chat fills',
    'Colours that replace the theme\u2019s own, for this setup only. Type a hex colour such as #4f8cff, an opacity such as 8%, or a step from the theme such as base+7%.',
  );
  const accentValue = activeRoles.accent ?? '';
  const modeLabel = light ? 'Light mode' : 'Dark mode';

  return (
    <SettingsSearchAnchor label="Fine-tune colours">
      <View style={settingsStyles.card}>
        <View style={styles.colourHeader}>
          <View style={settingsStyles.titleLine}>
            <Text style={settingsStyles.cardLabel}>Accent &amp; chat fills</Text>
            {button}
          </View>
          {sheet}
          <Text style={[styles.readout, { color: appearance.muted }]}>
            {overrideCount > 0 ? `${modeLabel} · ${overrideCount} set` : modeLabel}
          </Text>
        </View>

        <View style={styles.accentRow}>
          <Text style={[styles.roleTitle, { color: appearance.foreground }]}>Accent</Text>
          <View style={styles.accentDots}>
            {QUICK_ACCENT_SWATCHES.map((swatch) => {
              const selected = accentValue.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <Pressable
                  key={swatch.hex}
                  accessibilityRole="radio"
                  accessibilityLabel={`${swatch.label} accent`}
                  accessibilityState={{ selected }}
                  hitSlop={4}
                  onPress={() => {
                    const withAccent = setThemeRole(settings.themeRoles, light, 'accent', swatch.hex);
                    patchThemeSettings({
                      themeRoles: setThemeRole(withAccent, light, 'focusRing', swatch.hex),
                    });
                  }}
                  style={[
                    styles.accentDotFrame,
                    selected && { borderColor: appearance.foreground },
                  ]}
                >
                  <View style={[styles.accentDot, { backgroundColor: swatch.hex }]} />
                </Pressable>
              );
            })}
          </View>
        </View>

        <ThemeRoleEditorRow
          role={THEME_ROLES.find((r) => r.id === 'accent')!}
          value={activeRoles.accent}
          light={light}
          baseHex={appearance.workArea}
          appearance={appearance}
          onChange={(next) => {
            const withAccent = setThemeRole(settings.themeRoles, light, 'accent', next);
            patchThemeSettings({
              themeRoles: setThemeRole(withAccent, light, 'focusRing', next),
            });
          }}
        />

        {PRIMARY_ROLES.map((role) => (
          <ThemeRoleEditorRow
            key={role.id}
            role={role}
            value={activeRoles[role.id]}
            light={light}
            baseHex={appearance.workArea}
            appearance={appearance}
            onChange={(next) => updateRole(role.id, next)}
          />
        ))}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showMore }}
          onPress={() => setShowMore((prev) => !prev)}
          style={({ pressed }) => [
            styles.moreToggle,
            {
              borderTopColor: appearance.border,
              backgroundColor: pressed ? appearance.cardActive : 'transparent',
            },
          ]}
        >
          <Text style={[styles.roleTitle, { color: appearance.foreground }]}>
            {showMore ? 'Hide more theme colours' : 'More theme colours'}
          </Text>
          <Glyph
            name={showMore ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={appearance.mutedGlyph}
          />
        </Pressable>

        {showMore
          ? EXTRA_ROLES.map((role) => (
              <ThemeRoleEditorRow
                key={role.id}
                role={role}
                value={activeRoles[role.id]}
                light={light}
                baseHex={appearance.workArea}
                appearance={appearance}
                onChange={(next) => updateRole(role.id, next)}
              />
            ))
          : null}

        {overrideCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear fine-tune colours"
            onPress={() => {
              const mode = light ? 'light' : 'dark';
              const next = { ...settings.themeRoles };
              delete next[mode];
              patchThemeSettings({ themeRoles: next });
            }}
            style={({ pressed }) => [
              styles.clearAllBtn,
              { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
            ]}
          >
            <Text style={[styles.clearAllText, { color: appearance.foreground }]}>
              Reset {modeLabel.toLowerCase()} fine-tune colours
            </Text>
          </Pressable>
        ) : null}
      </View>
    </SettingsSearchAnchor>
  );
}

function ContentSchemeRows({
  settingKey,
  title,
  rowLabel,
}: {
  settingKey: 'sessionChatTheme' | 'terminalColorScheme';
  title: string;
  /** The row's own name: the page has two of these, and each row must be told apart by its label. */
  rowLabel: string;
}) {
  const value = useSettingsStore((state) => state.settings[settingKey]);
  // Its group's row names it, so no header shows; a search for it still lands here.
  return (
    <SettingsSearchAnchor kind="header" label={title}>
      <PickerRow
        label={rowLabel}
        sheetTitle={title}
        options={CONTENT_COLOR_SCHEMES.map((scheme) => ({ value: scheme, label: CONTENT_SCHEME_LABELS[scheme] }))}
        value={value}
        onChange={(scheme) => patchThemeSettings({ [settingKey]: scheme })}
      />
    </SettingsSearchAnchor>
  );
}

/** The setup's terminal palette. A Ghostty theme is imported on the computer (search/computerOnlySettings.ts). */
function TerminalPaletteRows({ light: lightSetup }: { light: boolean }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const dark = useSettingsStore((state) => state.settings.terminalGhosttyTheme);
  const light = useSettingsStore((state) => state.settings.terminalGhosttyLightTheme);
  return (
    <>
      {lightSetup ? (
        <LinkRow
          title="Terminal palette in light mode"
          value={terminalPaletteLabel(light)}
          onPress={() => navigation.navigate('SettingsPage', { page: 'terminalPaletteLight' })}
        />
      ) : (
        <LinkRow
          title="Terminal palette in dark mode"
          value={terminalPaletteLabel(dark)}
          onPress={() => navigation.navigate('SettingsPage', { page: 'terminalPaletteDark' })}
        />
      )}
    </>
  );
}

type Fold = 'colours' | 'chat' | 'fineTune' | 'terminal';

const FOLD_TITLES: Readonly<Record<Fold, string>> = {
  colours: 'Colours',
  chat: 'Chat colours',
  fineTune: 'Fine-tune colours',
  terminal: 'Terminal colours',
};

const FOLD_ICONS: Readonly<Record<Fold, GlyphName>> = {
  colours: 'circle-half',
  chat: 'messages',
  fineTune: 'settings',
  terminal: 'terminal-2',
};

/** Which groups are open, kept for the rest of this app run (like the desktop's). */
const rememberedFolds = new Set<Fold>();

/** The group a Settings search result lands in. */
function foldForFocus(focus: SettingsSearchFocus | null): Fold | null {
  if (focus === null) return null;
  switch (focus.section) {
    case 'settings:theme:colours':
      return 'colours';
    case 'settings:theme:fine-tune':
      return 'fineTune';
    case 'settings:theme:chat-terminal':
      return focus.target?.label === 'Chat theme' ? 'chat' : 'terminal';
    default:
      return null;
  }
}

/** "Follow app" as a group's summary says it. */
function followsApp(value: ContentColorScheme): string {
  return value === 'app' ? 'Follows the app' : CONTENT_SCHEME_LABELS[value];
}

/** What a closed group's row says it is set to, for the shown setup. */
function foldSummary(fold: Fold, settings: GhostexSettings, light: boolean): string {
  switch (fold) {
    case 'colours': {
      const preset = light ? settings.lightThemePreset : settings.darkThemePreset;
      const colour =
        preset === 'custom' ? 'Custom' : (themeSquares(light).find((square) => square.id === preset)?.label ?? preset);
      const step = colourfulnessStepIndex(settings, light);
      const strength = step === null ? 'set per area' : colourfulnessName(colourfulnessPoints(step)).toLowerCase();
      return `${colour}, ${strength}`;
    }
    case 'chat':
      return followsApp(settings.sessionChatTheme);
    case 'fineTune': {
      const count = countThemeRoleOverrides(settings.themeRoles, light);
      return count === 0 ? 'The theme\u2019s own colours' : count === 1 ? '1 colour set' : `${count} colours set`;
    }
    case 'terminal':
      return `${followsApp(settings.terminalColorScheme)}, ${terminalPaletteLabel(
        light ? settings.terminalGhosttyLightTheme : settings.terminalGhosttyTheme,
      )}`;
  }
}

/**
 * Customize this look: one row per group (Colours, Chat colours, Fine-tune colours, Terminal colours) with its icon,
 * title, what it is set to and a chevron; a tap opens it in place.
 *
 * CDXC:Theming 2026-12-06 DECISION: User, on the Themes page redesign, picked Folded groups for the settings under the
 * themes (Q700): "Each group is one row with a summary that opens in place", under a "Customize this look" heading,
 * and "same stuff on phone please also" (Q702). The groups start closed and stay as they were left for the rest of the
 * app run; a Settings search opens the one it lands in. The desktop's Window transparency group stays desktop-only.
 * SEE-ALSO: apps/desktop/src/app/window/settings_modal/tabs/theme/customize.rs (the desktop's groups).
 */
function FoldRow({
  fold,
  light,
  open,
  onToggle,
}: {
  fold: Fold;
  light: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const settings = useSettingsStore((state) => state.settings);
  const settingsStyles = useSettingsStyles();
  const appearance = useAppearance();
  const title = FOLD_TITLES[fold];
  return (
    <SettingsSearchAnchor kind="header" label={title}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title}, ${foldSummary(fold, settings, light)}`}
        onPress={onToggle}
        style={({ pressed }) => [settingsStyles.row, styles.foldRow, pressed && settingsStyles.rowPressed]}
      >
        <View style={[styles.foldIcon, { backgroundColor: appearance.neutralFill }]}>
          <Glyph name={FOLD_ICONS[fold]} size={16} color={appearance.foreground} />
        </View>
        <View style={styles.foldText}>
          <Text style={[styles.foldTitle, { color: appearance.foreground }]}>{title}</Text>
          <Text numberOfLines={1} style={[styles.foldSummary, { color: appearance.muted }]}>
            {foldSummary(fold, settings, light)}
          </Text>
        </View>
        <Glyph name={open ? 'chevron-up' : 'chevron-down'} size={16} color={appearance.mutedGlyph} />
      </Pressable>
    </SettingsSearchAnchor>
  );
}

/** Which groups are open: as remembered, plus the one a Settings search lands in. */
function useFolds(): { isOpen: (fold: Fold) => boolean; toggle: (fold: Fold) => void } {
  const focus = useSettingsSearchFocus();
  const [open, setOpen] = useState<ReadonlySet<Fold>>(() => {
    const landed = foldForFocus(focus);
    if (landed !== null) rememberedFolds.add(landed);
    return new Set(rememberedFolds);
  });
  useEffect(() => {
    const landed = foldForFocus(focus);
    if (landed === null) return;
    rememberedFolds.add(landed);
    setOpen(new Set(rememberedFolds));
  }, [focus]);
  const toggle = (fold: Fold): void => {
    if (rememberedFolds.has(fold)) rememberedFolds.delete(fold);
    else rememberedFolds.add(fold);
    setOpen(new Set(rememberedFolds));
  };
  return { isOpen: (fold) => open.has(fold), toggle };
}

/**
 * What the header Reset button (single & two-column Duo) does once it asked "Are you sure?"
 * in place (components/common/confirmInPlace.ts): the shown setup (`light`, or the Dark setup) back to Ghostex's
 * default colours, artwork settings and fine-tune overrides; the other setup stays.
 */
function resetThemeToDefault(light: boolean): void {
  patchThemeSettings(resetThemeToDefaultPatch(light, useSettingsStore.getState().settings.themeRoles));
}

/**
 * Compact Reset button for Settings > Themes' navigation header and two-column Duo title row. The setup on the page is
 * always the one the app draws (the Auto preview included), so it resets that one.
 */
export function ThemeResetHeaderButton() {
  const appearance = useAppearance();
  const light = useAppearanceIsLight();
  const confirm = useConfirmInPlace();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={confirm.label('reset', `Reset the ${setupName(light)} to default`)}
      hitSlop={8}
      onPress={() => confirm.press('reset', () => resetThemeToDefault(light))}
      style={({ pressed }) => [
        styles.headerResetBtn,
        { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
      ]}
    >
      <Text style={[styles.headerResetText, { color: appearance.foreground }]}>{confirm.label('reset', 'Reset')}</Text>
    </Pressable>
  );
}

export default function ThemePage() {
  const isFocused = useIsFocused();

  // The shown setup: what Ghostex uses, or in Auto the page's own choice, starting at the phone's mode.
  const sidebarTheme = useSettingsStore((state) => state.settings.sidebarTheme);
  const phoneIsLight = useColorScheme() === 'light';
  const auto = sidebarTheme === 'system';
  const [autoLight, setAutoLight] = useState(phoneIsLight);
  useEffect(() => {
    if (auto) setAutoLight(phoneIsLight);
    // Turning to Auto starts at the phone's own mode; the phone's mode changing later leaves the page where it is.
  }, [auto]);
  const setupLight = auto ? autoLight : sidebarTheme === 'plain-light';
  const previewing = auto && autoLight !== phoneIsLight;

  // The live preview of the other setup, only while this page shows it; nothing is saved (../../theme/setupPreview.ts).
  useEffect(() => {
    setSetupPreview(previewing && isFocused ? autoLight : null);
  }, [previewing, isFocused, autoLight]);
  useEffect(() => () => setSetupPreview(null), []);

  const folds = useFolds();

  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:theme:ai">
        <ThemeAiCard />
      </SettingsSection>

      <SettingsSection name="settings:theme:appearance">
        <AppearanceRow />
        <SetupTitle
          light={setupLight}
          auto={auto}
          previewing={previewing}
          onFlip={() => setAutoLight((current) => !current)}
        />
      </SettingsSection>

      <SettingsSection name="settings:theme:preview">
        <LiveMiniChatPreview light={setupLight} />
      </SettingsSection>

      <SettingsSection name="settings:theme:copy-computer">
        <UseComputerLookRow />
      </SettingsSection>

      <SettingsSection name="settings:theme:gallery">
        <FromPrimaryLine category="appearance" />
        <ThemeLibrarySection light={setupLight} />
      </SettingsSection>

      <SettingsSection name="settings:theme:artwork">
        <ArtworkPickerSection light={setupLight} />
      </SettingsSection>

      <SettingsSection name="settings:theme:colours">
        <SectionHeader title="Customize this look" />
        <FromPrimaryLine category="appearance" />
        <FoldRow fold="colours" light={setupLight} open={folds.isOpen('colours')} onToggle={() => folds.toggle('colours')} />
        {folds.isOpen('colours') ? (
          <>
            <ColourRow dark={!setupLight} />
            <ColourfulnessRows key={setupLight ? 'light' : 'dark'} light={setupLight} />
          </>
        ) : null}
      </SettingsSection>

      <SettingsSection name="settings:theme:chat-terminal">
        <FoldRow fold="chat" light={setupLight} open={folds.isOpen('chat')} onToggle={() => folds.toggle('chat')} />
        {folds.isOpen('chat') ? (
          <SettingsGroup>
            <ContentSchemeRows settingKey="sessionChatTheme" title="Chat theme" rowLabel="Chat appearance" />
          </SettingsGroup>
        ) : null}
      </SettingsSection>

      <SettingsSection name="settings:theme:fine-tune">
        <FoldRow
          fold="fineTune"
          light={setupLight}
          open={folds.isOpen('fineTune')}
          onToggle={() => folds.toggle('fineTune')}
        />
        {folds.isOpen('fineTune') ? <FineTuneSection key={setupLight ? 'light' : 'dark'} light={setupLight} /> : null}
      </SettingsSection>

      <SettingsSection name="settings:theme:chat-terminal">
        <FoldRow
          fold="terminal"
          light={setupLight}
          open={folds.isOpen('terminal')}
          onToggle={() => folds.toggle('terminal')}
        />
        {folds.isOpen('terminal') ? (
          <SettingsGroup>
            <ContentSchemeRows settingKey="terminalColorScheme" title="Terminal theme" rowLabel="Terminal appearance" />
            <TerminalPaletteRows light={setupLight} />
            <TerminalBackgroundRows />
          </SettingsGroup>
        ) : null}
      </SettingsSection>
    </SettingsScreenLayout>
  );
}

const styles = StyleSheet.create({
  setupTitleWrap: {
    gap: 4,
    marginTop: 6,
  },
  setupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  setupTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  setupFlip: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerResetBtn: {
    borderRadius: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  headerResetText: {
    fontSize: 13,
    fontWeight: '600',
  },
  previewCard: {
    borderRadius: 12,
    borderWidth: GhostexStrokeWidth,
    overflow: 'hidden',
  },
  previewHeader: {
    position: 'relative',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: GhostexStrokeWidth,
  },
  previewTitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  previewBadge: {
    fontSize: 11,
    fontWeight: '600',
    flexShrink: 1,
  },
  previewBody: {
    padding: 11,
    gap: 8,
  },
  previewBubble: {
    alignSelf: 'flex-end',
    maxWidth: '86%',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  previewBubbleText: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  previewReply: {
    gap: 2,
  },
  previewThinking: {
    fontSize: 11,
  },
  previewReplyText: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  previewComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderRadius: 9,
    borderWidth: GhostexStrokeWidth,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  previewComposerText: {
    fontSize: 12,
  },
  previewSendDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewSendGlyph: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 14,
  },
  artworkHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  artworkTitle: {
    flex: 1,
  },
  artworkRow: {
    flexDirection: 'row',
    gap: ARTWORK_TILE_GAP,
  },
  pageArrow: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageArrowOff: {
    opacity: 0.4,
  },
  pageCount: {
    minWidth: 38,
    textAlign: 'center',
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  foldRow: {
    justifyContent: 'flex-start',
    minHeight: 56,
  },
  foldIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foldText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  foldTitle: {
    fontSize: 14,
    fontWeight: '500',
  },
  foldSummary: {
    fontSize: 12,
  },
  lookTile: {
    gap: 5,
  },
  lookThumb: {
    borderRadius: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  artworkNoneThumb: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  artworkNoneGlyph: {
    fontSize: 18,
    fontWeight: '500',
  },
  lookAccentDot: {
    position: 'absolute',
    right: 5,
    bottom: 5,
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  lookName: {
    fontSize: 11,
    lineHeight: 14,
  },
  colourHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  readout: {
    flexShrink: 1,
    fontSize: 12,
    textAlign: 'right',
  },
  squares: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  squareFrame: {
    padding: 2,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  square: {
    width: 28,
    height: 28,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  squarePlus: {
    fontSize: 18,
    lineHeight: 20,
  },
  uncappedWrap: {
    gap: 5,
  },
  uncappedNote: {
    fontSize: 11,
    paddingHorizontal: 2,
  },
  accentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 2,
  },
  accentDots: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    justifyContent: 'flex-end',
    flex: 1,
  },
  accentDotFrame: {
    padding: 2,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  accentDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 9,
    borderTopWidth: GhostexStrokeWidth,
  },
  roleSwatch: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: GhostexStrokeWidth,
  },
  roleInfo: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  roleTitle: {
    fontSize: 13,
    fontWeight: '500',
  },
  roleAbout: {
    fontSize: 11,
    lineHeight: 14,
  },
  roleInput: {
    width: 108,
    minHeight: 34,
    paddingHorizontal: 8,
    borderRadius: GhostexRadii.row,
    borderWidth: GhostexStrokeWidth,
    fontFamily: 'monospace',
    fontSize: 12,
  },
  roleClearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleClearText: {
    fontSize: 15,
    lineHeight: 17,
    fontWeight: '600',
  },
  moreToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingBottom: 2,
    borderTopWidth: GhostexStrokeWidth,
  },
  clearAllBtn: {
    borderRadius: GhostexRadii.row,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    marginTop: 2,
  },
  clearAllText: {
    fontSize: 13,
    fontWeight: '500',
  },
  resetRow: {
    justifyContent: 'center',
    marginTop: 8,
  },
  resetRowText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
