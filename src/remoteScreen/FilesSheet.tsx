/**
 * Native Files sheet with live transfers and Send files picker.
 * Portrait: 640 pt grabber bottom sheet.
 * Landscape / wide windows: 328 pt right-side panel beside the rail.
 * Uses `filesApi.ts` directly over the stream's loopback ticket proxy so downloads, uploads,
 * progress bars, cancellation, and retries work natively on both iOS and Android without touching
 * the viewer WebView. Closing the sheet never stops a running transfer.
 */

import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ZoomSurface } from '../chat/native/cards/ImageViewer';

import Modal from '../components/common/AppModal';
import { WIDE_MAX_WIDTH } from '../components/common/dialog/DialogSheet';
import SheetBackdrop from '../components/common/SheetBackdrop';
import { RemoteScreenCopy } from '../copy';
import { FileKindIcon } from '../files/FileRows';
import { pictureFile, savePicture, sharePicture, type PictureFile } from '../files/handToPhone';
import { GhostexRadii, GhostexStrokeWidth } from '../theme/palette';
import type { Appearance } from '../theme/useAppearance';
import SessionGuard from './SessionGuard';
import {
  formatSharedFileSize,
  handDownloadedFileToPhone,
  joinSharedPath,
  listRemoteFiles,
  normalizeViewerBase,
  parentSharedPath,
  sharedFolderTitle,
  useRemoteScreenFilesStore,
  useRemoteScreenFolder,
  useRemoteScreenTransfers,
  type RemoteFilesCapabilities,
  type RemotePickedUpload,
  type RemoteSharedEntry,
  type RemoteTransfer,
} from './filesApi';
import {
  DeckButton,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  SectionList,
  ViewerDialog,
  ViewerSheet,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerFg55,
  viewerFg74,
  viewerSheetSurface,
} from './ui';

/** Refresh the open folder quietly every 3 s to pick up files appearing on the computer. */
const QUIET_REFRESH_MS = 3_000;
const DOWNLOAD_ZIP_ACTION = 'downloadZip';

export type DownloadedPicture = {
  uri: string;
  name: string;
  mediaType: string;
};

export type FilesSheetProps = {
  visible: boolean;
  onClose: () => void;
  /** Viewer ticket base URL (`http://127.0.0.1:<port>/api/remoteScreen/<ticket>/`). */
  viewerUri: string;
  /** Computer display name (`machineDisplayLabel`), or empty string when unnamed. */
  computerName: string;
  /** Capabilities advertised by the computer (`hello.files`). */
  capabilities?: Partial<RemoteFilesCapabilities> | null;
  /** Optional custom picture viewer hook; defaults to the built-in dark picture viewer. */
  onOpenPicture?: (picture: DownloadedPicture) => void;
  /** Fires whenever an inner dialog/viewer opens or closes so outer Android Back layers coordinate. */
  onSubLayerChange?: (hasSubLayer: boolean) => void;
  testID?: string;
};

