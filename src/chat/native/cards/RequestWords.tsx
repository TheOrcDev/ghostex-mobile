/**
 * The user's own words quoted outside the transcript (Catch up's "You asked for this", a work item's
 * "You asked") with each picture as the reference pill the chat draws: its icon and "Image #1" in the
 * picture colour. A tap opens the picture; there is no hover on a phone.
 *
 * Drawn inside a `Text`, which owns the size, the lines and any strike. `pieces` is absent from an
 * older core and when there is no picture among the words: `text` is drawn as before.
 *
 * CDXC:Coordinators 2026-12-24 SEE-ALSO: the user's decision is on `reference_pieces` in the main
 * repo's packages/gx-chat-core/src/transcript/reference_words.rs; the desktop's twin is
 * apps/desktop/src/app/native_chat/request_words.rs.
 */
import { Fragment } from 'react';
import { Text, View } from 'react-native';

import { useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { arr, str } from './json';
import { openChatImageViewer } from './overlayStore';

export function RequestWords({ text, pieces }: { text: string; pieces: unknown }) {
  const P = useTranscriptTheme();
  const list = arr(pieces);
  const images = list
    .filter((piece) => str(piece, 'path') !== '')
    .map((piece) => ({ transport: 'read', path: str(piece, 'path'), label: str(piece, 'path'), alt: str(piece, 'text') }));
  if (images.length === 0) return <>{text}</>;
  let picture = 0;
  return (
    <>
      {list.map((piece, index) => {
        const words = str(piece, 'text');
        if (str(piece, 'path') === '') return <Fragment key={index}>{words}</Fragment>;
        const at = picture++;
        return (
          <Text
            key={index}
            style={{ color: P.link.image }}
            suppressHighlighting={false}
            onPress={() => openChatImageViewer(images, at)}
            accessibilityRole="link"
          >
            <Text>
              <View style={{ transform: [{ translateY: 2 }] }}>
                <Glyph name="photo" size={13} color={P.link.image} strokeWidth={2} />
              </View>{' '}
            </Text>
            {words}
          </Text>
        );
      })}
    </>
  );
}
