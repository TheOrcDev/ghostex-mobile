/**
 * The full-size picture viewer over the whole chat: a plain dark screen with × and the picture's place in the list on
 * top, the picture fitted between, and named buttons at the bottom. Pinch or double tap to zoom, a tap beside the
 * picture closes, a sideways swipe goes to the next or previous one across the transcript's pictures. Desktop's is
 * `image_viewer/`. The card of a picture that cannot be shown (Copy path) keeps off the knick of a half folded phone.
 *
 * CDXC:SessionChat 2026-10-24 SEE-ALSO:
 * The list is every picture the transcript shows, in order (gx-chat-core `transcript/pictures.rs`, with
 * the user's words, asked through `openPicture` in `../transcript/context.tsx`). It stops at its ends, where the
 * picture gives a little under the finger and comes back.
 *
 * CDXC:SessionChat 2026-12-24 DECISION:
 * User picked "Buttons at the bottom, with names" for the phone's picture viewer: a plain dark background in every
 * theme, no arrows over the picture (a swipe goes on), and Mark up, Copy, Save (to Photos), Share and Copy path with
 * their names under them. Replaces the row of icons at the top of 2026-12-03 (Q5926 "Two more buttons"), which brought
 * Save and Share. A saved or shared picture is written to the cache first and handed over from there
 * (`files/handToPhone.ts`); desktop's Save image goes to Downloads, which the phone has no counterpart of.
 */

import * as Clipboard from 'expo-clipboard';
import { useHoldAutoReload } from '../../../updates/reloadRestore';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import Modal from '../../../components/common/AppModal';
import { showAlert } from '../../../components/common/dialog/alert';
import { useFoldCardPlacement } from '../../../components/common/foldAvoidance';
import { useModalSafeArea } from '../../../components/common/modalSafeArea';
import { DocsCopy } from '../../../copy';
import { MarkUpCopy } from '../../../copy/markUp';
import { PictureViewerCopy } from '../../../copy/pictureViewer';
import { pictureFile, savePicture, sharePicture, type PictureFile } from '../../../files/handToPhone';
import type { RustChat } from '../../rust/useRustChat';
import { Glyph, type GlyphName } from './icons';
import { ImageUnavailable } from './ImageUnavailable';
import { PictureMarkup } from '../markup/PictureMarkup';
import { useChatImage, type ChatImageFailure } from './useChatImage';
import { useChatOverlayStore, type ChatImage } from './overlayStore';

/** The viewer the transcript and the composer's thumbnails open (`openChatImageViewer`). */
export function ImageViewer({ chat }: { chat: RustChat }) {
  const viewer = useChatOverlayStore((state) => state.imageViewer);
  return (
    <ImageViewerModal
      chat={chat}
      viewer={viewer}
      onChange={(next) => useChatOverlayStore.setState({ imageViewer: next })}
    />
  );
}

/** The pictures a viewer shows and the one on screen. */
export type ImageViewerList = { images: ChatImage[]; index: number };

/**
 * The viewer itself, for a list its opener keeps: the page sheet (`PageSheet.tsx`) opens it over the
 * page with the page's pictures, without touching the transcript's viewer. Media Gen opens it with no chat.
 */