export default function FilesSheet({
  visible,
  onClose,
  viewerUri,
  computerName,
  capabilities,
  onOpenPicture,
  onSubLayerChange,
  testID,
}: FilesSheetProps) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);

  const defaultDir = capabilities?.dir ?? 'Downloads';
  const canDownload = capabilities?.download !== false;
  const canUpload = capabilities?.upload !== false;

  const folder = useRemoteScreenFolder(viewerUri, defaultDir);
  const transfers = useRemoteScreenTransfers(viewerUri);
  const viewerKey = normalizeViewerBase(viewerUri).baseUrl;
  const lastUpload = useRemoteScreenFilesStore((state) =>
    viewerKey ? state.lastUploadCompletedByViewer[viewerKey] : undefined,
  );
  const setFolder = useRemoteScreenFilesStore((state) => state.setFolder);
  const startDownload = useRemoteScreenFilesStore((state) => state.startDownload);
  const startUploads = useRemoteScreenFilesStore((state) => state.startUploads);
  const cancelTransfer = useRemoteScreenFilesStore((state) => state.cancelTransfer);
  const retryTransfer = useRemoteScreenFilesStore((state) => state.retryTransfer);

  const [entries, setEntries] = useState<RemoteSharedEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendPickerOpen, setSendPickerOpen] = useState(false);
  const [zipTarget, setZipTarget] = useState<RemoteSharedEntry | null>(null);
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
  const [picturePreview, setPicturePreview] = useState<DownloadedPicture | null>(null);

  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const loadSeqRef = useRef(0);
  const loadingRef = useRef(false);
  const folderRef = useRef(folder);
  folderRef.current = folder;

  const hasSubLayer = sendPickerOpen || zipTarget !== null || notice !== null || picturePreview !== null;
  useEffect(() => {
    onSubLayerChange?.(hasSubLayer);
  }, [hasSubLayer, onSubLayerChange]);

  // Dismiss inner layers before the outer viewer Back handler closes the sheet.
  useEffect(() => {
    if (Platform.OS !== 'android' || !visible || !hasSubLayer) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (picturePreview !== null) {
        setPicturePreview(null);
        return true;
      }
      if (notice !== null) {
        setNotice(null);
        return true;
      }
      if (zipTarget !== null) {
        setZipTarget(null);
        return true;
      }
      if (sendPickerOpen) {
        setSendPickerOpen(false);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [visible, hasSubLayer, picturePreview, notice, zipTarget, sendPickerOpen]);

  const loadFolder = useCallback(
    async (targetPath: string, quiet: boolean) => {
      if (viewerUri.length === 0) return;
      // On a slow link a listing takes longer than the refresh interval: a refresh waits its turn instead of
      // throwing away the answer that is on its way.
      if (quiet && loadingRef.current) return;
      const seq = ++loadSeqRef.current;
      loadingRef.current = true;
      if (!quiet) {
        setEntries(null);
        setLoadError(null);
      }
      try {
        const listing = await listRemoteFiles(viewerUri, targetPath);
        if (seq !== loadSeqRef.current) return;
        setEntries(listing.entries);
        setLoadError(null);
        if (listing.path !== targetPath) {
          setFolder(viewerUri, listing.path);
        }
      } catch (error) {
        if (seq !== loadSeqRef.current) return;
        if (!quiet) {
          setEntries(null);
          setLoadError(error instanceof Error ? error.message : RemoteScreenCopy.filesErrors.openFolderFailed);
        }
      } finally {
        if (seq === loadSeqRef.current) loadingRef.current = false;
      }
    },
    [viewerUri, setFolder],
  );

  // Load current folder on open or navigation, and poll quietly while visible.
  useEffect(() => {
    if (!visible || viewerUri.length === 0) return;
    void loadFolder(folder, false);
    const timer = setInterval(() => {
      void loadFolder(folderRef.current, true);
    }, QUIET_REFRESH_MS);
    return () => clearInterval(timer);
  }, [visible, viewerUri, folder, loadFolder]);

  // Refresh right away when an upload finishes into the currently displayed folder.
  useEffect(() => {
    if (!visible || lastUpload === undefined) return;
    if (lastUpload.folder === folderRef.current) {
      void loadFolder(folderRef.current, true);
    }
  }, [visible, lastUpload, loadFolder]);

  // Reset transient sub-dialogs if the sheet closes.
  useEffect(() => {
    if (!visible) {
      setSendPickerOpen(false);
      setZipTarget(null);
      setNotice(null);
    }
  }, [visible]);

  const openCompletedTransfer = useCallback(
    (transfer: RemoteTransfer) => {
      void handDownloadedFileToPhone(transfer)
        .then((result) => {
          if (result.kind === 'picture') {
            if (onOpenPicture !== undefined) {
              onOpenPicture({ uri: result.uri, name: result.name, mediaType: result.mediaType });
            } else {
              setPicturePreview({ uri: result.uri, name: result.name, mediaType: result.mediaType });
            }
          }
        })
        .catch((error) => {
          const message = error instanceof Error ? error.message : String(error);
          setNotice({ title: RemoteScreenCopy.filesOpenFailedTitle, message });
        });
    },
    [onOpenPicture],
  );

  const handleOpenFolder = useCallback(
    (nextFolder: string) => {
      setFolder(viewerUri, nextFolder);
    },
    [viewerUri, setFolder],
  );

  const handleGoUp = useCallback(() => {
    if (folder.length === 0) return;
    setFolder(viewerUri, parentSharedPath(folder));
  }, [folder, viewerUri, setFolder]);

  // Opens by itself only when nothing else is on its way: two would open over each other. The rest wait with Open.
  const openIfAlone = useCallback(
    (completed: RemoteTransfer) => {
      if (!visibleRef.current || viewerKey.length === 0) return;
      const all = useRemoteScreenFilesStore.getState().transfersByViewer[viewerKey] ?? [];
      const othersRunning = all.some((t) => t.id !== completed.id && t.status === 'running');
      if (!othersRunning) openCompletedTransfer(completed);
    },
    [viewerKey, openCompletedTransfer],
  );

  const download = useCallback(
    (entry: RemoteSharedEntry) => {
      const remotePath = joinSharedPath(folder, entry.name);
      const all = useRemoteScreenFilesStore.getState().transfersByViewer[viewerKey] ?? [];
      if (all.some((t) => t.direction === 'download' && t.status === 'running' && t.remotePath === remotePath)) return;
      startDownload(viewerUri, entry, folder, { onCompleted: openIfAlone });
    },
    [folder, viewerKey, viewerUri, startDownload, openIfAlone],
  );

  const handleTapEntry = useCallback(
    (entry: RemoteSharedEntry) => {
      if (entry.dir) {
        handleOpenFolder(joinSharedPath(folder, entry.name));
        return;
      }
      if (!canDownload) return;
      download(entry);
    },
    [folder, canDownload, handleOpenFolder, download],
  );

  const handleLongPressFolder = useCallback(
    (entry: RemoteSharedEntry) => {
      if (!entry.dir || !canDownload) return;
      if (Platform.OS === 'android') {
        void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Context_Click).catch(() => undefined);
      } else {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      }
      setZipTarget(entry);
    },
    [canDownload],
  );

  const confirmDownloadFolderZip = useCallback(() => {
    if (zipTarget === null) return;
    const target = zipTarget;
    setZipTarget(null);
    download(target);
  }, [zipTarget, download]);

  const enqueuePickedUploads = useCallback(
    (picked: readonly RemotePickedUpload[]) => {
      if (picked.length === 0) return;
      startUploads(viewerUri, picked, folder);
    },
    [viewerUri, folder, startUploads],
  );

  const pickFromPhotos = useCallback(async () => {
    setSendPickerOpen(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        allowsEditing: false,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) return;
      const picked: RemotePickedUpload[] = result.assets.map((asset, index) => ({
        uri: asset.uri,
        name: resolveImagePickerName(asset, index),
        size: asset.fileSize ?? null,
        mimeType: asset.mimeType ?? null,
      }));
      enqueuePickedUploads(picked);
    } catch (error) {
      setNotice({
        title: RemoteScreenCopy.filesSendFiles,
        message: error instanceof Error ? error.message : RemoteScreenCopy.filesErrors.openPhotosFailed,
      });
    }
  }, [enqueuePickedUploads]);

  const pickFromCamera = useCallback(async () => {
    setSendPickerOpen(false);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setNotice({
          title: RemoteScreenCopy.filesCameraDeniedTitle,
          message: RemoteScreenCopy.filesCameraDeniedBody,
        });
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: false,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) return;
      const picked: RemotePickedUpload[] = result.assets.map((asset, index) => ({
        uri: asset.uri,
        name: resolveImagePickerName(asset, index),
        size: asset.fileSize ?? null,
        mimeType: asset.mimeType ?? null,
      }));
      enqueuePickedUploads(picked);
    } catch (error) {
      setNotice({
        title: RemoteScreenCopy.filesSendFiles,
        message: error instanceof Error ? error.message : RemoteScreenCopy.filesErrors.openCameraFailed,
      });
    }
  }, [enqueuePickedUploads]);

  const pickFromFiles = useCallback(async () => {
    setSendPickerOpen(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled || result.assets.length === 0) return;
      const picked: RemotePickedUpload[] = result.assets.map((asset) => ({
        uri: asset.uri,
        name: asset.name,
        size: asset.size ?? null,
        mimeType: asset.mimeType ?? null,
      }));
      enqueuePickedUploads(picked);
    } catch (error) {
      setNotice({
        title: RemoteScreenCopy.filesSendFiles,
        message: error instanceof Error ? error.message : RemoteScreenCopy.filesErrors.openFilesFailed,
      });
    }
  }, [enqueuePickedUploads]);

  const folderTitle = folder.length === 0 ? RemoteScreenCopy.filesHome : sharedFolderTitle(folder);
  const portraitHeight = Math.min(640, Math.round(layout.height * 0.78));
  const portraitBottomPad = Math.max(layout.bottomInset, 16) + 10;

  const transfersFooter =
    transfers.length > 0 ? (
      <View
        testID="remote-files-transfers"
        style={[
          styles.transfersTray,
          layout.isLandscape
            ? styles.transfersTrayLandscape
            : [styles.transfersTrayPortrait, { marginBottom: -portraitBottomPad, paddingBottom: portraitBottomPad }],
        ]}
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={transfers.length > (layout.isLandscape ? 2 : 3)}
          style={{ maxHeight: layout.isLandscape ? 112 : 168 }}
        >
          <SectionList style={styles.transfersList}>
            {transfers.map((transfer) => (
              <TransferRow
                key={transfer.id}
                transfer={transfer}
                appearance={appearance}
                fg74={fg74}
                onStop={() => cancelTransfer(viewerUri, transfer.id)}
                onOpen={() => openCompletedTransfer(transfer)}
                onRetry={() => retryTransfer(viewerUri, transfer.id, { onCompleted: openIfAlone })}
              />
            ))}
          </SectionList>
        </ScrollView>
      </View>
    ) : null;

  return (
    <>
      <ViewerSheet
        visible={visible}
        covered={hasSubLayer}
        onClose={onClose}
        scrollable={false}
        portraitHeight={portraitHeight}
        portraitMaxHeight="88%"
        footer={transfersFooter}
        contentStyle={styles.sheetBody}
        accessibilityLabel={folderTitle}
        testID={testID ?? 'remote-files-sheet'}
      >
        {/* Header: back arrow (hidden at Home), folder name, Send files CTA */}
        <View style={[styles.header, layout.isLandscape && styles.headerLandscape]}>
          {folder.length > 0 ? (
            <Pressable
              testID="remote-files-up"
              accessibilityRole="button"
              accessibilityLabel={RemoteScreenCopy.filesBack}
              hitSlop={6}
              onPress={handleGoUp}
              style={({ pressed }) => [styles.iconCircle, pressed && styles.iconCirclePressed]}
            >
              <RemoteScreenIcon name="arrow-left" size={18} color={appearance.foreground} />
            </Pressable>
          ) : null}
          <Text
            testID="remote-files-title"
            style={[styles.title, layout.isLandscape && styles.titleLandscape]}
            numberOfLines={1}
            accessibilityRole="header"
            maxFontSizeMultiplier={1.4}
          >
            {folderTitle}
          </Text>
          {canUpload ? (
            <Pressable
              testID="remote-files-send-btn"
              accessibilityRole="button"
              accessibilityLabel={RemoteScreenCopy.filesSendFiles}
              onPress={() => setSendPickerOpen(true)}
              style={({ pressed }) => [styles.sendButton, pressed && styles.sendButtonPressed]}
            >
              <RemoteScreenIcon name="upload" size={16} color={appearance.foreground} />
              <Text
                style={styles.sendButtonLabel}
                numberOfLines={1}
                maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
              >
                {RemoteScreenCopy.filesSendFiles}
              </Text>
            </Pressable>
          ) : layout.isLandscape ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={RemoteScreenCopy.close}
              hitSlop={6}
              onPress={onClose}
              style={({ pressed }) => [styles.iconCircle, pressed && styles.iconCirclePressed]}
            >
              <RemoteScreenIcon name="x" size={17} color={appearance.foreground} />
            </Pressable>
          ) : null}
        </View>

        {/* Folder contents */}
        <View style={styles.listArea}>
          {entries === null && loadError === null ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="small" color={fg74} />
              <Text style={styles.stateText}>{RemoteScreenCopy.filesOpening}</Text>
            </View>
          ) : loadError !== null ? (
            <View style={styles.centerState}>
              <Text style={styles.stateText}>{loadError}</Text>
              <DeckButton
                label={RemoteScreenCopy.tryAgain}
                radius={12}
                onPress={() => void loadFolder(folder, false)}
                style={styles.retryButton}
              />
            </View>
          ) : entries !== null && entries.length === 0 ? (
            <View style={styles.centerState}>
              <Text style={styles.stateText}>{RemoteScreenCopy.filesEmpty}</Text>
            </View>
          ) : (
            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.listScrollContent}
            >
              <View style={styles.entriesCard}>
                {(entries ?? []).map((entry, index) => (
                  <Fragment key={entry.name}>
                    {index > 0 ? <View style={styles.rowDivider} /> : null}
                    <Pressable
                      testID={`remote-file-row-${entry.name}`}
                      accessibilityRole="button"
                      accessibilityLabel={entry.dir ? entry.name : `${entry.name}, ${formatSharedFileSize(entry.size)}`}
                      accessibilityActions={
                        entry.dir && canDownload
                          ? [{ name: DOWNLOAD_ZIP_ACTION, label: RemoteScreenCopy.filesDownloadAsZip }]
                          : undefined
                      }
                      onAccessibilityAction={(event) => {
                        if (event.nativeEvent.actionName === DOWNLOAD_ZIP_ACTION) {
                          handleLongPressFolder(entry);
                        }
                      }}
                      disabled={!entry.dir && !canDownload}
                      onPress={() => handleTapEntry(entry)}
                      onLongPress={entry.dir && canDownload ? () => handleLongPressFolder(entry) : undefined}
                      delayLongPress={420}
                      style={({ pressed }) => [
                        styles.entryRow,
                        layout.isLandscape && styles.entryRowLandscape,
                        pressed && styles.rowPressed,
                      ]}
                    >
                      {entry.dir ? (
                        <RemoteScreenIcon name="folder" size={21} color={appearance.foreground} strokeWidth={1.7} />
                      ) : (
                        <FileKindIcon name={entry.name} size={21} color={fg74} />
                      )}
                      <Text style={styles.entryName} numberOfLines={1} ellipsizeMode="tail">
                        {entry.name}
                      </Text>
                      {entry.dir ? (
                        <RemoteScreenIcon name="chevron-right" size={16} color={fg55} strokeWidth={2.2} />
                      ) : (
                        <Text style={styles.entrySize} numberOfLines={1}>
                          {formatSharedFileSize(entry.size)}
                        </Text>
                      )}
                    </Pressable>
                  </Fragment>
                ))}
              </View>
            </ScrollView>
          )}
        </View>
      </ViewerSheet>

      {/* Send files source chooser */}
      <SendSourceSheet
        visible={visible && sendPickerOpen}
        folderTitle={folderTitle}
        computerName={computerName}
        onDismiss={() => setSendPickerOpen(false)}
        onPhotos={() => void pickFromPhotos()}
        onCamera={() => void pickFromCamera()}
        onFiles={() => void pickFromFiles()}
      />

      {/* Hold folder -> Download as a zip confirmation */}
      <ViewerDialog
        visible={visible && zipTarget !== null}
        onDismiss={() => setZipTarget(null)}
        icon="file-zip"
        title={zipTarget?.name ?? ''}
        message={RemoteScreenCopy.filesDownloadAsZipBody}
        actions={[
          { label: RemoteScreenCopy.filesDownloadAsZip, kind: 'primary', onPress: confirmDownloadFolderZip },
          { label: RemoteScreenCopy.filesCancel, kind: 'neutral', onPress: () => setZipTarget(null) },
        ]}
        testID="remote-files-zip-dialog"
      />

      {/* Error / permission notice */}
      <ViewerDialog
        visible={visible && notice !== null}
        onDismiss={() => setNotice(null)}
        icon="alert-circle"
        title={notice?.title ?? ''}
        message={notice?.message ?? ''}
        actions={[{ label: RemoteScreenCopy.clipboardDone, kind: 'neutral', onPress: () => setNotice(null) }]}
      />

      {/* Full-screen dark picture viewer for downloaded images */}
      {picturePreview !== null ? (
        <DownloadedPictureModal
          picture={picturePreview}
          computerName={computerName}
          onClose={() => setPicturePreview(null)}
          onError={(title, message) => {
            setPicturePreview(null);
            setNotice({ title, message });
          }}
        />
      ) : null}
    </>
  );
}

