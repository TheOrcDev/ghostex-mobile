/**
 * Portrait Trackpad deck.
 * The trackpad surface itself is NOT a React Native gesture responder: the WebView sits behind
 * this card and every decorative layer (`DeckCard`, hint text, scroll strip rail) uses
 * `pointerEvents="none"`, so finger slides pass straight through to the page with zero bridge
 * latency. Only the bottom `Right-click` and `Drag` / `Release` buttons (and any held-keys
 * ribbon mounted in the top slot) are native pressables.
 */

import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent, type ViewInstance } from 'react-native';

import { RemoteScreenCopy } from '../copy';
import type { Appearance } from '../theme/useAppearance';
import type { ScrollStripRect } from './hostBridge';
import {
  DeckButton,
  DeckCard,
  REMOTE_SCREEN_COLORS,
  RemoteScreenIcon,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerFg55,
  type RemoteScreenLayoutMetrics,
} from './ui';

export type TrackpadDeckProps = {
  /** Shared viewer layout computed with the live computer screen's aspect ratio. */
  layout?: RemoteScreenLayoutMetrics;
  /** Whether the left mouse button is currently latched down via the Drag button. */
  dragHeld: boolean;
  /** Whether to show the onboarding hint (`Slide to move the pointer / Tap to click`). */
  showHint: boolean;
  /** Disable actions when disconnected or awaiting first frame. */
  disabled?: boolean;
  /** Optional held-keys ribbon rendered at the top of the deck. */
  heldKeysRibbon?: ReactNode;
  /** Optional weak-link offer rendered in place of the onboarding hint above the buttons (`16-weak`). */
  weakLinkOffer?: ReactNode;
  onRightClick: () => void;
  onToggleDrag: () => void;
  /** Reports the on-screen rect of the right-edge scroll strip so the page handles 1-thumb scroll. */
  onScrollStripRect?: (rect: ScrollStripRect | null) => void;
};

const SCROLL_DOT_COUNT = 16;

