import { Glyph } from '../../chat/native/cards/icons';
import { useAppearance } from '../../theme/useAppearance';

/**
 * The one arrow at the end of a row: down on a row that opens a list of choices, right on a row that opens another
 * page. Drawn, never typed: typed arrows (⌄, ›) are read aloud with the row's name, and Android's font draws ⌄ as a V.
 */
export default function Chevron({ down = false, size = 18, color }: { down?: boolean; size?: number; color?: string }) {
  const appearance = useAppearance();
  return <Glyph name={down ? 'chevron-down' : 'chevron-right'} size={size} color={color ?? appearance.mutedGlyph} />;
}