function TransferRow({
  transfer,
  appearance,
  fg74,
  onStop,
  onOpen,
  onRetry,
}: {
  transfer: RemoteTransfer;
  appearance: Appearance;
  fg74: string;
  onStop: () => void;
  onOpen: () => void;
  onRetry: () => void;
}) {
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const isRunning = transfer.status === 'running';
  const isDone = transfer.status === 'done';
  const isFailed = transfer.status === 'failed';
  const isOpenableDownload = isDone && transfer.direction === 'download';

  const statusLabel = isRunning
    ? transfer.percent !== null
      ? `${transfer.percent}%`
      : formatSharedFileSize(transfer.bytesMoved)
    : isDone
      ? transfer.direction === 'upload'
        ? RemoteScreenCopy.filesTransferSent
        : RemoteScreenCopy.filesTransferOpen
      : '';

  const fillWidthPercent = isRunning
    ? transfer.percent !== null
      ? Math.max(4, Math.min(100, transfer.percent))
      : 35
    : 0;

  const content = (
    <>
      <RemoteScreenIcon name={transfer.direction === 'upload' ? 'upload' : 'download'} size={19} color={fg74} />
      <View style={styles.transferMain}>
        <View style={styles.transferTopLine}>
          <Text style={styles.transferName} numberOfLines={1} ellipsizeMode="tail">
            {transfer.name}
          </Text>
          {statusLabel.length > 0 ? (
            <Text
              style={[styles.transferStatus, isDone ? { color: REMOTE_SCREEN_COLORS.good } : { color: fg74 }]}
              numberOfLines={1}
            >
              {statusLabel}
            </Text>
          ) : null}
        </View>
        {isRunning ? (
          <View style={styles.progressTrack}>
            <View
              style={[styles.progressFill, { width: `${fillWidthPercent}%`, backgroundColor: appearance.accent }]}
            />
          </View>
        ) : null}
        {isFailed && transfer.error !== null ? (
          <Text style={styles.transferError} numberOfLines={2}>
            {transfer.error}
          </Text>
        ) : null}
      </View>
      {isRunning ? (
        <Pressable
          testID={`remote-transfer-stop-${transfer.id}`}
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenCopy.filesTransferStop}
          hitSlop={8}
          onPress={onStop}
          style={({ pressed }) => [styles.transferActionBtn, pressed && styles.iconCirclePressed]}
        >
          <RemoteScreenIcon name="x" size={15} color={appearance.foreground} />
        </Pressable>
      ) : isFailed ? (
        <Pressable
          testID={`remote-transfer-retry-${transfer.id}`}
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenCopy.filesTransferRetry}
          hitSlop={8}
          onPress={onRetry}
          style={({ pressed }) => [styles.transferActionBtn, pressed && styles.iconCirclePressed]}
        >
          <RemoteScreenIcon name="refresh" size={15} color={appearance.foreground} />
        </Pressable>
      ) : null}
    </>
  );

  if (isOpenableDownload) {
    return (
      <Pressable
        testID={`remote-transfer-open-${transfer.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${RemoteScreenCopy.filesTransferOpen} ${transfer.name}`}
        onPress={onOpen}
        style={({ pressed }) => [styles.transferRow, pressed && styles.rowPressed]}
      >
        {content}
      </Pressable>
    );
  }

  return (
    <View testID={`remote-transfer-${transfer.id}`} style={styles.transferRow}>
      {content}
    </View>
  );
}

