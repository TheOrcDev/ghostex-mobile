/**
 * Displays and windows picker: grabber bottom sheet in portrait and left-side floating panel
 * in landscape (`ViewerSheet` with `side="left"`).
 *
 * Fetches fresh small thumbnails for each display and non-protected live window when opened,
 * showing a spinner per tile until its picture arrives. Displays windows in the computer's
 * front-to-back order with the app name clearly under each window title.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import type { MachineConnectionTarget } from '../machines/credentials';
import { GhostexStrokeWidth } from '../theme/palette';
import type { Appearance } from '../theme/useAppearance';
import type { RemoteScreenDisplay, RemoteScreenDisplays } from './api';
import { fetchRemoteScreenSnapshot, THUMBNAIL_SNAPSHOT_MAX_PIXELS, type RemoteScreenWindowItem } from './snapshotApi';
import { SnapshotCopy } from './snapshotCopy';
import {
  DeckButton,
  RemoteScreenIcon,
  SegmentedControl,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  ViewerSheet,
  viewerFg55,
  viewerFg74,
} from './ui';

export type PickerTab = 'displays' | 'windows';

export type WindowPickerSheetProps = {
  visible: boolean;
  onClose: () => void;
  machine: MachineConnectionTarget | null;
  displays: RemoteScreenDisplays;
  windows: readonly RemoteScreenWindowItem[];
  loading?: boolean;
  windowsError?: string | null;
  onRetryWindows?: () => void;
  currentScope: 'window' | 'display';
  activeWindowId?: number | null;
  activeDisplayId?: number | null;
  initialTab?: PickerTab;
  /** A computer on 14.1.0 or older: it can switch displays but has no windows and no pictures. */
  displaysOnly?: boolean;
  onSelectWindow: (win: RemoteScreenWindowItem) => void;
  onSelectDisplay: (display: RemoteScreenDisplay, displayTitle: string) => void;
};

const THUMBNAILS_AT_ONCE = 3;

type ThumbState = { loading: boolean; uri: string | null };

function splitDisplayLabel(display: RemoteScreenDisplay, index: number): { title: string; detail: string | null } {
  const raw = display.name.trim();
  if (raw.length === 0) {
    return { title: SnapshotCopy.displayFallbackName(index), detail: null };
  }
  const sep = raw.indexOf(' · ');
  if (sep > 0) {
    return { title: raw.slice(0, sep).trim(), detail: raw.slice(sep + 3).trim() };
  }
  return { title: raw, detail: null };
}

function appBadgeColor(appName: string): string {
  const lower = appName.toLowerCase();
  if (lower.includes('safari')) return '#2563EB';
  if (lower.includes('finder')) return '#38BDF8';
  if (lower.includes('ghostex')) return '#60A5FA';
  if (lower.includes('messages')) return '#22C55E';
  if (lower.includes('textedit') || lower.includes('notes')) return '#94A3B8';
  return '#64748B';
}

function AppBadge({ appName, muted }: { appName: string; muted: boolean }) {
  const initial = (appName.trim().charAt(0) || '?').toUpperCase();
  return (
    <View style={[badgeStyles.tile, { backgroundColor: appBadgeColor(appName), opacity: muted ? 0.5 : 1 }]}>
      <Text style={badgeStyles.letter} maxFontSizeMultiplier={1.2}>
        {initial}
      </Text>
    </View>
  );
}

const badgeStyles = StyleSheet.create({
  tile: {
    width: 18,
    height: 18,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 13,
  },
});

