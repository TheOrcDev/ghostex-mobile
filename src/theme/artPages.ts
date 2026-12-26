import { useHasScreenArtBackdrop } from './ScreenArtBackdrop';

/** Screens that draw the artwork themselves, or show something else in full (a terminal, a web page, a computer's screen). */
const OWN_BACKGROUND: ReadonlySet<string> = new Set([
  'Welcome',
  'Sessions',
  'Terminal',
  'StartingChat',
  'Inbox',
  'InboxCatchUp',
  'AttentionList',
  'WebPreview',
  'RemoteScreen',
  'RemoteScreenSnapshot',
  'ScanCode',
  'DocViewer',
  'Changes',
  'Beads',
  'Bead',
  'ShareToChat',
]);

export function isArtPage(route: string): boolean {
  return !OWN_BACKGROUND.has(route);
}

/** Whether the navigator draws the artwork behind this route now. */
export function useIsArtPage(route: string): boolean {
  return useHasScreenArtBackdrop() && isArtPage(route);
}

/** The header of such a page: it floats over the artwork (`useAppearanceHeader`). */
export const ART_HEADER = {
  headerStyle: { backgroundColor: 'transparent' },
  headerTransparent: true,
  headerShadowVisible: false,
} as const;