/** Screen: source picker dialog with Photos and videos, Camera, and Files rows. */
function SendSourceSheet({
  visible,
  folderTitle,
  computerName,
  onDismiss,
  onPhotos,
  onCamera,
  onFiles,
}: {
  visible: boolean;
  folderTitle: string;
  computerName: string;
  onDismiss: () => void;
  onPhotos: () => void;
  onCamera: () => void;
  onFiles: () => void;
}) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  if (!visible) return null;

  const wide = layout.isLandscape;
  const bottomPad = Math.max(layout.bottomInset, 16) + 8;

  return (
    <View
      testID="remote-files-send-dialog"
      style={styles.sendOverlay}
      accessibilityViewIsModal
      accessibilityLabel={RemoteScreenCopy.filesSendTo(folderTitle)}
    >
      <View style={styles.sendBackdrop} pointerEvents="none" />
      <SheetBackdrop onPress={onDismiss} hasCloseButton={false} />
      <View
        style={[
          styles.sendLayer,
          wide && styles.sendLayerWide,
          { paddingLeft: layout.leftInset + (wide ? 24 : 0), paddingRight: layout.rightInset + (wide ? 24 : 0) },
        ]}
        pointerEvents="box-none"
      >
        <View
          style={[
            styles.sendPanel,
            wide
              ? [styles.sendPanelFloating, { marginBottom: layout.bottomInset + 16 }]
              : [styles.sendPanelAttached, { paddingBottom: bottomPad }],
          ]}
        >
          <View style={styles.sendGrabber} />
          <Text style={styles.sendTitle} accessibilityRole="header">
            {RemoteScreenCopy.filesSendTo(folderTitle)}
          </Text>
          <Text style={styles.sendSubtitle}>{RemoteScreenCopy.filesSendSubtitle(computerName)}</Text>
          <View style={styles.sendRows}>
            <SendChoiceRow
              icon="photo"
              label={RemoteScreenCopy.filesSourcePhotos}
              appearance={appearance}
              onPress={onPhotos}
              testID="remote-files-source-photos"
            />
            <SendChoiceRow
              icon="camera"
              label={RemoteScreenCopy.filesSourceCamera}
              appearance={appearance}
              onPress={onCamera}
              testID="remote-files-source-camera"
            />
            <SendChoiceRow
              icon="folder"
              label={RemoteScreenCopy.filesSourceFiles}
              appearance={appearance}
              onPress={onFiles}
              testID="remote-files-source-files"
            />
          </View>
        </View>
      </View>
    </View>
  );
}

