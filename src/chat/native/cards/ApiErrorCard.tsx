/**
 * The card a failed API call becomes: the tone card with the failure's glyph, a plain sentence with the agent's own words
 * behind Details, and the retry gxserver runs for it. The retry line sits in the body so Retry now and Stop retrying get
 * the footer row to themselves (Q1118). Port of desktop `apps/desktop/src/app/native_chat/api_error_card.rs`;
 * which rows get it, the titles, the status and the buttons come from the chat core
 * (`packages/gx-chat-core/src/transcript/api_errors.rs`, the 2026-10-15 decision there).
 */

import { chatNoteWords } from '../../../copy/chatNotes';
import { Masked } from '../../../broadcast/Masked';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { UserAction } from '../../rust/actions';
import { Glyph, type GlyphName } from './icons';
import { arr, obj, str, type JsonRecord } from './json';
import { DetailsBox, DetailsToggle } from './DetailsToggle';
import { ToneButton, ToneCard } from './ToneCard';
import { FoldChevron } from '../transcript/foldChevron';
import { useTranscriptTheme } from '../transcript/theme';

const GLYPHS: ReadonlySet<string> = new Set(['wifi-off', 'server', 'clock', 'shield-alert']);

function glyph(name: string): GlyphName {
  return (GLYPHS.has(name) ? name : 'server') as GlyphName;
}

/** "12s", "2m", "1m 30s". */
function countdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return `${rest}s`;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

/** Re-renders once a second while `until` is ahead. */
function useNow(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return now;
}

export function ApiErrorCard({ card, dispatch }: { card: unknown; dispatch: (action: UserAction) => void }) {
  const P = useTranscriptTheme();
  const value = obj(card);
  const status = obj(value?.status);
  const countdownTo = typeof status?.countdownTo === 'number' ? status.countdownTo : null;
  const now = useNow(countdownTo);
  if (value === null) return null;
  const title = chatNoteWords(str(value, 'title'));
  let label = str(status, 'label');
  if (countdownTo !== null) {
    const remaining = Math.ceil((countdownTo - now) / 1000);
    label = remaining > 0 ? `${label} ${countdown(remaining)}` : 'Retrying now…';
  }
  const note = str(status, 'note');
  const actions = arr(value.actions)
    .map((action) => obj(action))
    .filter((action) => action !== null);
  return (
    <ToneCard
      tone={str(value, 'tone') || 'warning'}
      icon={glyph(str(value, 'icon'))}
      title={title}
      accessibilityLabel={title}
      body={[
        <Text key="body" style={[styles.detail, { color: P.muted }]}>
          {chatNoteWords(str(value, 'body'))}
        </Text>,
        ...(label === ''
          ? []
          : [
              <View key="status" style={styles.status}>
                <Text style={[styles.statusLabel, { color: P.foreground }]} numberOfLines={1}>
                  {label}
                </Text>
                {note !== '' ? (
                  <Text style={[styles.statusLabel, { color: P.muted }]}>
                    {'· '}
                    <Masked text={note} />
                  </Text>
                ) : null}
              </View>,
            ]),
        <DetailsToggle key="details" lines={[value.detail]} />,
      ]}
      footerEnd={actions.map((action, index) => (
        <ToneButton
          key={str(action, 'id')}
          label={str(action, 'label')}
          kind={index === 0 ? 'primary' : 'secondary'}
          {...(action.id === 'retryNow' ? { icon: 'refresh' as GlyphName } : {})}
          onPress={() => dispatch(action.command as UserAction)}
        />
      ))}
    />
  );
}

/** A failure something already answered: one quiet line, and one for all tries of it once Ghostex tried again. */
export function ApiErrorNote({ error, time }: { error: unknown; time: unknown }) {
  const P = useTranscriptTheme();
  const value = obj(error);
  const tries = obj(value?.tries);
  if (tries !== null) return <ApiErrorTries icon={glyph(str(value, 'icon'))} tries={tries} />;
  const label = str(time, 'label');
  const title = chatNoteWords(str(value, 'title'));
  return (
    <View style={styles.note}>
      <Glyph name={glyph(str(value, 'icon'))} size={13} color={P.muted} />
      <Text style={[styles.noteText, { color: P.muted }]} numberOfLines={1}>
        {label === '' ? title : `${title} · ${label}`}
      </Text>
    </View>
  );
}

/**
 * All tries of one failure as one quiet line; a tap opens each one's time and the agent's own words (gx-chat-core
 * `transcript/api_error_tries.rs`, the 2026-12-25 decision there; desktop `api_error_tries` in `api_error_card.rs`).
 */
function ApiErrorTries({ icon, tries }: { icon: GlyphName; tries: JsonRecord }) {
  const P = useTranscriptTheme();
  const [open, setOpen] = useState(false);
  const label = chatNoteWords(str(tries, 'label'));
  return (
    <View style={styles.tries}>
      <Pressable
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        hitSlop={8}
        style={styles.triesLine}
      >
        <View style={styles.triesGlyph}>
          <Glyph name={icon} size={13} color={P.muted} />
        </View>
        <Text style={[styles.noteText, { color: P.muted }]}>{label}</Text>
        <View style={styles.triesGlyph}>
          <FoldChevron open={open} size={12} color={P.muted} />
        </View>
      </Pressable>
      {open ? <DetailsBox lines={arr(tries.details)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tries: { gap: 6 },
  triesLine: { flexDirection: 'row', alignItems: 'flex-start', alignSelf: 'flex-start', gap: 6, paddingVertical: 2 },
  triesGlyph: { height: 16, justifyContent: 'center' },
  detail: { fontSize: 12, lineHeight: 17 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  statusLabel: { fontSize: 12 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  noteText: { fontSize: 12, lineHeight: 16, flexShrink: 1 },
});
