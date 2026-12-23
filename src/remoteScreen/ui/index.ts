/**
 * Shared Remote screen UI kit (`src/remoteScreen/ui/`).
 * Every Remote screen sheet, overlay, and panel reuses these primitives instead of copying
 * sheets, cards, buttons, key caps, icons or dark appearance logic.
 */

export {
  DEFAULT_DESKTOP_ASPECT,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  computeRemoteScreenLayout,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerActiveFill,
  viewerFg55,
  viewerFg74,
  viewerSheetSurface,
  type PictureFrame,
  type RemoteScreenLayoutMetrics,
} from './theme';

export {
  ArrowIcon,
  GlobeIcon,
  HashIcon,
  KeyboardDismissIcon,
  KeyboardIcon,
  PadIcon,
  RemoteScreenIcon,
  ReturnIcon,
  TabKeyIcon,
  TrackpadIcon,
  WaveformIcon,
  type ArrowDirection,
  type IconProps,
  type RemoteScreenIconName,
  type RemoteScreenIconProps,
} from './icons';

export { default as ViewerSheet, type ViewerSheetProps } from './ViewerSheet';

export {
  DeckCard,
  ListRow,
  SectionLabel,
  SectionList,
  SegmentedControl,
  type DeckCardProps,
  type ListRowProps,
  type SegmentedOption,
} from './DeckCard';

export {
  DeckButton,
  GlassCircleButton,
  RailButton,
  type DeckButtonProps,
  type DeckButtonVariant,
  type GlassCircleButtonProps,
  type RailButtonProps,
} from './DeckButton';

export { KeyBadge, KeyBadgeRow, KeyCap, minimumScaleFor, type KeyCapProps, type KeyCapState } from './KeyCap';

export {
  default as ViewerDialog,
  type ViewerDialogAction,
  type ViewerDialogButtonKind,
  type ViewerDialogProps,
} from './ViewerDialog';