export default function TrackpadDeck({
  layout: suppliedLayout,
  dragHeld,
  showHint,
  disabled = false,
  heldKeysRibbon,
  weakLinkOffer,
  onRightClick,
  onToggleDrag,
  onScrollStripRect,
}: TrackpadDeckProps) {
  const appearance = useRemoteScreenAppearance();
  const fallbackLayout = useRemoteScreenLayout();
  const layout = suppliedLayout ?? fallbackLayout;
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg55 = viewerFg55(appearance);
  const stripRef = useRef<ViewInstance | null>(null);

  const reportStrip = useCallback(() => {
    if (onScrollStripRect === undefined) return;
    stripRef.current?.measureInWindow((x, y, w, h) => {
      if (w > 0 && h > 0) {
        onScrollStripRect({ x, y, w, h });
      }
    });
  }, [onScrollStripRect]);

  useEffect(() => {
    const timer = setTimeout(reportStrip, 50);
    return () => {
      clearTimeout(timer);
      onScrollStripRect?.(null);
    };
  }, [reportStrip, layout.width, layout.height, layout.deckTop, layout.deckBottom, heldKeysRibbon !== undefined]);

  const handleStripLayout = (_event: LayoutChangeEvent) => {
    reportStrip();
  };

  const hasRibbon = heldKeysRibbon !== undefined && heldKeysRibbon !== null;
  const hasWeakLinkOffer = weakLinkOffer !== undefined && weakLinkOffer !== null;

  return (
    <View
      testID="trackpad-deck"
      pointerEvents="box-none"
      style={[
        styles.container,
        {
          top: layout.deckTop,
          bottom: layout.deckBottom,
          left: layout.leftInset + 12,
          right: layout.rightInset + 12,
        },
      ]}
    >
      {/* Visual deck card: completely transparent to touches so glides go straight to WebView #pad. */}
      <DeckCard pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={[styles.padArea, hasRibbon && styles.padAreaWithRibbon]} pointerEvents="none">
          {dragHeld ? (
            <View style={styles.hintWrap} pointerEvents="none">
              <Text style={styles.hintTitle}>{RemoteScreenCopy.trackpad.dragHeldTitle}</Text>
              <Text style={styles.hintSub}>{RemoteScreenCopy.trackpad.dragHeldHint}</Text>
            </View>
          ) : !hasWeakLinkOffer && showHint ? (
            <View style={styles.hintWrap} pointerEvents="none">
              <Text style={styles.hintSub}>{RemoteScreenCopy.trackpad.hintMove}</Text>
              <Text style={styles.hintSub}>{RemoteScreenCopy.trackpad.hintClick}</Text>
            </View>
          ) : null}

          <View
            ref={stripRef}
            onLayout={handleStripLayout}
            pointerEvents="none"
            accessibilityLabel={RemoteScreenCopy.trackpad.scrollStripLabel}
            style={styles.scrollStrip}
          >
            <RemoteScreenIcon name="chevron-up" size={16} color={fg55} />
            <View style={styles.dotsColumn}>
              {Array.from({ length: SCROLL_DOT_COUNT }).map((_, index) => (
                <View key={index} style={styles.dot} />
              ))}
            </View>
            <RemoteScreenIcon name="chevron-down" size={16} color={fg55} />
          </View>
        </View>
      </DeckCard>

      {/* Weak-link offer sits in place of the hint, outside DeckCard so its Pressable receives taps
          while surrounding trackpad area keeps pointerEvents="box-none" straight through to #pad. */}
      {hasWeakLinkOffer && !dragHeld ? (
        <View style={[styles.offerSlot, hasRibbon && styles.padAreaWithRibbon]} pointerEvents="box-none">
          {weakLinkOffer}
        </View>
      ) : null}

      {hasRibbon ? (
        <View style={styles.ribbonSlot} pointerEvents="box-none">
          {heldKeysRibbon}
        </View>
      ) : null}

      {/* Native action buttons at the bottom of the deck. */}
      <View style={styles.buttonsRow} pointerEvents="box-none">
        <DeckButton
          testID="trackpad-right-click"
          label={RemoteScreenCopy.trackpad.rightClick}
          icon="mouse-2"
          iconSize={18}
          disabled={disabled}
          onPress={onRightClick}
          style={styles.buttonFlex}
        />
        <DeckButton
          testID="trackpad-drag-button"
          label={dragHeld ? RemoteScreenCopy.trackpad.release : RemoteScreenCopy.trackpad.drag}
          icon="hand-grab"
          iconSize={19}
          variant={dragHeld ? 'active' : 'neutral'}
          disabled={disabled}
          onPress={onToggleDrag}
          style={styles.buttonFlex}
        />
      </View>
    </View>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg55 = viewerFg55(appearance);
  return StyleSheet.create({
    container: {
      position: 'absolute',
      zIndex: 14,
    },
    padArea: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 66,
    },
    padAreaWithRibbon: {
      top: 54,
    },
    hintWrap: {
      position: 'absolute',
      left: 16,
      right: 52,
      top: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    offerSlot: {
      position: 'absolute',
      left: 16,
      right: 52,
      top: 0,
      bottom: 66,
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 15,
    },
    hintTitle: {
      color: appearance.foreground,
      fontSize: 13,
      lineHeight: 19,
      fontWeight: '600',
      textAlign: 'center',
    },
    hintSub: {
      color: fg55,
      fontSize: 13,
      lineHeight: 19,
      fontWeight: '400',
      textAlign: 'center',
    },
    scrollStrip: {
      position: 'absolute',
      right: 9,
      top: 10,
      bottom: 8,
      width: 38,
      borderRadius: 14,
      backgroundColor: REMOTE_SCREEN_COLORS.stripFill,
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 11,
    },
    dotsColumn: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'space-evenly',
      marginVertical: 8,
      overflow: 'hidden',
    },
    dot: {
      width: 2,
      height: 2,
      borderRadius: 1,
      backgroundColor: 'rgba(255,255,255,0.22)',
    },
    ribbonSlot: {
      position: 'absolute',
      left: 9,
      right: 9,
      top: 9,
      zIndex: 16,
    },
    buttonsRow: {
      position: 'absolute',
      left: 9,
      right: 9,
      bottom: 9,
      flexDirection: 'row',
      gap: 8,
    },
    buttonFlex: {
      flex: 1,
    },
  });
};
