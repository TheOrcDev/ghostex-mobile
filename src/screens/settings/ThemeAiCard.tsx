/**
 * Settings > Themes' AI card, first on the page: three artwork pictures, Design any theme with AI, what it does and
 * one Design a theme button, with a line saying who draws the artwork. The button opens Ghostex AI on the connected
 * computer with the theme-design request gxserver writes for the agent that computer has (`ghostex chief
 * design-theme`, server/src/chief/theme_design.rs) and shows its chat. The theme is made on that computer; Use
 * <computer>'s look brings it to the phone.
 *
 * CDXC:Theming 2026-12-06 DECISION: User, on the Themes page redesign: "i want prominent card near the top saying
 * that they can use ai to design any theme they want and share it with others easily", then picked the Picture card
 * (Q692) with the note "codex or gemini account are fine and if he doesn't have either one then we can just design
 * the theme with claude doing artwork using code also. doesn't have to use codex specifically", and "same stuff on
 * phone please also" (Q702). The card is never turned off for want of Codex: without Codex or Gemini the artwork is
 * drawn in code. An older computer, without the verb, shows Update Ghostex instead of the button.
 * SEE-ALSO: apps/desktop/src/app/window/settings_modal/tabs/theme/ai_card.rs (the desktop's card).
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { openSessionTab } from '../../chat/native/sessionShell';
import { chiefDesignThemeCommand, chiefThemeArtistCommand } from '../../commands/ghostexCli';
import { runGhostexCli } from '../../components/sessions/cli';
import { machineDisplayLabel } from '../../machines/store';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import type { RootStackParamList } from '../../navigation/types';
import { artworkThumbSource } from '../../theme/artworks';
import { colorWithOpacity, GhostexRadii } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { openAddComputer } from './openAddComputer';
import { useSettingsStyles } from './SettingsControls';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';
import { useThemeComputer } from './themeComputer';
import { Masked } from '../../broadcast/Masked';

const TITLE = 'Design any theme with AI';
/** The three artworks fanned out at the card's top, back to front. */
const PICTURES = ['ember-forge', 'synthwave-84', 'orchid-dusk'] as const;
const PICTURE_WIDTH = 128;
const PICTURE_HEIGHT = 72;
const PICTURE_STEP_X = 28;
const PICTURE_STEP_Y = 10;
/** The first Ghostex AI open makes its chat on the computer, which can take a while. */
const DESIGN_TIMEOUT_MS = 75_000;

/** An older computer has no `chief design-theme` or `theme-artist`. */
function isUnknownVerb(error: unknown): boolean {
  return /unknown chief command/iu.test(error instanceof Error ? error.message : String(error));
}

export function ThemeAiCard() {
  const computer = useThemeComputer();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const settingsStyles = useSettingsStyles();
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [note, setNote] = useState<string | null>(null);
  const [tooOld, setTooOld] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const machineId = computer?.id ?? null;
  const name = computer !== null ? machineDisplayLabel(computer) : null;

  useEffect(() => {
    setNote(null);
    setTooOld(false);
    setError(null);
    if (computer === null) return;
    let cancelled = false;
    runGhostexCli(computer, chiefThemeArtistCommand())
      .then((result) => {
        const line = (result.json as { note?: unknown } | null)?.note;
        if (!cancelled && typeof line === 'string') setNote(line);
      })
      .catch((reason: unknown) => {
        if (!cancelled && isUnknownVerb(reason)) setTooOld(true);
      });
    return () => {
      cancelled = true;
    };
    // The computer's id, not its record, which changes with every inventory read.
  }, [machineId]);

  const design = async (): Promise<void> => {
    if (computer === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await runGhostexCli(computer, chiefDesignThemeCommand(), { timeoutMs: DESIGN_TIMEOUT_MS });
      const chief = (result.json as { chief?: { sessionId?: unknown; projectId?: unknown } } | null)?.chief;
      if (typeof chief?.sessionId === 'string' && typeof chief.projectId === 'string') {
        await openSessionTab(computer, chief.sessionId, chief.projectId);
        navigation.popTo('Sessions');
      }
    } catch (reason) {
      if (isUnknownVerb(reason)) setTooOld(true);
      else setError('Ghostex AI didn’t open. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const pictures = PICTURES.map((id, index) => {
    const source = artworkThumbSource(id);
    if (source === null) return null;
    return (
      <View
        key={id}
        style={[
          styles.picture,
          { left: index * PICTURE_STEP_X, top: (PICTURES.length - 1 - index) * PICTURE_STEP_Y },
        ]}
      >
        <Image source={source} resizeMode="cover" style={StyleSheet.absoluteFill} />
      </View>
    );
  });

  const copy =
    name !== null
      ? `Tell Ghostex AI the mood, colours and artwork you want. It designs the theme on ${name}, and Use ${name}’s look brings it to this phone.`
      : 'Tell Ghostex AI the mood, colours and artwork you want. Ghostex AI runs on your computer, so connect one first.';

  let action: React.ReactNode;
  if (computer === null) {
    action = (
      <Pressable
        accessibilityRole="button"
        onPress={openAddComputer}
        style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
      >
        <Text style={styles.buttonText}>Add a computer</Text>
      </Pressable>
    );
  } else if (tooOld) {
    action = (
      <UpdateComputerCard machineId={computer.id} detail={`Ghostex on ${name} is too old to design themes.`} />
    );
  } else {
    action = (
      <View style={styles.actionRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={() => void design()}
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
        >
          {busy ? <ActivityIndicator size="small" color={appearance.muted} /> : null}
          <Text style={styles.buttonText}>{busy ? 'Opening Ghostex AI…' : 'Design a theme'}</Text>
        </Pressable>
        {error !== null || note !== null ? <Text style={styles.note}>
            <Masked text={error ?? note} />
          </Text> : null}
      </View>
    );
  }

  return (
    <SettingsSearchAnchor label={TITLE}>
      <View style={[settingsStyles.card, styles.card]}>
        <View
          style={{
            width: PICTURE_WIDTH + (PICTURES.length - 1) * PICTURE_STEP_X,
            height: PICTURE_HEIGHT + (PICTURES.length - 1) * PICTURE_STEP_Y,
          }}
        >
          {pictures}
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {TITLE}
        </Text>
        <Text style={styles.copy}>{copy}</Text>
        {action}
      </View>
    </SettingsSearchAnchor>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    card: {
      padding: 16,
      gap: 8,
    },
    picture: {
      position: 'absolute',
      width: PICTURE_WIDTH,
      height: PICTURE_HEIGHT,
      borderRadius: 8,
      overflow: 'hidden',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colorWithOpacity(appearance.foreground, 12),
      backgroundColor: appearance.cardActive,
    },
    title: {
      marginTop: 6,
      color: appearance.foreground,
      fontSize: 16,
      fontWeight: '600',
    },
    copy: {
      color: appearance.muted,
      fontSize: 13,
      lineHeight: 18,
    },
    actionRow: {
      marginTop: 4,
      gap: 8,
    },
    button: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      height: 34,
      paddingHorizontal: 14,
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.neutralFill,
    },
    buttonPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    buttonText: {
      color: appearance.foreground,
      fontSize: 13,
      fontWeight: '500',
    },
    note: {
      color: appearance.muted,
      fontSize: 12,
      lineHeight: 16,
    },
  });
