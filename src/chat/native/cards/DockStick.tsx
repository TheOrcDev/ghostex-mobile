/**
 * The Inbox's list over the chat box (`WorkCards.tsx`) and its sticky section headers.
 *
 * The Inbox is see-through (`glassFills.ts`), so a header that stands still while its rows go under it can't have a
 * plain fill of its own: it draws again what the Inbox shows at its place, the chat's artwork and the Inbox's fill over
 * it, and the rows go behind that. The artwork is moved against the header's own movement, on the native side, so it
 * stays where the chat's is. Without an artwork the header has the Inbox's solid fill.
 *
 * CDXC:Coordinators 2026-12-09 SEE-ALSO: the user's decision ("please make this sticky to the top of inbox when i scroll
 * in it") lives in the main repo's apps/desktop/src/app/native_chat/sticky_section.rs, which draws the desktop's.
 */

import {
  Children,
  createContext,
  forwardRef,
  isValidElement,
  useContext,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Animated, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { ScreenArtBackdrop, useHasScreenArtBackdrop } from '../../../theme/ScreenArtBackdrop';
import { useChatGlassFills } from '../transcript/glassFills';
import { useTranscriptTheme } from '../transcript/theme';

/** Where the list stands in the chat, and the chat's size: what its artwork fills. */
export type DockArtPlace = { x: number; y: number; width: number; height: number };

type Stick = { place: DockArtPlace | null; scrollY: Animated.Value; top: number | undefined; next: number | undefined };
const StickContext = createContext<Stick | null>(null);
/** How far a header reaches into the list's padding on both sides. */
const REACH = 4;

export function DockStick({ children }: { children: ReactNode }) {
  const P = useTranscriptTheme();
  const fill = useChatGlassFills(P).userBubble;
  const art = useHasScreenArtBackdrop(P.light);
  const stick = useContext(StickContext);
  const [height, setHeight] = useState(0);
  return (
    <View
      style={[styles.stick, { backgroundColor: art ? undefined : fill }]}
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
    >
      {art && stick !== null && stick.place !== null && stick.top !== undefined && height > 0 ? (
        <HeaderArt
          place={stick.place}
          scrollY={stick.scrollY}
          top={stick.top}
          next={stick.next}
          height={height}
          background={P.background}
          light={P.light}
          fill={fill}
        />
      ) : null}
      {children}
    </View>
  );
}

function HeaderArt({
  place,
  scrollY,
  top,
  next,
  height,
  background,
  light,
  fill,
}: {
  place: DockArtPlace;
  scrollY: Animated.Value;
  top: number;
  next: number | undefined;
  height: number;
  background: string;
  light: boolean;
  fill: string;
}) {
  // The header's distance from the list's top edge: it comes up with the rows, stands at the top, and the next one
  // pushes it out.
  const against = useMemo(() => {
    const pushed = next === undefined ? null : Math.max(top, next - height);
    const from = pushed === null ? [top - 1, top, top + 1] : [top - 1, top, pushed + 0.01, pushed + 1.01];
    const at = pushed === null ? [1, 0, 0] : [1, 0, 0, -1];
    return scrollY.interpolate({ inputRange: from, outputRange: at.map((distance) => -place.y - distance) });
  }, [height, next, place.y, scrollY, top]);
  return (
    <View pointerEvents="none" style={styles.clip}>
      <Animated.View
        style={{
          position: 'absolute',
          left: -place.x,
          top: 0,
          width: place.width,
          height: place.height,
          backgroundColor: background,
          transform: [{ translateY: against }],
        }}
      >
        <ScreenArtBackdrop baseColor={background} area="chat" lightOverride={light} />
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: fill }]} />
    </View>
  );
}

/** The Inbox's list, whose `DockStick` children are its sticky headers. */
export const StickyDockScroll = forwardRef<
  ScrollViewInstance,
  ComponentProps<typeof ScrollView> & { place: DockArtPlace | null }
>(function StickyDockScroll({ children, place, ...props }, ref) {
  const [scrollY] = useState(() => new Animated.Value(0));
  const [tops, setTops] = useState<Readonly<Record<string, number>>>({});
  const onScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true }),
    [scrollY],
  );
  const items = Children.toArray(children);
  const keyOf = (item: ReactNode): string | null =>
    isValidElement(item) && item.type === DockStick ? String(item.key) : null;
  const headers = items.map(keyOf).filter((key): key is string => key !== null);
  const sticky: number[] = [];
  const drawn = items.flatMap((item): ReactNode[] => {
    const key = keyOf(item);
    if (key === null) return [item];
    const next = headers[headers.indexOf(key) + 1];
    return [
      // The scroll view keeps a sticky child's place to itself; this empty line over it tells it.
      <View
        key={`top:${key}`}
        onLayout={(event) => {
          const { y } = event.nativeEvent.layout;
          setTops((now) => (now[key] === y ? now : { ...now, [key]: y }));
        }}
      />,
      <StickContext.Provider
        key={key}
        value={{ place, scrollY, top: tops[key], next: next === undefined ? undefined : tops[next] }}
      >
        {item}
      </StickContext.Provider>,
    ];
  });
  drawn.forEach((item, index) => {
    if (isValidElement(item) && item.type === StickContext.Provider) sticky.push(index);
  });
  return (
    <Animated.ScrollView {...props} ref={ref} onScroll={onScroll} scrollEventThrottle={16} stickyHeaderIndices={sticky}>
      {drawn}
    </Animated.ScrollView>
  );
});

const styles = StyleSheet.create({
  stick: { marginHorizontal: -REACH, paddingHorizontal: REACH },
  clip: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
});
