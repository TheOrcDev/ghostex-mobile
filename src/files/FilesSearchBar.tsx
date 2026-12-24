/**
 * Files' search field and the switch under it: what is typed is looked for in the files' names or in the words in
 * them. With `onBack` it is the screen's top row while searching, in place of the title.
 *
 * CDXC:Docs 2026-12-24 DECISION: User picked "Search bar on top, wide switch under it" from the pictures, after "i really hate this filter/search at the top here": the search takes the place of the title, a full-width switch picks file names or words in files, and the file type filter stands in the ⋯ menu instead of a funnel inside the field.
 */

import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import WideSwitch from '../components/common/WideSwitch';
import { SearchGlyph, XGlyph } from '../components/sessions/icons';
import { ChevronLeftIcon } from '../components/terminal/icons';
import { DocsCopy } from '../copy';
import { GhostexStrokeWidth } from '../theme/palette';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import type { SearchIn } from './textSearch';

export function FilesSearchBar({
  query,
  onChange,
  onFocusChange,
  onBack,
}: {
  query: string;
  onChange: (query: string) => void;
  onFocusChange?: (focused: boolean) => void;
  /** Ends the search and brings the title back; without it the field stands under the screen's own title. */
  onBack?: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <View style={[styles.row, onBack === undefined ? styles.rowInside : styles.rowOnTop]}>
      {onBack === undefined ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={DocsCopy.closeSearch}
          onPress={onBack}
          style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
        >
          <ChevronLeftIcon size={24} color={appearance.foreground} />
        </Pressable>
      )}
      <View style={styles.field}>
        <SearchGlyph size={18} color={appearance.muted} />
        <TextInput
          keyboardAppearance={appearance.light ? 'light' : 'dark'}
          style={styles.input}
          value={query}
          onChangeText={onChange}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          autoFocus={onBack !== undefined}
          placeholder={DocsCopy.searchPlaceholder}
          placeholderTextColor={appearance.muted}
          accessibilityLabel={DocsCopy.searchPlaceholder}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          clearButtonMode="never"
          returnKeyType="search"
        />
        {query.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={DocsCopy.clearSearch}
            onPress={() => onChange('')}
            style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
          >
            <XGlyph size={17} color={appearance.muted} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** File names, or the words in the files. */
export function SearchInSwitch({ value, onChange }: { value: SearchIn; onChange: (value: SearchIn) => void }) {
  return (
    <View style={switchStyles.box}>
      <WideSwitch
        items={[
          { key: 'names', label: DocsCopy.searchNames },
          { key: 'text', label: DocsCopy.searchText },
        ]}
        selected={value}
        onSelect={onChange}
        accessibilityLabel={DocsCopy.searchInLabel}
      />
    </View>
  );
}

/** The picked file types, said once above the list they shorten, with an × that lists every file again. */
export function PickedTypes({ text, onClear }: { text: string; onClear: () => void }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <View style={styles.types}>
      <Text style={styles.typesText} numberOfLines={2}>
        {text}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={DocsCopy.showEveryType}
        onPress={onClear}
        style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
      >
        <XGlyph size={16} color={appearance.muted} />
      </Pressable>
    </View>
  );
}

const switchStyles = StyleSheet.create({ box: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 6 } });

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', paddingRight: 12 },
    rowOnTop: { height: 52 },
    rowInside: { paddingLeft: 12, paddingTop: 8, paddingBottom: 4 },
    icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    pressed: { opacity: 0.6 },
    field: {
      flex: 1,
      minWidth: 0,
      height: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      paddingLeft: 12,
      borderRadius: 12,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      backgroundColor: appearance.card,
    },
    input: { flex: 1, minWidth: 0, height: 44, color: appearance.foreground, fontSize: 16, paddingVertical: 0 },
    types: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 4 },
    typesText: { flex: 1, color: appearance.muted, fontSize: 13, lineHeight: 18 },
  });