export function ImageViewerModal({
  chat,
  viewer,
  onChange,
}: {
  chat: RustChat | null;
  viewer: ImageViewerList | null;
  onChange: (next: ImageViewerList | null) => void;
}) {
  const safe = useModalSafeArea();
  const { width, height } = useWindowDimensions();
  const [completed, setCompleted] = useState<string | null>(null);
  /** Save or Share is writing the picture out or handing it over; a second tap waits for it. */
  const [handing, setHanding] = useState(false);
  /** Mark up is open on the picture on screen. */
  const [marking, setMarking] = useState(false);
  /** The zoom (`Zoom`), kept here so a new picture starts unzoomed. */
  const scale = useSharedValue(1);
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const image = viewer === null ? null : (viewer.images[viewer.index] ?? null);
  const source = useChatImage(chat, image);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  /**
   * The picture failed to draw: only the `<Image>` that shows it decides that, never a separate
   * size probe.
   *
   * CDXC:SessionChat 2026-10-15 WHY:
   * `Image.getSize` on Android reads the size through Fresco's encoded-image metadata, a different
   * path from the decode `<Image>` does, and it rejected a valid 1080x2520 phone JPEG the composer
   * thumbnail drew fine, so a picture the phone had just attached opened as "damaged". The size now
   * comes from the `<Image>`'s own `onLoad`, and a draw failure says the phone cannot show the
   * picture rather than calling the file damaged, because nothing here has read its bytes.
   */
  const [broken, setBroken] = useState(false);
  useHoldAutoReload(viewer !== null && image !== null, 'image-viewer');
  // The unavailable card's place in the laptop pose; the stage it centres in covers the window.
  const unavailablePlacement = useFoldCardPlacement({ avoidsKeyboard: false });
  const uri = source.status === 'ready' && !broken ? source.uri : null;
  const readyUri = source.status === 'ready' ? source.uri : null;

  useEffect(() => {
    setCompleted(null);
    setMarking(false);
    scale.value = 1;
    offsetX.value = 0;
    offsetY.value = 0;
    setNatural(null);
    setBroken(false);
    // A picture swiped away is still off the screen when the next one has the same bytes.
  }, [readyUri, viewer?.index]);

  if (viewer === null || image === null) return null;
  const close = () => onChange(null);
  const step = (delta: number) => {
    const next = viewer.index + delta;
    if (next < 0 || next >= viewer.images.length) return;
    onChange({ images: viewer.images, index: next });
  };
  const several = viewer.images.length > 1;
  const hasPrevious = viewer.index > 0;
  const hasNext = viewer.index < viewer.images.length - 1;
  const barBottom = Math.max(8, safe.bottom);
  const frameWidth = width - 28;
  const frameHeight = height - safe.frame.paddingTop - TOP_BAR - ACTION_BAR - barBottom - 16;
  const fitted = fit(natural, frameWidth, frameHeight);
  const failure: ChatImageFailure | null =
    source.status === 'unavailable' ? source.failure : broken ? { reason: 'unsupported', error: '' } : null;
  const copyPath = failure === null && typeof image.copyPath === 'string' ? image.copyPath : '';
  /** Only the chat box's own pictures are marked up; a sent one stays as it was sent. */
  const draftReference = uri !== null && uri.startsWith('data:') ? image.draftReference : undefined;
  const base64 = uri !== null && uri.startsWith('data:') ? uri.slice(uri.indexOf(',') + 1) : null;
  /** The buttons keep their places while the picture loads; they work once it is there. */
  const loading = uri === null && failure === null;
  /** Save to Photos or Share the picture on screen (header comment). */
  const handOver = (action: 'save' | 'share') => {
    if (uri === null || handing) return;
    setHanding(true);
    void (async () => {
      let picture: PictureFile | null = null;
      try {
        picture = await pictureFile(uri, pictureName(image));
        if (action === 'save') {
          await savePicture(picture);
          setCompleted('Saved');
        } else {
          await sharePicture(picture);
        }
      } catch (failure) {
        const message = failure instanceof Error ? failure.message : String(failure);
        if (action === 'save') showAlert('Could not save the picture', message);
        else showAlert('Could not share the picture', DocsCopy.pictureShareFailed(message));
      } finally {
        // Android's sheet answers before the picked app has read the copy, so that one stays in the cache.
        if (picture !== null && !(action === 'share' && Platform.OS === 'android')) picture.drop();
        setHanding(false);
      }
    })();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={marking ? () => setMarking(false) : close} statusBarTranslucent>
      {/* A Modal is its own native root on Android, so its gestures need their own root view. */}
      <GestureHandlerRootView style={styles.backdrop}>
        <View style={[styles.topBar, { marginTop: safe.frame.paddingTop }, safe.sideMargins]}>
          {several ? (
            <Text style={styles.place}>{PictureViewerCopy.place(viewer.index + 1, viewer.images.length)}</Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={PictureViewerCopy.close}
            onPress={close}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <Glyph name="x" size={22} color={TEXT} />
          </Pressable>
        </View>
        <View
          style={[styles.stage, uri === null && failure !== null && unavailablePlacement.style]}
          pointerEvents="box-none"
        >
          {uri === null ? (
            failure !== null ? (
              <View style={styles.unavailable} onLayout={unavailablePlacement.onCardLayout} pointerEvents="box-none">
                <ImageUnavailable
                  image={image}
                  failure={failure}
                  copied={completed === 'Path copied'}
                  onCopied={() => setCompleted('Path copied')}
                  onTryAgain={
                    chat !== null && image.transport === 'read' && typeof image.path === 'string' && image.path.length > 0
                      ? () => chat.dispatch({ type: 'loadImage', path: image.path as string })
                      : undefined
                  }
                />
              </View>
            ) : (
              <ActivityIndicator color={MUTED} />
            )
          ) : (
            <ZoomSurface
              zoom={{ scale, offsetX, offsetY }}
              fitted={fitted}
              hasPrevious={hasPrevious}
              hasNext={hasNext}
              label={image.alt || image.label || 'Image'}
              onStep={step}
              onClose={close}
            >
              <Image
                source={{ uri }}
                style={{ width: fitted.width, height: fitted.height }}
                resizeMode="contain"
                onLoad={(event) => {
                  const { width: w, height: h } = event.nativeEvent.source;
                  if (w > 0 && h > 0 && (natural?.width !== w || natural?.height !== h))
                    setNatural({ width: w, height: h });
                }}
                onError={() => setBroken(true)}
              />
            </ZoomSurface>
          )}
        </View>
        {failure === null ? (
          <View style={[styles.actions, { paddingBottom: barBottom }, safe.sideMargins]}>
            {image.draftReference !== undefined ? (
              <ActionButton
                label={MarkUpCopy.open}
                icon="pencil"
                disabled={draftReference === undefined}
                onPress={() => setMarking(true)}
              />
            ) : null}
            {loading || base64 !== null ? (
              <ActionButton
                label={PictureViewerCopy.copy}
                icon={completed === 'Image copied' ? 'check' : 'photo'}
                disabled={base64 === null}
                onPress={() => {
                  if (base64 !== null) void Clipboard.setImageAsync(base64).then(() => setCompleted('Image copied'));
                }}
              />
            ) : null}
            <ActionButton
              label={PictureViewerCopy.save}
              icon={completed === 'Saved' ? 'check' : 'download'}
              disabled={loading}
              onPress={() => handOver('save')}
            />
            <ActionButton
              label={PictureViewerCopy.share}
              icon="share"
              disabled={loading}
              onPress={() => handOver('share')}
            />
            {copyPath.length > 0 ? (
              <ActionButton
                label={PictureViewerCopy.copyPath}
                icon={completed === 'Path copied' ? 'check' : 'copy'}
                onPress={() => {
                  void Clipboard.setStringAsync(copyPath).then(() => setCompleted('Path copied'));
                }}
              />
            ) : null}
          </View>
        ) : null}
        {chat !== null && marking && uri !== null && draftReference !== undefined ? (
          <PictureMarkup
            uri={uri}
            name={pictureName(image)}
            onSave={(marked) => {
              void chat.replacePicture(draftReference, marked);
              setMarking(false);
              close();
            }}
            onClose={() => setMarking(false)}
          />
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

/** The picture's zoom: scale and offset of its centre from the stage's centre, in stage points. */
export type Zoom = { scale: SharedValue<number>; offsetX: SharedValue<number>; offsetY: SharedValue<number> };

/**
 * The surface over the whole stage that pinches, pans and double taps the picture it holds, steps on a
 * sideways swipe and closes on a tap outside the picture. Its own component so the gesture hooks run
 * only while a picture is on screen.
 *
 * CDXC:SessionChat 2026-10-21 WHY:
 * The zoom used to be a `ScrollView` with `maximumZoomScale` and `scrollResponderZoomTo`, which only
 * iOS implements: on Android pinch did nothing and a double tap threw "zoomToRect is not
 * implemented" and crashed the app. Pinch, pan and double tap are now gesture-handler gestures on a
 * surface covering the stage, driving a reanimated transform, the same on both platforms. The
 * surface also takes the tap outside the picture that closes the viewer.
 */
export function ZoomSurface({
  zoom,
  fitted,
  hasPrevious = false,
  hasNext = false,
  label,
  onStep,
  onClose,
  children,
}: {
  zoom: Zoom;
  fitted: { width: number; height: number };
  /** Whether a swipe has a picture to go to on that side; needs `onStep`. */
  hasPrevious?: boolean;
  hasNext?: boolean;
  label: string;
  onStep?: (delta: number) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { scale, offsetX, offsetY } = zoom;
  const stageWidth = useSharedValue(0);
  const stageHeight = useSharedValue(0);
  const start = useSharedValue({ scale: 1, x: 0, y: 0, focalX: 0, focalY: 0 });
  const zoomStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offsetX.value }, { translateY: offsetY.value }, { scale: scale.value }],
  }));
  const maxOffset = (s: number) => {
    'worklet';
    return {
      x: Math.max(0, (fitted.width * s - stageWidth.value) / 2),
      y: Math.max(0, (fitted.height * s - stageHeight.value) / 2),
    };
  };
  const clamp = (value: number, limit: number) => {
    'worklet';
    return Math.min(limit, Math.max(-limit, value));
  };
  const insidePicture = (x: number, y: number) => {
    'worklet';
    const dx = x - stageWidth.value / 2 - offsetX.value;
    const dy = y - stageHeight.value / 2 - offsetY.value;
    return Math.abs(dx) <= (fitted.width * scale.value) / 2 && Math.abs(dy) <= (fitted.height * scale.value) / 2;
  };
  const steps = onStep !== undefined && (hasPrevious || hasNext);
  const pinch = usePinchGesture({
    onActivate: (event) => {
      start.value = {
        scale: scale.value,
        x: offsetX.value,
        y: offsetY.value,
        focalX: event.focalX,
        focalY: event.focalY,
      };
    },
    onUpdate: (event) => {
      const from = start.value;
      const next = Math.min(MAX_ZOOM, Math.max(1, from.scale * event.scale));
      // Keep the point of the picture that was under the fingers under them as they move.
      const pointX = (from.focalX - stageWidth.value / 2 - from.x) / from.scale;
      const pointY = (from.focalY - stageHeight.value / 2 - from.y) / from.scale;
      const limit = maxOffset(next);
      scale.value = next;
      offsetX.value = clamp(event.focalX - stageWidth.value / 2 - next * pointX, limit.x);
      offsetY.value = clamp(event.focalY - stageHeight.value / 2 - next * pointY, limit.y);
    },
  });
  const pan = usePanGesture({
    maxPointers: 1,
    onActivate: () => {
      start.value = { ...start.value, x: offsetX.value, y: offsetY.value };
    },
    onUpdate: (event) => {
      const limit = maxOffset(scale.value);
      // A picture that is not zoomed goes along with the finger; at the list's end it only gives a little.
      if (steps && scale.value <= 1.01) {
        const open = event.translationX < 0 ? hasNext : hasPrevious;
        offsetX.value = open ? event.translationX : event.translationX / 5;
        return;
      }
      offsetX.value = clamp(start.value.x + event.translationX, limit.x);
      offsetY.value = clamp(start.value.y + event.translationY, limit.y);
    },
    onDeactivate: (event) => {
      // A sideways swipe over a picture that is not zoomed steps to the next or previous one.
      if (steps && onStep !== undefined && scale.value <= 1.01) {
        const forward = event.translationX < 0;
        const goes =
          (forward ? hasNext : hasPrevious) &&
          Math.abs(event.translationX) > SWIPE_STEP &&
          Math.abs(event.translationX) > Math.abs(event.translationY);
        if (!goes) {
          offsetX.value = withTiming(0);
          return;
        }
        offsetX.value = withTiming((forward ? -1 : 1) * stageWidth.value, { duration: 140 }, (finished) => {
          if (finished === true) runOnJS(onStep)(forward ? 1 : -1);
        });
        return;
      }
      const limit = maxOffset(scale.value);
      if (limit.x > 0) offsetX.value = withDecay({ velocity: event.velocityX, clamp: [-limit.x, limit.x] });
      if (limit.y > 0) offsetY.value = withDecay({ velocity: event.velocityY, clamp: [-limit.y, limit.y] });
    },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onDeactivate: (event) => {
      if (event.canceled) return;
      if (scale.value > 1.01) {
        scale.value = withTiming(1);
        offsetX.value = withTiming(0);
        offsetY.value = withTiming(0);
        return;
      }
      if (!insidePicture(event.x, event.y)) return;
      // Zoom in around the tapped point.
      const limit = maxOffset(DOUBLE_TAP_ZOOM);
      const pointX = event.x - stageWidth.value / 2 - offsetX.value;
      const pointY = event.y - stageHeight.value / 2 - offsetY.value;
      scale.value = withTiming(DOUBLE_TAP_ZOOM);
      offsetX.value = withTiming(clamp(offsetX.value - (DOUBLE_TAP_ZOOM - 1) * pointX, limit.x));
      offsetY.value = withTiming(clamp(offsetY.value - (DOUBLE_TAP_ZOOM - 1) * pointY, limit.y));
    },
  });
  const tapOutside = useTapGesture({
    onDeactivate: (event) => {
      if (!event.canceled && !insidePicture(event.x, event.y)) runOnJS(onClose)();
    },
  });
  const gestures = useSimultaneousGestures(pinch, pan, doubleTap, tapOutside);

  return (
    <GestureDetector gesture={gestures}>
      <View
        collapsable={false}
        accessible
        accessibilityLabel={label}
        // A screen reader's own swipes never reach the pan above, so it steps through these.
        accessibilityActions={[
          ...(steps && hasNext ? [{ name: 'next', label: PictureViewerCopy.next }] : []),
          ...(steps && hasPrevious ? [{ name: 'previous', label: PictureViewerCopy.previous }] : []),
        ]}
        onAccessibilityAction={(event) => onStep?.(event.nativeEvent.actionName === 'next' ? 1 : -1)}
        style={[StyleSheet.absoluteFill, styles.zoomSurface]}
        onLayout={(event) => {
          stageWidth.value = event.nativeEvent.layout.width;
          stageHeight.value = event.nativeEvent.layout.height;
        }}
      >
        <Animated.View pointerEvents="none" style={zoomStyle}>
          {children}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const MAX_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 2.5;
/** How far a finger travels sideways before a swipe steps to another picture. */
const SWIPE_STEP = 60;

/** The file name a saved or shared picture gets: its own, else the last part of its path, else "picture". */
function pictureName(image: ChatImage): string {
  const named = [image.fileName, image.path, image.copyPath].find(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
  const last = named?.split(/[\\/]/u).pop() ?? '';
  return last.length > 0 ? last : 'picture';
}

/** The picture's size inside the frame at its own aspect ratio, never enlarged past its pixels. */
function fit(natural: { width: number; height: number } | null, maxWidth: number, maxHeight: number) {
  if (natural === null || natural.width <= 0 || natural.height <= 0) return { width: maxWidth, height: maxHeight };
  const scale = Math.min(1, maxWidth / natural.width, maxHeight / natural.height);
  return { width: natural.width * scale, height: natural.height * scale };
}

/** One named button of the bar under the picture. */
function ActionButton({
  label,
  icon,
  disabled = false,
  onPress,
}: {
  label: string;
  icon: GlyphName;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.off]}
    >
      <Glyph name={icon} size={21} color={TEXT} />
      <Text style={styles.actionLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const TOP_BAR = 48;
const ACTION_BAR = 60;
// Dark in every theme, as a picture is looked at on nothing else (header comment).
const TEXT = '#fafafa';
const MUTED = '#a1a1aa';

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#010409' },
  topBar: { height: TOP_BAR, justifyContent: 'center' },
  place: { color: MUTED, fontSize: 14, textAlign: 'center', fontVariant: ['tabular-nums'] },
  close: {
    position: 'absolute',
    left: 4,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: 'rgba(255,255,255,0.12)' },
  off: { opacity: 0.4 },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  zoomSurface: { alignItems: 'center', justifyContent: 'center' },
  unavailable: { width: '100%', paddingHorizontal: 20, alignItems: 'center' },
  actions: {
    flexDirection: 'row',
    paddingTop: 4,
    paddingHorizontal: 8,
    backgroundColor: '#101318',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.14)',
  },
  action: {
    flex: 1,
    minWidth: 44,
    height: ACTION_BAR - 4,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionLabel: { color: TEXT, fontSize: 11 },
});
