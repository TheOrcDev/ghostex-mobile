/** The optional Work card fields from gx-chat-core's coordinator_board::BoardRow. */
import { Text, View } from 'react-native';
import { PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { arr, isTrue, obj, str } from './json';
import { RequestWords } from './RequestWords';
import { STATUS_COLOR, TextArea } from './workItemParts';

export function LandedLine({ row, expanded }: { row: unknown; expanded: boolean }) {
  const styles = useStyles();
  const label = str(row, 'landedLabel');
  if (!label) return null;
  return (
    <Text
      style={[styles.muted, isTrue(row, 'awaitingRebuild') && styles.pending]}
      numberOfLines={expanded ? undefined : 2}
    >
      {label}
    </Text>
  );
}

/** Keep the quote and checkmark together so long requests are read only once on a phone. */
export function WorkDetails({ row }: { row: unknown }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const requests = arr(obj(obj(row)?.requests)?.rows).filter((request) => str(request, 'text'));
  const children = arr(obj(obj(row)?.children)?.rows).filter((child) => str(child, 'title'));
  if (!requests.length && !children.length) return null;
  const date = str(requests[0], 'at').slice(0, 10);
  return (
    <TextArea style={styles.details}>
      {requests.length > 0 ? (
        <View style={styles.requests}>
          <Text style={styles.muted}>{date.length === 10 ? `You asked · ${date}` : 'You asked'}</Text>
          {requests.map((request, index) => {
            const done = isTrue(request, 'done');
            const words = str(request, 'text');
            return (
              <View
                key={str(request, 'id') || index}
                // One label for the row, unless a picture in it has to be reachable by itself.
                accessible={obj(request)?.pieces === undefined}
                accessibilityLabel={`${done ? 'Done' : 'Pending'}, ${words}`}
                style={styles.line}
              >
                <View style={styles.box}>{done ? <Text style={styles.check}>✓</Text> : null}</View>
                <Text style={[styles.words, done && styles.done]}>
                  {index === 0 ? '“' : ''}
                  <RequestWords text={words} pieces={obj(request)?.pieces} />
                  {index === 0 ? '”' : ''}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {children.length > 0 ? (
        <View style={styles.children}>
          {children.map((child, index) => {
            const status = str(child, 'statusLabel');
            return (
              <View key={str(child, 'ref') || index} accessible style={styles.line}>
                <View style={[styles.dot, { backgroundColor: STATUS_COLOR[str(child, 'status')] ?? P.cardMuted }]} />
                <View style={styles.child}>
                  <Text style={styles.words}>{str(child, 'title')}</Text>
                  {status ? <Text style={styles.muted}>{status}</Text> : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </TextArea>
  );
}

const useStyles = themedStyles((P) => ({
  muted: { color: P.cardMuted, fontSize: PROSE_SIZE - 2, flexShrink: 1 },
  pending: { color: P.foreground, fontWeight: '500' },
  details: { gap: 10 },
  requests: {
    gap: 7,
    padding: 10,
    borderLeftWidth: 2,
    borderLeftColor: P.ink(0.18),
    backgroundColor: P.ink(0.035),
    borderRadius: 6,
  },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  words: { flexShrink: 1, color: P.prose, fontSize: PROSE_SIZE - 1 },
  done: { color: P.cardMuted, textDecorationLine: 'line-through' },
  box: {
    marginTop: 2,
    width: 14,
    height: 14,
    borderWidth: 1,
    borderColor: P.ink(0.35),
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: { fontSize: 11, lineHeight: 12, color: P.foreground },
  children: { gap: 8, marginLeft: 5, paddingLeft: 10, borderLeftWidth: 1, borderLeftColor: P.ink(0.16) },
  dot: { marginTop: 6, width: 6, height: 6, borderRadius: 3 },
  child: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    columnGap: 8,
    rowGap: 2,
  },
}));
