import { useAppearance } from '../../theme/useAppearance';
import { useMemo, useState } from 'react';
import { Image, Pressable, Text, TextInput, View } from 'react-native';

import { WorldGlyph } from '../../components/sessions/icons';

import { groupPorts, type PortListRow, type PortSectionId } from '../../webPreview/portSections';
import type { RemoteListeningPort } from '../../webPreview/ports';
import { isPortShareBlocked } from '../../sharing/api';
import { useWebPreviewStyles } from './styles';
import { Masked } from '../../broadcast/Masked';
import { useWasmMaskedTexts } from '../../broadcast/wasmMask';

export function PortSections({
  ports,
  onOpen,
  canShare = false,
  sharedPorts,
  onShare,
}: {
  ports: RemoteListeningPort[];
  onOpen: (entry: RemoteListeningPort) => void;
  canShare?: boolean;
  sharedPorts?: ReadonlySet<number>;
  onShare?: (entry: RemoteListeningPort, title: string) => void;
}) {
  const appearance = useAppearance();
  const styles = useWebPreviewStyles();
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<PortSectionId>>(() => new Set(['services', 'other']));
  const [searchCollapsed, setSearchCollapsed] = useState<Set<PortSectionId>>(() => new Set());
  const sections = useMemo(() => groupPorts(ports, query), [ports, query]);
  return (
    <View style={styles.portSections}>
      <TextInput
        keyboardAppearance={appearance.light ? 'light' : 'dark'}
        value={query}
        onChangeText={(value) => {
          setQuery(value);
          setSearchCollapsed(new Set());
        }}
        style={styles.portSearch}
        placeholder="Find a page, process, or port"
        placeholderTextColor={appearance.muted}
        accessibilityLabel="Search pages and ports"
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
      />
      {sections.length === 0 ? <Text style={styles.emptyRow}>No matching pages or ports.</Text> : null}
      {sections.map((section) => {
        const searching = query.trim().length > 0;
        const expanded = !(searching ? searchCollapsed : collapsed).has(section.id);
        return (
          <View key={section.id} style={styles.listSection}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${section.title}, ${section.rows.length}`}
              accessibilityState={{ expanded }}
              style={styles.portSectionHeader}
              onPress={() => {
                const update = searching ? setSearchCollapsed : setCollapsed;
                update((current) => {
                  const next = new Set(current);
                  if (expanded) next.add(section.id);
                  else next.delete(section.id);
                  return next;
                });
              }}
            >
              <Text style={styles.sectionChevron}>{expanded ? '▾' : '▸'}</Text>
              <View style={styles.portRowBody}>
                <Text style={styles.portSectionTitle}>{section.title}</Text>
                <Text style={styles.portRowDescription}>{section.description}</Text>
              </View>
              <Text style={styles.portSectionCount}>{section.rows.length}</Text>
            </Pressable>
            {expanded
              ? section.rows.map((row) => (
                  <PortRow
                    key={row.entry.port}
                    row={row}
                    onOpen={onOpen}
                    canShare={canShare}
                    shared={sharedPorts?.has(row.entry.port) === true}
                    onShare={onShare}
                  />
                ))
              : null}
          </View>
        );
      })}
    </View>
  );
}

function PortRow({
  row,
  onOpen,
  canShare,
  shared,
  onShare,
}: {
  row: PortListRow;
  onOpen: (entry: RemoteListeningPort) => void;
  canShare: boolean;
  shared: boolean;
  onShare?: (entry: RemoteListeningPort, title: string) => void;
}) {
  const appearance = useAppearance();
  const styles = useWebPreviewStyles();
  const [failedIcon, setFailedIcon] = useState<string | null>(null);
  const icon = row.entry.web?.faviconDataUrl;
  const blocked = isPortShareBlocked(row.entry.port, row.entry.command);
  const process = [row.entry.command, row.entry.pid === null ? null : `PID ${row.entry.pid}`]
    .filter(Boolean)
    .join(' · ');
  const green = appearance.light ? '#168049' : '#34d399';
  // Page titles and addresses are the user's own; the labels carry them too.
  const masked = useWasmMaskedTexts([row.title, row.address]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${masked(row.title)}, ${masked(row.address)}`}
      onPress={() => onOpen(row.entry)}
      style={({ pressed }) => [styles.portRow, styles.portRowDivided, pressed && styles.portRowPressed]}
    >
      <View style={styles.portRowIcon}>
        {icon && icon !== failedIcon ? (
          <Image source={{ uri: icon }} style={styles.portFavicon} onError={() => setFailedIcon(icon)} />
        ) : /storybook/i.test(row.title) ? (
          <Text style={styles.storybookIcon}>S</Text>
        ) : (
          <WorldGlyph size={16} color={appearance.muted} />
        )}
      </View>
      <View style={styles.portRowBody}>
        <Text numberOfLines={2} style={styles.portPageTitle}>
          {masked(row.title)}
        </Text>
        <Text numberOfLines={1} style={styles.portAddress}>
          {masked(row.address)}
        </Text>
        <Text numberOfLines={2} style={styles.portRowDescription}>
          <Masked text={row.description} />
        </Text>
        {process ? (
          <Text numberOfLines={1} style={styles.portRowDescription}>
            <Masked text={process} />
          </Text>
        ) : null}
      </View>
      {canShare && onShare && blocked === null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={shared ? `Manage shared link for ${masked(row.title)}` : `Share ${masked(row.title)}`}
          hitSlop={6}
          onPress={(event) => {
            event.stopPropagation();
            onShare(row.entry, row.title);
          }}
          style={({ pressed }) => [
            styles.pillButton,
            shared && {
              borderColor: `${green}55`,
              backgroundColor: `${green}20`,
            },
            pressed && styles.pillButtonPressed,
          ]}
        >
          <Text style={[styles.pillButtonLabel, shared && { color: green }]}>
            {shared ? 'Shared' : 'Share'}
          </Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}
