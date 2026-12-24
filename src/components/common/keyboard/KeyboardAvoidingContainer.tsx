/**
 * A view that keeps its children above the software keyboard by padding its bottom by exactly the
 * part of its own frame the keyboard covers. Every modal dialog and bottom sheet puts its content
 * in one, so a centred card re-centres in the space above the keyboard and a bottom sheet rides on
 * top of it (shrinking when its percentage max height no longer fits). Half folded like a laptop, the cover
 * starts at the fold's top (`laptopCoverTop`), so they stand in the upper half, off the knick.
 *
 * Replaces React Native's `KeyboardAvoidingView`, which needs a resized window on Android and so
 * does nothing inside a `Modal` there (see keyboardFrame.ts).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { View, type ViewInstance, type ViewProps } from 'react-native';
import { useModalSafeArea } from '../modalSafeArea';

import { laptopCoverTop } from '../verticalBar/layout';
import { useLaptopFold } from '../verticalBar/laptopFold';
import { stylePadding } from '../verticalBar/VerticalBarArea';
import { useKeyboardTop } from './keyboardFrame';

/**
 * How far below the top of what covers the window from below (the keyboard; in the laptop pose from the fold's
 * top) the view's frame reaches; 0 while the keyboard is hidden. `keyboardTop` is that cover's top edge.
 */
export function useKeyboardOverlap(): {
  ref: React.RefObject<ViewInstance | null>;
  onLayout: () => void;
  overlap: number;
  keyboardTop: number | null;
  frame: { top: number; bottom: number } | null;
} {
  const ref = useRef<ViewInstance | null>(null);
  const keyboardTop = laptopCoverTop(useKeyboardTop(), useLaptopFold());
  const [frame, setFrame] = useState<{ top: number; bottom: number } | null>(null);
  const onLayout = useCallback(() => {
    ref.current?.measureInWindow((_x, y, _width, height) => {
      setFrame((previous) =>
        previous !== null && previous.top === y && previous.bottom === y + height
          ? previous
          : { top: y, bottom: y + height },
      );
    });
  }, []);
  // The window may have moved or resized with the keyboard without changing this view's own layout.
  useEffect(onLayout, [keyboardTop, onLayout]);
  const overlap = keyboardTop === null || frame === null ? 0 : Math.max(0, Math.round(frame.bottom - keyboardTop));
  return { ref, onLayout, overlap, keyboardTop, frame };
}

export type KeyboardAvoidingContainerProps = ViewProps & {
  /**
   * Keep the content clear of the status bar: below it, and beside it where it stands on a side of
   * the window (iPhone Duo, VerticalBarArea). Modals are edge-to-edge on Android, and a centred card
   * squeezed into the space above the keyboard would otherwise grow up under it.
   */
  safeAreaTop?: boolean;
  /** False: only a frame for now, whose content does not mind the keyboard. */
  enabled?: boolean;
};

export default function KeyboardAvoidingContainer({
  style,
  onLayout,
  safeAreaTop = false,
  enabled = true,
  ...props
}: KeyboardAvoidingContainerProps) {
  const keyboard = useKeyboardOverlap();
  const { frame } = useModalSafeArea();
  return (
    <View
      {...props}
      ref={keyboard.ref}
      onLayout={(event) => {
        keyboard.onLayout();
        onLayout?.(event);
      }}
      style={[
        style,
        safeAreaTop ? { paddingTop: stylePadding(style, 'paddingTop') + frame.paddingTop } : null,
        safeAreaTop && frame.paddingLeft > 0 ? { paddingLeft: stylePadding(style, 'paddingLeft') + frame.paddingLeft } : null,
        safeAreaTop && frame.paddingRight > 0 ? { paddingRight: stylePadding(style, 'paddingRight') + frame.paddingRight } : null,
        enabled && keyboard.overlap > 0 ? { paddingBottom: stylePadding(style, 'paddingBottom') + keyboard.overlap } : null,
      ]}
    />
  );
}
