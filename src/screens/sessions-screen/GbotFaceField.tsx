/**
 * GBot Settings' Face (Profile): its face in the GBots list, a ghost in its colour with one of five expressions, one of
 * a dozen emoji, or a picture from the phone's photos. A pick is saved on the computer at once (`/api/gbots setFace`),
 * like the Voice field, not with Save.
 *
 * A picture is cropped square in the photo picker, then shrunk to a small JPEG (160 pt), since
 * gxserver keeps at most 48,000 characters of it.
 *
 * CDXC:GBots 2026-12-10 SEE-ALSO: apps/desktop/src/app/window/gbot_settings_modal/face.rs (the desktop's Face row),
 * server/src/gbots/look.rs `setFace`.
 */

import { useState, type ReactElement } from 'react';
import { Pressable, Text, View } from 'react-native';

import PictureShrinker, { pickSquarePicture } from '../../components/common/PictureShrinker';
import GbotFace from '../../components/sessions/GbotFace';
import { GBOT_FACE_EMOJI, GBOT_GHOST_FACES, GBOT_PICTURE_MAX_CHARS } from '../../contract/gbots';
import { useGbotFormStyles } from './GbotFormParts';
import { Masked } from '../../broadcast/Masked';

/** The picture's side, in pixels, once shrunk. */
const PICTURE_SIDE = 160;

export type GbotFaceFieldProps = {
  /** The face as saved ("" from a computer without faces) and its picture. */
  face: string;
  picture: string;
  colorHex: string;
  /** Saves the face (`picture` with a picture's data URL); a rejection carries the computer's sentence. */
  save: (face: string, picture?: string) => Promise<void>;
};

export default function GbotFaceField({ face, picture, colorHex, save }: GbotFaceFieldProps): ReactElement {
  const { appearance, styles } = useGbotFormStyles();
  const [shown, setShown] = useState({ face, picture });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shrinking, setShrinking] = useState<string | null>(null);

  const apply = (nextFace: string, nextPicture?: string): void => {
    if (busy) return;
    setBusy(true);
    setError(null);
    save(nextFace, nextPicture).then(
      () => {
        setShown({ face: nextFace, picture: nextPicture ?? shown.picture });
        setBusy(false);
      },
      (saveError: unknown) => {
        setBusy(false);
        setError(saveError instanceof Error ? saveError.message : String(saveError));
      },
    );
  };

  const choosePicture = async (): Promise<void> => {
    setError(null);
    const picked = await pickSquarePicture();
    if (picked === null) return;
    setBusy(true);
    setShrinking(picked);
  };

  const shrunk = (small: string | null): void => {
    setShrinking(null);
    setBusy(false);
    if (small === null) setError("That picture couldn't be used. Try another one.");
    else apply('picture', small);
  };

  const current = shown.face.length > 0 ? shown.face : 'ghost:eyes';
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>Face</Text>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Face">
        {GBOT_GHOST_FACES.map((expression) => {
          const value = `ghost:${expression}`;
          const on = current === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Ghost, ${expression}`}
              disabled={busy}
              onPress={() => apply(value)}
              style={[styles.iconCell, on ? [styles.cellOn, { borderColor: appearance.foreground }] : null]}
            >
              <GbotFace face={value} color={colorHex} size={28} />
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.grid, { marginTop: 8 }]} accessibilityRole="radiogroup" accessibilityLabel="Emoji">
        {GBOT_FACE_EMOJI.map((emoji) => {
          const value = `emoji:${emoji}`;
          const on = current === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={emoji}
              disabled={busy}
              onPress={() => apply(value)}
              style={[styles.iconCell, on ? [styles.cellOn, { borderColor: appearance.foreground }] : null]}
            >
              <Text style={{ fontSize: 20 }}>{emoji}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.grid, { marginTop: 8, alignItems: 'center' }]}>
        {shown.picture.length > 0 ? (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ selected: current === 'picture' }}
            accessibilityLabel="Your picture"
            disabled={busy}
            onPress={() => apply('picture')}
            style={[
              styles.iconCell,
              current === 'picture' ? [styles.cellOn, { borderColor: appearance.foreground }] : null,
            ]}
          >
            <GbotFace face="picture" picture={shown.picture} color={colorHex} size={28} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void choosePicture()}
          style={[styles.chip, busy ? { opacity: 0.5 } : null]}
        >
          <Text style={styles.chipText}>Choose Picture</Text>
        </Pressable>
      </View>
      <Text style={styles.hint}>How it looks in your GBots list. Saved as soon as you pick.</Text>
      {error !== null ? (
        <Text style={styles.error}>
          <Masked text={error} />
        </Text>
      ) : null}
      {shrinking !== null ? (
        <PictureShrinker source={shrinking} side={PICTURE_SIDE} maxChars={GBOT_PICTURE_MAX_CHARS} onDone={shrunk} />
      ) : null}
    </View>
  );
}
