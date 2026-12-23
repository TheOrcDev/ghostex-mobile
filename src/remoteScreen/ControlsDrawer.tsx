/**
 * Controls bottom sheet / right side panel
 * .
 * Tiles match the computer's OS (`screen_keys.rs`): Switch app/window, Spotlight/Start/Super,
 * Mission Control/Show desktop (omitted on Linux), and Screenshot. Rows list View only, Files
 * (omitted when the computer does not share files), Clipboard, Close/quit/lock, Session settings,
 * and Gestures. Sound, Fit, Displays, and End stay in the header / rails and are never repeated here.
 */

import { useMemo } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { SwitchRow } from '../components/common/SwitchRow';
import { RemoteScreenCopy } from '../copy';
import type { Appearance } from '../theme/useAppearance';
import type { RemoteHostOs } from './hostBridge';
import { XK, charKeysym } from './keyboard';
import {
  ListRow,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  SectionList,
  ViewerSheet,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerActiveFill,
  type RemoteScreenIconName,
} from './ui';

type TileItem =
  | { id: string; icon: RemoteScreenIconName; label: string; keys: readonly number[]; kind: 'keys' }
  | { id: string; icon: RemoteScreenIconName; label: string; kind: 'screenshot' };

function tilesForOs(os: RemoteHostOs): TileItem[] {
  if (os === 'windows') {
    return [
      { id: 'switch', icon: 'carousel-horizontal', label: RemoteScreenCopy.controls.switchWindow, keys: [XK.AltL, XK.Tab], kind: 'keys' },
      { id: 'start', icon: 'search', label: RemoteScreenCopy.controls.startMenu, keys: [XK.SuperL], kind: 'keys' },
      { id: 'desktop', icon: 'layout-grid', label: RemoteScreenCopy.controls.showDesktop, keys: [XK.SuperL, charKeysym('d')], kind: 'keys' },
      { id: 'screenshot', icon: 'camera', label: RemoteScreenCopy.controls.screenshot, kind: 'screenshot' },
    ];
  }
  if (os === 'linux') {
    return [
      { id: 'switch', icon: 'carousel-horizontal', label: RemoteScreenCopy.controls.switchWindow, keys: [XK.AltL, XK.Tab], kind: 'keys' },
      { id: 'super', icon: 'search', label: RemoteScreenCopy.controls.superKey, keys: [XK.SuperL], kind: 'keys' },
      { id: 'screenshot', icon: 'camera', label: RemoteScreenCopy.controls.screenshot, kind: 'screenshot' },
    ];
  }
  // macOS (and default when unknown)
  return [
    { id: 'switch', icon: 'carousel-horizontal', label: RemoteScreenCopy.controls.switchApp, keys: [XK.SuperL, XK.Tab], kind: 'keys' },
    { id: 'spotlight', icon: 'search', label: RemoteScreenCopy.controls.spotlight, keys: [XK.SuperL, XK.Space], kind: 'keys' },
    { id: 'mission', icon: 'layout-grid', label: RemoteScreenCopy.controls.missionControl, keys: [XK.ControlL, XK.Up], kind: 'keys' },
    { id: 'screenshot', icon: 'camera', label: RemoteScreenCopy.controls.screenshot, kind: 'screenshot' },
  ];
}

export type ControlsDrawerProps = {
  visible: boolean;
  hostOs: RemoteHostOs;
  viewOnly: boolean;
  hostReadOnly: boolean;
  filesOffered: boolean;
  transfersActive?: boolean;
  onClose: () => void;
  onSendKeys: (keys: readonly number[]) => void;
  onOpenScreenshot: () => void;
  onToggleViewOnly: (on: boolean) => void;
  onOpenFiles?: () => void;
  onOpenClipboard?: () => void;
  onOpenActions: () => void;
  onOpenSettings: () => void;
  onOpenGestures: () => void;
};

