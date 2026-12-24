/**
 * Web preview step 1: enter an address or choose a listening port.
 *
 * Two ways in, both first class. The address field is what the user already knows
 * ("my app runs on 3000") and never depends on the computer answering, while
 * the list below it is discovery for everything else, read from
 * `ghostex ports --json`. A failed listing therefore reports itself and leaves
 * the field working, rather than blocking the screen.
 *
 * The same start (`WebPreviewPortsView`) opens a browser pane on the iPhone Duo (`src/panes/BrowserPane.tsx`), where
 * the page then opens in the pane instead of a screen of its own. There the whole start (its address field, buttons
 * and port rows) keeps off a book fold.
 */

import { useAppearance } from '../theme/useAppearance';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PortSections } from './web-preview/PortSections';
import { SharedNow } from './web-preview/SharedNow';
import { CountBadge } from '../components/common/CountBadge';
import { NoticeCard } from '../components/common/NoticeCard';
import KeyboardAwareScrollView from '../components/common/keyboard/KeyboardAwareScrollView';
import { NO_BAR_INSETS } from '../components/common/verticalBar/layout';
import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import { WebPreviewCopy } from '../copy';
import { machineDisplayLabel, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import type { PaneBarInset } from '../panes/geometry';

import { fetchRemotePorts, type RemoteListeningPort } from '../webPreview/ports';
import { useWebPreviewStore } from '../webPreview/store';
import { parseAddressInput } from '../webPreview/urls';
import { webPreviewTargetForUrl } from '../webPreview/routing';
import { refreshMachineShares, useMachineShares, useShareLinksSupported } from '../sharing/api';
import { ShareLinkSheet, type ShareSheetTarget } from '../sharing/ShareLinkSheet';
import { useWebPreviewStyles } from './web-preview/styles';
import { Masked } from '../broadcast/Masked';

type Props = NativeStackScreenProps<RootStackParamList, 'WebPreviewPorts'>;

type ListingState =
  { kind: 'loading' } | { kind: 'loaded'; ports: RemoteListeningPort[] } | { kind: 'failed'; message: string };

/**
 * CDXC:Browser 2026-09-12 DECISION:
 * User: allow typing an address immediately on the mobile browser list and editing it while browsing.
 */
export default function WebPreviewPortsScreen({ navigation, route }: Props) {
  const open = useCallback(
    (page: RootStackParamList['WebPreview']) => navigation.navigate('WebPreview', page),
    [navigation],
  );
  return <WebPreviewPortsView machineId={route.params.machineId} inPane={false} onOpen={open} />;
}

export type WebPreviewPortsViewProps = {
  machineId: string;
  /** In a browser pane: no home indicator edge, no side bar to keep clear of. */
  inPane: boolean;
  /** In a browser pane: how far the start stays off the body's edges to keep off a book fold. */
  controlInset?: PaneBarInset;
  /** A port or an address was chosen: the page to open. */
  onOpen: (page: RootStackParamList['WebPreview']) => void;
};

/** The screen keeps its content above the home indicator; a pane's body has no such edge, but may have a fold. */
function Frame({
  inPane,
  controlInset,
  children,
}: {
  inPane: boolean;
  controlInset: PaneBarInset | undefined;
  children: ReactNode;
}) {
  const styles = useWebPreviewStyles();
  return inPane ? (
    <View
      style={[
        styles.screen,
        controlInset !== undefined && { paddingLeft: controlInset.left, paddingRight: controlInset.right },
      ]}
    >
      {children}
    </View>
  ) : (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      {children}
    </SafeAreaView>
  );
}

export function WebPreviewPortsView({ machineId, inPane, controlInset, onOpen }: WebPreviewPortsViewProps) {
  const appearance = useAppearance();
  const styles = useWebPreviewStyles();
  const machine = useMachinesStore((state) => state.machines.find((candidate) => candidate.id === machineId));
  const hydrateWebPreview = useWebPreviewStore((state) => state.hydrate);
  const rememberedPort = useWebPreviewStore((state) => state.lastPortByMachine[machineId]);

  const [addressText, setAddressText] = useState(rememberedPort === undefined ? '' : String(rememberedPort));
  const [addressError, setAddressError] = useState<string | null>(null);
  const [listing, setListing] = useState<ListingState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<ShareSheetTarget | null>(null);
  const canShare = useShareLinksSupported(machine);
  const { ports: sharedPorts, shares } = useMachineShares(machineId);
  const listingRequestRef = useRef(0);

  /*
   * The machine record is rebuilt on every inventory poll, so reading it through
   * a ref keeps the listing from re-running every few seconds. Only the machine
   * id decides which machine is listed, and that is fixed for this screen.
   */
  const machineRef = useRef(machine);
  machineRef.current = machine;

  const loadPorts = useCallback(async (isRefresh: boolean): Promise<void> => {
    const request = ++listingRequestRef.current;
    const isCurrent = () => listingRequestRef.current === request;
    setDetailsError(null);
    setInspecting(false);
    const target = machineRef.current;
    if (target === undefined) {
      setListing({ kind: 'failed', message: WebPreviewCopy.machineMissing });
      return;
    }
    if (isRefresh) setRefreshing(true);
    else setListing({ kind: 'loading' });
    try {
      const ports = await fetchRemotePorts(target);
      if (!isCurrent()) return;
      setListing({ kind: 'loaded', ports });
      setRefreshing(false);
      if (ports.length > 0) {
        setInspecting(true);
        try {
          const enriched = await fetchRemotePorts(target, true);
          if (isCurrent()) setListing({ kind: 'loaded', ports: enriched });
        } catch {
          if (isCurrent())
            setDetailsError('Could not read page details. You can still open a port or refresh to try again.');
        } finally {
          if (isCurrent()) setInspecting(false);
        }
      }
    } catch (error) {
      if (!isCurrent()) return;
      setListing({
        kind: 'failed',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (isCurrent()) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadPorts(false);
    return () => {
      listingRequestRef.current += 1;
    };
  }, [loadPorts]);

  // What the computer shares, for Shared now and the ports' Shared pills.
  const loadShares = useCallback(() => {
    if (machineRef.current !== undefined) void refreshMachineShares(machineRef.current);
  }, []);
  useEffect(() => {
    if (canShare) loadShares();
  }, [canShare, loadShares]);

  // Remembered ports come off disk, so the field starts empty on a cold start
  // and is filled in once the store has read them.
  useEffect(() => {
    void hydrateWebPreview();
  }, [hydrateWebPreview]);

  /*
   * Only prefill an untouched field: a port the user has already typed over is
   * what they want to open, not the one they opened last time.
   */
  const prefilledRef = useRef(false);
  useEffect(() => {
    if (prefilledRef.current || rememberedPort === undefined) return;
    prefilledRef.current = true;
    setAddressText((current) => (current.length === 0 ? String(rememberedPort) : current));
  }, [rememberedPort]);

  const openPort = useCallback(
    (entry: RemoteListeningPort): void => {
      onOpen({ machineId, remotePort: entry.port, scheme: entry.web?.scheme ?? 'http' });
    },
    [machineId, onOpen],
  );

  const submitAddress = useCallback((): void => {
    const url = parseAddressInput(addressText);
    if (url === null) {
      setAddressError(WebPreviewCopy.invalidAddress);
      return;
    }
    setAddressError(null);
    const target = webPreviewTargetForUrl(url);
    onOpen(target === null ? { machineId, url } : { machineId, ...target });
  }, [machineId, onOpen, addressText]);

  const addressValid = parseAddressInput(addressText) !== null;
  const listedPorts = listing.kind === 'loaded' ? listing.ports : [];
  // The list reaches under the iPhone Duo's side bar, its content keeps clear of it.
  const pickerEdges = useScrollToBarEdges(styles.pickerContent, inPane ? NO_BAR_INSETS : null);

  // A machine deleted while this screen was open has nothing left to preview.
  if (machine === undefined) {
    return (
      <Frame inPane={inPane} controlInset={controlInset}>
        <View style={styles.stateSurface}>
          <Text style={styles.stateBody}>{WebPreviewCopy.machineMissing}</Text>
        </View>
      </Frame>
    );
  }

  return (
    <Frame inPane={inPane} controlInset={controlInset}>
      <KeyboardAwareScrollView
        style={pickerEdges.scroll}
        contentContainerStyle={[styles.pickerContent, pickerEdges.content]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void loadPorts(true);
              loadShares();
            }}
            tintColor={appearance.muted}
            colors={[appearance.accent]}
            progressBackgroundColor={appearance.card}
          />
        }
      >
        <Text style={styles.intro}>
          <Masked text={WebPreviewCopy.pickerIntro(machineDisplayLabel(machine))} />
        </Text>

        <Text style={styles.sectionTitle}>{WebPreviewCopy.manualSection}</Text>
        <View style={styles.portEntryRow}>
          <TextInput
            keyboardAppearance={appearance.light ? 'light' : 'dark'}
            style={styles.portInput}
            value={addressText}
            onChangeText={(value) => {
              prefilledRef.current = true;
              setAddressText(value);
              setAddressError(null);
            }}
            onSubmitEditing={submitAddress}
            placeholder={WebPreviewCopy.manualPlaceholder}
            placeholderTextColor={appearance.muted}
            keyboardType="url"
            selectTextOnFocus
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            returnKeyType="go"
            submitBehavior="blurAndSubmit"
            accessibilityLabel={WebPreviewCopy.manualSection}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !addressValid }}
            disabled={!addressValid}
            onPress={submitAddress}
            style={[styles.openButton, !addressValid && styles.openButtonDisabled]}
          >
            <Text style={styles.openButtonLabel}>{WebPreviewCopy.openButton}</Text>
          </Pressable>
        </View>
        {addressError === null ? (
          <Text style={styles.hint}>{WebPreviewCopy.manualHint}</Text>
        ) : (
          <View accessibilityRole="alert" style={styles.errorBanner}>
            <Text style={styles.errorBannerBody}>
              <Masked text={addressError} />
            </Text>
          </View>
        )}

        {canShare && shares.length > 0 ? (
          <SharedNow machine={machine} shares={shares} onManage={setShareTarget} />
        ) : null}

        <View style={styles.sectionHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
            <Text style={styles.sectionHeaderTitle}>{WebPreviewCopy.listeningSection}</Text>
            {listedPorts.length > 0 ? <CountBadge count={listedPorts.length} /> : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={WebPreviewCopy.refreshButton}
            onPress={() => void loadPorts(true)}
            style={({ pressed }) => [styles.pillButton, pressed && styles.pillButtonPressed]}
          >
            <Text style={styles.pillButtonLabel}>{WebPreviewCopy.refreshButton}</Text>
          </Pressable>
        </View>

        {listing.kind === 'loading' ? (
          <View style={styles.pendingRow}>
            <ActivityIndicator size="small" color={appearance.accent} />
            <Text style={styles.pendingLabel}>{WebPreviewCopy.listeningLoading}</Text>
          </View>
        ) : null}

        {listing.kind === 'failed' ? (
          <NoticeCard
            tone="error"
            title={WebPreviewCopy.listeningFailedTitle}
            detail={`${listing.message} ${WebPreviewCopy.listeningFailedHint}`}
            action={{ label: WebPreviewCopy.tryAgain, onPress: () => void loadPorts(true) }}
          />
        ) : null}

        {listing.kind === 'loaded' && listedPorts.length === 0 ? (
          <NoticeCard
            icon="world"
            title={WebPreviewCopy.listeningEmptyTitle}
            detail={WebPreviewCopy.listeningEmpty}
            action={{ label: WebPreviewCopy.refreshButton, onPress: () => void loadPorts(true) }}
          />
        ) : null}

        {inspecting ? (
          <View style={styles.pendingRow}>
            <ActivityIndicator size="small" color={appearance.accent} />
            <Text style={styles.pendingLabel}>Reading page titles and icons…</Text>
          </View>
        ) : null}
        {detailsError ? (
          <Text style={styles.hint}>
            <Masked text={detailsError} />
          </Text>
        ) : null}
        {listedPorts.length > 0 ? (
          <PortSections
            ports={listedPorts}
            onOpen={openPort}
            canShare={canShare}
            sharedPorts={sharedPorts}
            onShare={(entry, title) => {
              if (machine) void refreshMachineShares(machine);
              setShareTarget({ kind: 'port', port: entry.port, title });
            }}
          />
        ) : null}
      </KeyboardAwareScrollView>
      {canShare ? (
        <ShareLinkSheet
          visible={shareTarget !== null}
          machine={machine}
          target={shareTarget}
          onClose={() => setShareTarget(null)}
        />
      ) : null}
    </Frame>
  );
}