function SendChoiceRow({
  icon,
  label,
  appearance,
  onPress,
  testID,
}: {
  icon: 'photo' | 'camera' | 'folder';
  label: string;
  appearance: Appearance;
  onPress: () => void;
  testID: string;
}) {
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.sendChoiceRow, pressed && styles.sendChoiceRowPressed]}
    >
      <RemoteScreenIcon name={icon} size={20} color={appearance.foreground} />
      <Text style={styles.sendChoiceLabel}>{label}</Text>
    </Pressable>
  );
}

/**
 * Full-screen dark picture viewer for a downloaded image: pinch/pan/double-tap zoom, Save to
 * Photos (`savePicture`), Share (`sharePicture`), Copy (`Clipboard.setImageAsync`), and Close.
 */
function DownloadedPictureModal({
  picture,
  computerName,
  onClose,
  onError,
}: {
  picture: DownloadedPicture;
  computerName: string;
  onClose: () => void;
  onError: (title: string, message: string) => void;
}) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [doneMark, setDoneMark] = useState<'saved' | 'copied' | null>(null);
  const [busy, setBusy] = useState(false);

  const scale = useSharedValue(1);
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);

  const frameWidth = Math.max(120, width - 24);
  const frameHeight = Math.max(120, height - insets.top - insets.bottom - 120);
  const fitted = useMemo(() => {
    if (natural === null || natural.width <= 0 || natural.height <= 0) {
      return { width: frameWidth, height: frameHeight };
    }
    const ratio = Math.min(1, frameWidth / natural.width, frameHeight / natural.height);
    return { width: natural.width * ratio, height: natural.height * ratio };
  }, [natural, frameWidth, frameHeight]);

  const runHandAction = useCallback(
    (action: 'save' | 'share' | 'copy') => {
      if (busy) return;
      setBusy(true);
      void (async () => {
        let copy: PictureFile | null = null;
        try {
          if (action === 'copy') {
            const base64 = await new File(picture.uri).base64();
            await Clipboard.setImageAsync(base64);
            setDoneMark('copied');
            return;
          }
          copy = await pictureFile(picture.uri, picture.name);
          if (action === 'save') {
            await savePicture(copy);
            setDoneMark('saved');
          } else {
            await sharePicture(copy);
          }
        } catch (error) {
          onError(
            action === 'save'
              ? RemoteScreenCopy.filesErrors.savePictureFailed
              : action === 'share'
                ? RemoteScreenCopy.filesErrors.sharePictureFailed
                : RemoteScreenCopy.filesErrors.copyPictureFailed,
            error instanceof Error ? error.message : String(error),
          );
        } finally {
          if (copy !== null && !(action === 'share' && Platform.OS === 'android')) copy.drop();
          setBusy(false);
        }
      })();
    },
    [busy, picture, onError],
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={styles.pictureBackdrop}>
        <View
          style={[
            styles.pictureHeader,
            { top: insets.top + 8, left: Math.max(insets.left, 12), right: Math.max(insets.right, 12) },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={RemoteScreenCopy.filesPictureClose}
            onPress={onClose}
            hitSlop={6}
            style={({ pressed }) => [styles.pictureCircleBtn, pressed && styles.pictureBtnPressed]}
          >
            <RemoteScreenIcon name="x" size={20} color={appearance.foreground} />
          </Pressable>
          <Text style={styles.pictureName} numberOfLines={1} ellipsizeMode="middle">
            {picture.name}
          </Text>
          <View style={styles.pictureActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                doneMark === 'saved' ? RemoteScreenCopy.filesPictureSaved : RemoteScreenCopy.filesPictureSaveToPhotos
              }
              onPress={() => runHandAction('save')}
              hitSlop={4}
              style={({ pressed }) => [styles.pictureCircleBtn, pressed && styles.pictureBtnPressed]}
            >
              <RemoteScreenIcon
                name={doneMark === 'saved' ? 'circle-check' : 'photo-down'}
                size={19}
                color={doneMark === 'saved' ? REMOTE_SCREEN_COLORS.good : appearance.foreground}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={RemoteScreenCopy.filesPictureShare}
              onPress={() => runHandAction('share')}
              hitSlop={4}
              style={({ pressed }) => [styles.pictureCircleBtn, pressed && styles.pictureBtnPressed]}
            >
              <RemoteScreenIcon name="share-2" size={18} color={appearance.foreground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                doneMark === 'copied' ? RemoteScreenCopy.filesPictureCopied : RemoteScreenCopy.filesPictureCopy
              }
              onPress={() => runHandAction('copy')}
              hitSlop={4}
              style={({ pressed }) => [styles.pictureCircleBtn, pressed && styles.pictureBtnPressed]}
            >
              <RemoteScreenIcon
                name={doneMark === 'copied' ? 'circle-check' : 'copy'}
                size={18}
                color={doneMark === 'copied' ? REMOTE_SCREEN_COLORS.good : appearance.foreground}
              />
            </Pressable>
          </View>
        </View>
        <View style={styles.pictureStage}>
          <ZoomSurface zoom={{ scale, offsetX, offsetY }} fitted={fitted} label={picture.name} onClose={onClose}>
            <Image
              source={{ uri: picture.uri }}
              style={{ width: fitted.width, height: fitted.height }}
              resizeMode="contain"
              onLoad={(event) => {
                const { width: w, height: h } = event.nativeEvent.source;
                if (w > 0 && h > 0) setNatural({ width: w, height: h });
              }}
            />
          </ZoomSurface>
        </View>
        {/* Modal runs in its own native window above RemoteScreenScreen's SessionGuard. */}
        <SessionGuard enabled computerName={computerName} />
      </GestureHandlerRootView>
    </Modal>
  );
}

function resolveImagePickerName(asset: ImagePicker.ImagePickerAsset, index: number): string {
  if (typeof asset.fileName === 'string' && asset.fileName.trim().length > 0) {
    return asset.fileName.trim();
  }
  const tail = asset.uri.split('?')[0]?.split('/').pop()?.trim() ?? '';
  if (tail.length > 0 && tail.includes('.')) return tail;
  const isVideo = asset.type === 'video' || asset.mimeType?.startsWith('video/') === true;
  const ext = isVideo ? 'mov' : 'jpg';
  return `${isVideo ? 'video' : 'photo'}-${index + 1}.${ext}`;
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  return StyleSheet.create({
    sheetBody: {
      flex: 1,
      minHeight: 0,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 34,
      marginBottom: 12,
    },
    headerLandscape: {
      marginBottom: 9,
    },
    iconCircle: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconCirclePressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    title: {
      flex: 1,
      minWidth: 0,
      color: appearance.foreground,
      fontSize: 18,
      lineHeight: 24,
      fontWeight: '700',
    },
    titleLandscape: {
      fontSize: 16,
      lineHeight: 22,
    },
    sendButton: {
      height: 34,
      paddingHorizontal: 13,
      borderRadius: 10,
      backgroundColor: appearance.neutralFill,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    sendButtonPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    sendButtonLabel: {
      color: appearance.foreground,
      fontSize: 14,
      lineHeight: 18,
      fontWeight: '600',
    },
    listArea: {
      flex: 1,
      minHeight: 0,
    },
    listScrollContent: {
      paddingBottom: 10,
    },
    entriesCard: {
      borderRadius: 14,
      backgroundColor: REMOTE_SCREEN_COLORS.listFill,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      overflow: 'hidden',
    },
    rowDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: appearance.border,
      marginLeft: 46,
    },
    entryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 50,
      paddingVertical: 8,
      paddingHorizontal: 14,
    },
    entryRowLandscape: {
      minHeight: 42,
      paddingVertical: 4,
      paddingHorizontal: 12,
    },
    rowPressed: {
      backgroundColor: appearance.neutralFill,
    },
    entryName: {
      flex: 1,
      minWidth: 0,
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '500',
    },
    entrySize: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      fontVariant: ['tabular-nums'],
    },
    centerState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 20,
      gap: 12,
    },
    stateText: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
    },
    retryButton: {
      minWidth: 140,
    },
    transfersTray: {
      backgroundColor: appearance.cardActive,
      borderTopWidth: GhostexStrokeWidth,
      borderTopColor: appearance.border,
    },
    transfersTrayPortrait: {
      marginHorizontal: -16,
      paddingHorizontal: 16,
      paddingTop: 10,
    },
    transfersTrayLandscape: {
      marginHorizontal: -14,
      marginBottom: -12,
      paddingHorizontal: 14,
      paddingTop: 8,
      paddingBottom: 10,
    },
    transfersList: {
      marginBottom: 0,
    },
    transferRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 54,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    transferMain: {
      flex: 1,
      minWidth: 0,
    },
    transferTopLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    transferName: {
      flex: 1,
      minWidth: 0,
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '500',
    },
    transferStatus: {
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    progressTrack: {
      height: 4,
      borderRadius: 2,
      backgroundColor: 'rgba(255,255,255,0.14)',
      marginTop: 7,
      overflow: 'hidden',
    },
    progressFill: {
      height: 4,
      borderRadius: 2,
    },
    transferError: {
      color: appearance.danger,
      fontSize: 12.5,
      lineHeight: 16,
      marginTop: 2,
    },
    transferActionBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    /* Send files source dialog */
    sendOverlay: {
      ...StyleSheet.absoluteFill,
      zIndex: 32,
    },
    sendBackdrop: {
      ...StyleSheet.absoluteFill,
      backgroundColor: REMOTE_SCREEN_COLORS.dimBackdrop,
    },
    sendLayer: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    sendLayerWide: {
      alignItems: 'center',
    },
    sendPanel: {
      overflow: 'hidden',
      paddingHorizontal: 16,
      paddingTop: 8,
      backgroundColor: viewerSheetSurface(appearance),
      borderColor: 'rgba(255,255,255,0.16)',
    },
    sendPanelAttached: {
      alignSelf: 'stretch',
      borderTopLeftRadius: GhostexRadii.section,
      borderTopRightRadius: GhostexRadii.section,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    sendPanelFloating: {
      width: '100%',
      maxWidth: WIDE_MAX_WIDTH,
      borderRadius: GhostexRadii.section,
      borderWidth: StyleSheet.hairlineWidth,
      paddingBottom: 16,
    },
    sendGrabber: {
      width: 36,
      height: 4,
      borderRadius: 2,
      alignSelf: 'center',
      backgroundColor: 'rgba(255,255,255,0.22)',
      marginBottom: 12,
    },
    sendTitle: {
      color: appearance.foreground,
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '600',
    },
    sendSubtitle: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
      marginTop: 6,
    },
    sendRows: {
      marginTop: 14,
      gap: 6,
    },
    sendChoiceRow: {
      minHeight: 46,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
      paddingHorizontal: 14,
      paddingVertical: 9,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    sendChoiceRowPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    sendChoiceLabel: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
    },
    /* Downloaded picture viewer */
    pictureBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.92)',
    },
    pictureHeader: {
      position: 'absolute',
      zIndex: 4,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    pictureName: {
      flex: 1,
      minWidth: 0,
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
    },
    pictureActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    pictureCircleBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: REMOTE_SCREEN_COLORS.glassFill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: REMOTE_SCREEN_COLORS.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pictureBtnPressed: {
      backgroundColor: REMOTE_SCREEN_COLORS.glassFillPressed,
    },
    pictureStage: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
};