export default function WindowPickerSheet({
  visible,
  onClose,
  machine,
  displays,
  windows,
  loading = false,
  windowsError = null,
  onRetryWindows,
  currentScope,
  activeWindowId,
  activeDisplayId,
  initialTab,
  displaysOnly = false,
  onSelectWindow,
  onSelectDisplay,
}: WindowPickerSheetProps) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg55 = viewerFg55(appearance);

  const [chosenTab, setTab] = useState<PickerTab>(
    () => initialTab ?? (currentScope === 'window' ? 'windows' : 'displays'),
  );
  const [thumbs, setThumbs] = useState<Record<string, ThumbState>>({});
  const tab: PickerTab = displaysOnly ? 'displays' : chosenTab;
  const openRunRef = useRef(0);
  const machineRef = useRef(machine);
  machineRef.current = machine;
  /** Pictures this opening already has, so a refreshed list doesn't ask for them again. */
  const loadedThumbsRef = useRef(new Set<string>());

  useEffect(() => {
    if (visible) {
      setTab(initialTab ?? (currentScope === 'window' ? 'windows' : 'displays'));
    } else {
      openRunRef.current += 1;
      loadedThumbsRef.current.clear();
      setThumbs({});
    }
  }, [visible, initialTab, currentScope]);

  const machineId = machine?.id ?? null;
  const thumbKeys = (
    tab === 'displays'
      ? displays.available.map((disp) => `d:${disp.id}`)
      : windows.filter((win) => !win.protected && win.onScreen).map((win) => `w:${win.id}`)
  ).join(' ');

  // Fresh small pictures each time the sheet opens, a few at a time: each one is a full capture on
  // the computer while it also streams.
  useEffect(() => {
    if (!visible || displaysOnly || machineId === null) return;
    const runId = ++openRunRef.current;
    const queue = thumbKeys.split(' ').filter((key) => key !== '' && !loadedThumbsRef.current.has(key));

    const loadNext = async (): Promise<void> => {
      while (openRunRef.current === runId) {
        const key = queue.shift();
        const target = machineRef.current;
        if (key === undefined || target === null) return;
        const id = Number(key.slice(2));
        const res = await fetchRemoteScreenSnapshot(target, {
          ...(key.startsWith('w:')
            ? { windowId: id, mode: 'windowOnly' as const }
            : { displayId: id, mode: 'fullDisplayZoom' as const }),
          maxPixels: THUMBNAIL_SNAPSHOT_MAX_PIXELS,
        });
        if (openRunRef.current !== runId) return;
        loadedThumbsRef.current.add(key);
        setThumbs((prev) => ({
          ...prev,
          [key]: { loading: false, uri: res.status === 'ok' ? `data:image/png;base64,${res.pngBase64}` : null },
        }));
      }
    };
    for (let i = 0; i < THUMBNAILS_AT_ONCE; i += 1) void loadNext();
    return () => {
      openRunRef.current += 1;
    };
  }, [visible, displaysOnly, machineId, thumbKeys]);

  const tabOptions = useMemo(
    () => [
      {
        key: 'displays' as const,
        label: SnapshotCopy.displaysTab,
        icon: (color: string) => <RemoteScreenIcon name="device-desktop" size={16} color={color} />,
      },
      {
        key: 'windows' as const,
        label: SnapshotCopy.windowsTab,
        icon: (color: string) => <RemoteScreenIcon name="app-window" size={16} color={color} />,
      },
    ],
    [],
  );

  return (
    <ViewerSheet
      testID="window-picker-sheet"
      visible={visible}
      onClose={onClose}
      title={SnapshotCopy.pickerTitle}
      side="left"
      portraitMaxHeight="82%"
      contentStyle={styles.sheetContent}
    >
      {displaysOnly ? null : (
        <SegmentedControl
          options={tabOptions}
          selected={tab}
          onSelect={setTab}
          accessibilityLabel={SnapshotCopy.pickerTitle}
          style={layout.isLandscape ? styles.segLandscape : styles.segPortrait}
        />
      )}

      {tab === 'displays' ? (
        loading && displays.available.length === 0 ? (
          <View testID="picker-displays-loading" style={styles.emptyBox}>
            <ActivityIndicator size="small" color={appearance.foreground} />
          </View>
        ) : displays.available.length === 0 ? (
          <View testID="picker-displays-empty" style={styles.emptyBox}>
            <Text style={styles.emptyText}>{SnapshotCopy.noDisplays}</Text>
          </View>
        ) : (
          <View style={[styles.grid, layout.isLandscape && styles.gridLandscape]}>
            {displays.available.map((disp, index) => {
              const { title, detail } = splitDisplayLabel(disp, index);
              const selected =
                currentScope === 'display' &&
                (activeDisplayId === disp.id || (activeDisplayId == null && displays.selected === disp.id));
              const thumb = thumbs[`d:${disp.id}`];
              return (
                <Pressable
                  key={`display-${disp.id}`}
                  testID={`picker-display-${disp.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={detail !== null ? `${title}, ${detail}` : title}
                  accessibilityState={{ selected }}
                  onPress={() => onSelectDisplay(disp, title)}
                  style={({ pressed }) => [styles.tileCol, pressed && styles.tilePressed]}
                >
                  <View style={[styles.displayThumb, selected && styles.thumbSelected]}>
                    {thumb?.uri ? (
                      <Image source={{ uri: thumb.uri }} style={styles.displayImage} resizeMode="cover" />
                    ) : !displaysOnly && thumb?.loading !== false ? (
                      <ActivityIndicator size="small" color={appearance.foreground} />
                    ) : (
                      <RemoteScreenIcon name="device-desktop" size={24} color={fg55} />
                    )}
                  </View>
                  <View style={styles.nameRow}>
                    <Text style={styles.tileName} numberOfLines={1}>
                      {title}
                    </Text>
                    {selected ? (
                      <RemoteScreenIcon name="check" size={16} color={appearance.accent} strokeWidth={2.6} />
                    ) : null}
                  </View>
                  {detail !== null ? (
                    <Text style={styles.tileDetail} numberOfLines={1}>
                      {detail}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        )
      ) : loading && windows.length === 0 ? (
        <View testID="picker-windows-loading" style={styles.emptyBox}>
          <ActivityIndicator size="small" color={appearance.foreground} />
        </View>
      ) : windowsError !== null && windows.length === 0 ? (
        <View testID="picker-windows-error" style={styles.emptyBox}>
          <Text style={styles.emptyText}>{SnapshotCopy.windowsLoadFailed}</Text>
          {onRetryWindows !== undefined ? (
            <DeckButton
              testID="picker-windows-retry"
              label={SnapshotCopy.tryAgain}
              variant="neutral"
              radius={12}
              onPress={onRetryWindows}
              style={styles.retryButton}
            />
          ) : null}
        </View>
      ) : windows.length === 0 ? (
        <View testID="picker-windows-empty" style={styles.emptyBox}>
          <Text style={styles.emptyText}>{SnapshotCopy.noWindows}</Text>
        </View>
      ) : (
        <View style={[styles.grid, layout.isLandscape && styles.gridLandscape]}>
          {windows.map((win) => {
            const disabled = win.protected || !win.onScreen;
            const selected = currentScope === 'window' && activeWindowId === win.id;
            const label =
              win.title.trim().length > 0 ? win.title : win.appName || SnapshotCopy.windowFallbackName(win.id);
            const appSubtitle =
              win.appName.trim().length > 0 && win.appName.trim().toLowerCase() !== label.trim().toLowerCase()
                ? win.appName.trim()
                : null;
            const thumb = thumbs[`w:${win.id}`];
            return (
              <Pressable
                key={`window-${win.id}`}
                testID={`picker-window-${win.id}`}
                accessibilityRole="button"
                accessibilityLabel={
                  win.protected
                    ? `${label}, ${SnapshotCopy.hiddenByApp}`
                    : !win.onScreen
                      ? `${label}, ${SnapshotCopy.minimised}`
                      : `${label}, ${win.appName}`
                }
                accessibilityState={{ disabled, selected }}
                disabled={disabled}
                onPress={() => onSelectWindow(win)}
                style={({ pressed }) => [styles.tileCol, pressed && !disabled && styles.tilePressed]}
              >
                <View
                  style={[
                    styles.windowThumb,
                    disabled ? styles.windowThumbDisabled : styles.windowThumbLive,
                    selected && styles.thumbSelected,
                  ]}
                >
                  {win.protected ? (
                    <View style={styles.placeholderBox}>
                      <RemoteScreenIcon name="lock" size={24} color={fg55} strokeWidth={1.6} />
                      <Text style={styles.placeholderLabel}>{SnapshotCopy.hiddenByApp}</Text>
                    </View>
                  ) : !win.onScreen ? (
                    <View style={styles.placeholderBox}>
                      <RemoteScreenIcon name="app-window" size={24} color={fg55} strokeWidth={1.6} />
                      <Text style={styles.placeholderLabel}>{SnapshotCopy.minimised}</Text>
                    </View>
                  ) : thumb?.uri ? (
                    <Image source={{ uri: thumb.uri }} style={styles.windowImage} resizeMode="contain" />
                  ) : thumb?.loading !== false ? (
                    <ActivityIndicator size="small" color={appearance.foreground} />
                  ) : (
                    <RemoteScreenIcon name="app-window" size={24} color={fg55} strokeWidth={1.6} />
                  )}
                </View>
                <View style={styles.nameRow}>
                  <AppBadge appName={win.appName || label} muted={disabled} />
                  <Text style={[styles.tileName, disabled && { color: fg55 }]} numberOfLines={1} ellipsizeMode="tail">
                    {label}
                  </Text>
                  {selected ? (
                    <RemoteScreenIcon name="check" size={16} color={appearance.accent} strokeWidth={2.6} />
                  ) : null}
                </View>
                {appSubtitle !== null ? (
                  <Text
                    style={[styles.tileDetail, styles.windowAppSubtitle, disabled && { color: fg55 }]}
                    numberOfLines={1}
                  >
                    {appSubtitle}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}
    </ViewerSheet>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);
  return StyleSheet.create({
    sheetContent: {
      paddingBottom: 10,
    },
    segPortrait: {
      marginBottom: 14,
    },
    segLandscape: {
      marginBottom: 11,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      rowGap: 14,
    },
    gridLandscape: {
      rowGap: 11,
    },
    tileCol: {
      width: '48%',
    },
    tilePressed: {
      opacity: 0.78,
    },
    displayThumb: {
      width: '100%',
      aspectRatio: 1728 / 1117,
      borderRadius: 10,
      overflow: 'hidden',
      backgroundColor: '#000000',
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    displayImage: {
      width: '100%',
      height: '100%',
    },
    windowThumb: {
      width: '100%',
      aspectRatio: 1 / 0.62,
      borderRadius: 10,
      overflow: 'hidden',
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 8,
    },
    windowThumbLive: {
      backgroundColor: '#1C1F24',
    },
    windowThumbDisabled: {
      backgroundColor: '#0B0D10',
    },
    windowImage: {
      width: '100%',
      height: '100%',
      borderRadius: 5,
    },
    thumbSelected: {
      borderWidth: 2,
      borderColor: appearance.accent,
    },
    placeholderBox: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 6,
    },
    placeholderLabel: {
      color: fg55,
      fontSize: 12,
      lineHeight: 16,
      textAlign: 'center',
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 8,
    },
    tileName: {
      flexShrink: 1,
      color: appearance.foreground,
      fontSize: 13.5,
      lineHeight: 17,
      fontWeight: '600',
    },
    tileDetail: {
      color: fg74,
      fontSize: 12,
      lineHeight: 16,
      marginTop: 1,
    },
    windowAppSubtitle: {
      paddingLeft: 24,
    },
    emptyBox: {
      minHeight: 120,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
      gap: 12,
    },
    emptyText: {
      color: fg74,
      fontSize: 13.5,
      lineHeight: 19,
      textAlign: 'center',
    },
    retryButton: {
      paddingHorizontal: 20,
      minHeight: 44,
    },
  });
};
