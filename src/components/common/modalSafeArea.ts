import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVerticalBarSpace } from './verticalBar/VerticalBarArea';

// Modals live outside the navigation header. A side bar can occupy the same
// space as a cutout, so reserve the larger inset on each side only once.
export function useModalSafeArea() {
  const insets = useSafeAreaInsets();
  const bar = useVerticalBarSpace();
  const frame = {
    paddingTop: insets.top,
    paddingLeft: Math.max(insets.left, bar.left),
    paddingRight: Math.max(insets.right, bar.right),
  };
  const bottom = insets.bottom;
  return {
    frame,
    bottom,
    page: { ...frame, paddingBottom: bottom },
    sideMargins: { marginLeft: frame.paddingLeft, marginRight: frame.paddingRight },
    sheetFooter: { paddingBottom: Math.max(24, bottom + 12) },
    cardPadding: (gap: number) => ({
      paddingTop: Math.max(gap, frame.paddingTop),
      paddingBottom: Math.max(gap, bottom),
      paddingLeft: frame.paddingLeft + gap,
      paddingRight: frame.paddingRight + gap,
    }),
  };
}