export default function ControlsDrawer({
  visible,
  hostOs,
  viewOnly,
  hostReadOnly,
  filesOffered,
  transfersActive = false,
  onClose,
  onSendKeys,
  onOpenScreenshot,
  onToggleViewOnly,
  onOpenFiles,
  onOpenClipboard,
  onOpenActions,
  onOpenSettings,
  onOpenGestures,
}: ControlsDrawerProps) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const tiles = useMemo(() => tilesForOs(hostOs), [hostOs]);

  const handleTilePress = (tile: TileItem) => {
    if (tile.kind === 'screenshot') {
      onOpenScreenshot();
      return;
    }
    if (viewOnly) return;
    onSendKeys(tile.keys);
    onClose();
  };

  const tilesRow = (
    <View style={styles.tilesRow}>
      {tiles.map((tile) => {
        const disabled = tile.kind === 'keys' && viewOnly;
        return (
          <Pressable
            key={tile.id}
            testID={`controls-tile-${tile.id}`}
            accessibilityRole="button"
            accessibilityLabel={tile.label}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => handleTilePress(tile)}
            style={({ pressed }) => [
              styles.tile,
              layout.isLandscape && styles.tileLandscape,
              pressed && styles.tilePressed,
              disabled && styles.disabled,
            ]}
          >
            <RemoteScreenIcon
              name={tile.icon}
              size={tile.id === 'switch' ? 22 : 21}
              color={appearance.foreground}
            />
            <Text
              style={[styles.tileLabel, layout.isLandscape && styles.tileLabelLandscape]}
              numberOfLines={tile.label.includes(' ') ? 2 : 1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              maxFontSizeMultiplier={1.2}
            >
              {tile.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  if (layout.isLandscape) {
    type GridAction = {
      key: string;
      icon: RemoteScreenIconName;
      label: string;
      active?: boolean;
      disabled?: boolean;
      badge?: boolean;
      onPress: () => void;
    };
    const actions: GridAction[] = [
      {
        key: 'viewOnly',
        icon: 'eye',
        label: RemoteScreenCopy.controls.viewOnly,
        active: viewOnly,
        disabled: hostReadOnly,
        onPress: () => onToggleViewOnly(!viewOnly),
      },
      ...(filesOffered
        ? [
            {
              key: 'files',
              icon: 'folder' as const,
              label: RemoteScreenCopy.controls.files,
              badge: transfersActive,
              onPress: () => onOpenFiles?.(),
            },
          ]
        : []),
      {
        key: 'clipboard',
        icon: 'clipboard',
        label: RemoteScreenCopy.controls.clipboard,
        onPress: () => onOpenClipboard?.(),
      },
      {
        key: 'actions',
        icon: 'power',
        label: RemoteScreenCopy.controls.quitOrLockShort,
        disabled: viewOnly,
        onPress: onOpenActions,
      },
      {
        key: 'settings',
        icon: 'settings',
        label: RemoteScreenCopy.controls.settingsShort,
        onPress: onOpenSettings,
      },
      {
        key: 'gestures',
        icon: 'hand-finger',
        label: RemoteScreenCopy.controls.gestures,
        onPress: onOpenGestures,
      },
    ];

    return (
      <ViewerSheet
        visible={visible}
        onClose={onClose}
        title={RemoteScreenCopy.controls.title}
        testID="controls-sheet"
      >
        {tilesRow}
        <View style={styles.landGrid}>
          {actions.map((item) => (
            <Pressable
              key={item.key}
              testID={`controls-row-${item.key}`}
              accessibilityRole={item.key === 'viewOnly' ? 'switch' : 'button'}
              accessibilityLabel={item.label}
              accessibilityState={{
                disabled: item.disabled === true,
                checked: item.key === 'viewOnly' ? item.active : undefined,
              }}
              disabled={item.disabled === true}
              onPress={item.onPress}
              style={({ pressed }) => [
                styles.landButton,
                item.active === true && styles.landButtonActive,
                pressed && styles.tilePressed,
                item.disabled === true && styles.disabled,
              ]}
            >
              <RemoteScreenIcon
                name={item.icon}
                size={19}
                color={item.active === true ? REMOTE_SCREEN_COLORS.white : appearance.foreground}
              />
              <Text
                style={[styles.landButtonLabel, item.active === true && { color: REMOTE_SCREEN_COLORS.white }]}
                numberOfLines={1}
                maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
              >
                {item.label}
              </Text>
              {item.badge === true ? (
                <View style={[styles.badgeDot, { backgroundColor: appearance.accent }]} />
              ) : null}
            </Pressable>
          ))}
        </View>
      </ViewerSheet>
    );
  }

  return (
    <ViewerSheet
      visible={visible}
      onClose={onClose}
      title={RemoteScreenCopy.controls.title}
      testID="controls-sheet"
    >
      {tilesRow}
      <SectionList style={styles.portraitList}>
        <SwitchRow
          value={viewOnly}
          onValueChange={onToggleViewOnly}
          disabled={hostReadOnly}
          label={RemoteScreenCopy.controls.viewOnly}
          style={styles.switchRow}
        >
          <RemoteScreenIcon name="eye" size={20} color={appearance.foreground} />
          <Text style={styles.switchLabel}>{RemoteScreenCopy.controls.viewOnly}</Text>
          <Switch
            value={viewOnly}
            disabled={hostReadOnly}
            onValueChange={onToggleViewOnly}
            trackColor={{ false: appearance.control, true: appearance.accent }}
            thumbColor={REMOTE_SCREEN_COLORS.white}
          />
        </SwitchRow>

        {filesOffered ? (
          <ListRow
            testID="controls-row-files"
            icon="folder"
            title={RemoteScreenCopy.controls.files}
            right={
              transfersActive ? <View style={[styles.badgeDot, { backgroundColor: appearance.accent }]} /> : undefined
            }
            chevron
            onPress={() => onOpenFiles?.()}
          />
        ) : null}

        <ListRow
          testID="controls-row-clipboard"
          icon="clipboard"
          title={RemoteScreenCopy.controls.clipboard}
          chevron
          onPress={() => onOpenClipboard?.()}
        />

        <ListRow
          testID="controls-row-actions"
          icon="power"
          title={RemoteScreenCopy.controls.closeQuitOrLock}
          disabled={viewOnly}
          chevron
          onPress={onOpenActions}
        />

        <ListRow
          testID="controls-row-settings"
          icon="settings"
          title={RemoteScreenCopy.controls.sessionSettings}
          chevron
          onPress={onOpenSettings}
        />

        <ListRow
          testID="controls-row-gestures"
          icon="hand-finger"
          title={RemoteScreenCopy.controls.gestures}
          chevron
          onPress={onOpenGestures}
        />
      </SectionList>
    </ViewerSheet>
  );
}

const createStyles = (appearance: Appearance) => {
  const activeFill = viewerActiveFill(appearance);
  return StyleSheet.create({
    tilesRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 10,
    },
    tile: {
      flex: 1,
      height: 78,
      borderRadius: 14,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'flex-start',
      paddingTop: 14,
      paddingHorizontal: 4,
      gap: 7,
    },
    tileLandscape: {
      height: 76,
      paddingTop: 13,
      paddingHorizontal: 2,
    },
    tilePressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    tileLabel: {
      color: appearance.foreground,
      fontSize: 12,
      lineHeight: 15,
      fontWeight: '500',
      textAlign: 'center',
    },
    tileLabelLandscape: {
      fontSize: 11.5,
      letterSpacing: -0.2,
    },
    portraitList: {
      marginBottom: 0,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 50,
      paddingVertical: 8,
      paddingHorizontal: 14,
    },
    switchLabel: {
      flex: 1,
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '500',
    },
    landGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    landButton: {
      width: '48.5%',
      height: 48,
      borderRadius: 12,
      backgroundColor: appearance.neutralFill,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      gap: 10,
    },
    landButtonActive: {
      backgroundColor: activeFill,
      borderWidth: 1,
      borderColor: appearance.accent,
    },
    landButtonLabel: {
      flex: 1,
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '500',
    },
    badgeDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    disabled: {
      opacity: 0.4,
    },
  });
};
