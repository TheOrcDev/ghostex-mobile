import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Glyph as CardGlyph } from '../cards/icons';
import { useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { MenuSheet } from './MenuSheet';

// Q2058 D. Only a draft can be detached. Opening a private file offers its
// path, never an image loader or a preview of the file.
export function SecretAttachment({
  name,
  path,
  onRemove,
}: {
  name: string;
  path: string;
  onRemove?: () => void;
}) {
  const P = useTranscriptTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.tile, { backgroundColor: P.input, borderColor: P.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Secret ${name}`}
        accessibilityHint="Show file path actions"
        onPress={() => setOpen(true)}
        style={styles.label}
      >
        <View style={[styles.icon, { backgroundColor: P.background }]}>
          <CardGlyph name="lock" color={P.diff.added} size={17} />
        </View>
        <View style={styles.words}>
          <Text numberOfLines={1} style={[styles.name, { color: P.foreground }]}>{name}</Text>
          <Text style={[styles.detail, { color: P.muted }]}>Secret</Text>
        </View>
      </Pressable>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${name} from message`}
          hitSlop={6}
          style={styles.remove}
          onPress={onRemove}
        >
          <Glyph name="x" size={14} color={P.muted} />
        </Pressable>
      ) : null}
      {open ? (
        <MenuSheet
          title={name}
          rows={[{label: 'Copy private file path', iconPath: 'titlebar/copy.svg', command: {type: 'copyText'}}]}
          onClose={() => setOpen(false)}
          onCommand={() => { void Clipboard.setStringAsync(path); }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%', alignSelf: 'flex-start', borderWidth: 1, borderRadius: 9, padding: 6, gap: 6 },
  label: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 8 },
  words: { flexShrink: 1 },
  icon: { alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 6 },
  name: { fontSize: 13, lineHeight: 17, fontWeight: '500' },
  detail: { fontSize: 11, lineHeight: 14 },
  remove: { alignItems: 'center', justifyContent: 'center', width: 28, height: 32 },
});
