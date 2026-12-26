/**
 * The search at the top of the Settings list, like the desktop Settings' "Search settings": typing lists the
 * settings it finds on every Settings page (settingsSearchIndex.ts), each with its name, where it is and a short
 * description; a tap opens that page at the setting, which flashes briefly (SettingsSearchAnchor.tsx).
 *
 * The words typed stay while Settings is open, so Back from a result shows the same results; leaving Settings clears
 * them (`clearSettingsSearch`). In two columns both lists share them.
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Fragment, useMemo } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { create } from 'zustand';

import Chevron from '../../../components/common/Chevron';
import { SearchGlyph, XGlyph } from '../../../components/sessions/icons';
import { SettingsSearchCopy } from '../../../copy';
import type { RootStackParamList } from '../../../navigation/types';
import { useSettingsComputer } from '../../../settings/settingsComputer';
import { GhostexRadii, GhostexStrokeWidth } from '../../../theme/palette';
import { useAppearance } from '../../../theme/useAppearance';
import { settingsPageSide, type SettingsPageId, type SettingsSide } from '../pages';
import { Caption, SectionHeader, SettingsGroup, useRowStyle, useSettingsStyles } from '../SettingsControls';
import { ComputerOnlyResults } from './ComputerOnlyResults';
import { searchComputerOnlySettings } from './computerOnlySettings';
import { searchTrim } from './fuzzyMatch';
import type { SettingsSearchResult } from './settingsSearchIndex';
import type { SettingsSearchFocus } from './settingsSearchFocus';
import { useSettingsResults } from './useSettingsResults';

const useSettingsSearchStore = create<{ query: string; setQuery: (query: string) => void }>((set) => ({
  query: '',
  setQuery: (query) => set({ query }),
}));

/** Empties the search; Settings calls it when it closes. */
export function clearSettingsSearch(): void {
  useSettingsSearchStore.getState().setQuery('');
}

/** Whether the list shows search results instead of its pages. */
export function useSettingsSearching(): boolean {
  return useSettingsSearchStore((state) => searchTrim(state.query) !== '');
}

export function SettingsSearchField() {
  const appearance = useAppearance();
  const query = useSettingsSearchStore((state) => state.query);
  const setQuery = useSettingsSearchStore((state) => state.setQuery);
  return (
    <View style={[local.search, { backgroundColor: appearance.field, borderColor: appearance.border }]}>
      <SearchGlyph size={16} color={appearance.mutedGlyph} />
      <TextInput
        keyboardAppearance={appearance.light ? 'light' : 'dark'}
        style={[local.searchInput, { color: appearance.foreground }]}
        value={query}
        onChangeText={setQuery}
        placeholder={SettingsSearchCopy.placeholder}
        placeholderTextColor={appearance.muted}
        accessibilityLabel={SettingsSearchCopy.placeholder}
        autoCapitalize='none'
        autoCorrect={false}
        spellCheck={false}
        clearButtonMode='never'
        returnKeyType='search'
        // Search keeps the results and puts the keyboard away, so the whole list can be read.
        onSubmitEditing={() => Keyboard.dismiss()}
      />
      {query.length > 0 ? (
        <Pressable
          accessibilityRole='button'
          accessibilityLabel={SettingsSearchCopy.clear}
          style={local.clear}
          onPress={() => setQuery('')}
        >
          <XGlyph size={14} color={appearance.mutedGlyph} />
        </Pressable>
      ) : null}
    </View>
  );
}

function ResultRow({ result, onPress }: { result: SettingsSearchResult; onPress: () => void }) {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  return (
    <Pressable
      accessibilityRole='button'
      accessibilityLabel={SettingsSearchCopy.resultLabel(result.title, result.breadcrumb)}
      accessibilityHint={result.description === '' ? undefined : result.description}
      style={({ pressed }) => [row, pressed && styles.rowPressed]}
      onPress={onPress}
    >
      <View style={styles.linkText}>
        <Text style={styles.linkTitle}>{result.title}</Text>
        <Text style={[styles.linkDescription, styles.linkDescriptionAccent]} numberOfLines={1}>
          {result.breadcrumb}
        </Text>
        {result.description !== '' ? (
          <Text style={styles.linkDescription} numberOfLines={2}>
            {result.description}
          </Text>
        ) : null}
      </View>
      <Chevron />
    </Pressable>
  );
}

/** The screens outside Settings it finds, Automations and a computer's own page, are about the computer. */
function resultSide(result: SettingsSearchResult): SettingsSide {
  return result.page === undefined ? 'computer' : settingsPageSide(result.page);
}

/** What the search finds among `pages` (the pages the list shows), or "No settings match". */
export function SettingsSearchResults({
  pages,
  onOpen,
  onOpenScreen,
}: {
  pages: readonly SettingsPageId[];
  onOpen: (page: SettingsPageId, focus?: SettingsSearchFocus) => void;
  onOpenScreen?: (route: 'Automations') => void;
}) {
  const styles = useSettingsStyles();
  const query = useSettingsSearchStore((state) => state.query);
  const results = useSettingsResults(query, pages);
  const computerOnly = useMemo(() => searchComputerOnlySettings(query), [query]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { machine } = useSettingsComputer();

  // The side with the best match first.
  const sides = [...new Set(results.map(resultSide))];
  const openResult = (result: SettingsSearchResult): void => {
    Keyboard.dismiss();
    if (result.route === 'ComputerPage') {
      if (machine === null) onOpen('devices');
      else navigation.navigate('MachineForm', { machineId: machine.id, at: 'power' });
    } else if (result.route !== undefined) onOpenScreen?.(result.route);
    else if (result.page !== undefined) {
      onOpen(result.page, result.focus === undefined ? undefined : { ...result.focus, at: Date.now() });
    }
  };

  if (results.length === 0 && computerOnly.length === 0) {
    return (
      <View style={local.empty} accessibilityLiveRegion='polite'>
        <Text style={styles.cardLabel}>{SettingsSearchCopy.noMatches}</Text>
        <Caption>{SettingsSearchCopy.noMatchesHint}</Caption>
      </View>
    );
  }
  return (
    <>
      <Text style={styles.caption} accessibilityLiveRegion="polite">
        {SettingsSearchCopy.count(results.length + computerOnly.length)}
      </Text>
      {sides.map((side) => (
        <Fragment key={side}>
          <SectionHeader title={side === 'phone' ? 'This phone' : 'Computer'} />
          <SettingsGroup>
            {results
              .filter((result) => resultSide(result) === side)
              .map((result) => (
                <ResultRow key={result.key} result={result} onPress={() => openResult(result)} />
              ))}
          </SettingsGroup>
        </Fragment>
      ))}
      {/* Another word starts again: its rows closed, and nothing opened yet. */}
      <ComputerOnlyResults key={query} settings={computerOnly} />
    </>
  );
}

const local = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingLeft: 12,
    borderRadius: GhostexRadii.row,
    borderWidth: GhostexStrokeWidth,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
  },
  clear: {
    width: 44,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: 28,
  },
});
