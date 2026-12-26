/**
 * Settings › Permissions › Allowed folders: folders outside a project where Autopilot may change and delete files,
 * on the computer picked on Settings › Permissions (settings/allowedFolders.ts has the user's decision). × removes a
 * folder at once; Add folder opens a field for a path on that computer, saved when it is sent.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { maskHomePath } from '../../broadcast/mask';
import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { PlusGlyph, XGlyph } from '../../components/sessions/icons';
import { PermissionsCopy } from '../../copy/permissions';
import { machineName } from '../../machines/store';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { readAllowedFolders, saveAllowedFolders, type AllowedFoldersReading } from '../../settings/allowedFolders';
import { useSettingsComputer } from '../../settings/settingsComputer';
import { useAppearance } from '../../theme/useAppearance';
import { openAddComputer } from './openAddComputer';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  NoticeCard,
  type RowCardSpec,
  RowWithCard,
  SettingsGroup,
  SettingsScreenLayout,
  useRowStyle,
  useSettingsStyles,
} from './SettingsControls';

const copy = PermissionsCopy.allowedFolders;

export default function AllowedFoldersPage() {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const { machine } = useSettingsComputer();
  const [reading, setReading] = useState<AllowedFoldersReading | null>(null);
  /** The path being typed, or null while no field is open. */
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Why the last change failed, and the folder it removed (null: adding one); its card sits in that folder's row,
  // or in the Add folder row.
  const [error, setError] = useState<{ removed: string | null; message: string } | null>(null);

  const machineId = machine?.id ?? null;
  useEffect(() => {
    setReading(null);
    setError(null);
    setDraft(null);
    if (machine === null) return;
    let live = true;
    void readAllowedFolders(machine).then((next) => live && setReading(next));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId]);

  // Folder paths name the computer's user, and errors carry paths: in Broadcast mode the home folder is drawn as `~`
  // and the rest is masked like any drawn text. Saving and removing keep the real paths.
  const broadcastMode = useBroadcastMode();
  const pathShown = (path: string): string => (broadcastMode ? maskHomePath(path) : path);
  const listedFolders = reading?.kind === 'values' ? reading.folders : [];
  const masked = useWasmMaskedTexts([
    ...listedFolders.map(pathShown),
    error?.message ?? '',
    reading?.kind === 'failed' ? reading.message : '',
  ]);

  if (machine === null)
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="device-desktop"
          title="No computer yet"
          detail={PermissionsCopy.noComputers}
          action={{ label: 'Add a computer', onPress: openAddComputer }}
        />
      </SettingsScreenLayout>
    );

  const computer = machineName(machine);
  const folders = reading?.kind === 'values' ? reading.folders : [];

  const save = async (next: string[], added: string | null, removed: string | null = null) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const answer = await saveAllowedFolders(machine, next);
    setBusy(false);
    if (answer.kind === 'failed') {
      setError({ removed, message: answer.message });
      void readAllowedFolders(machine).then(setReading);
      return;
    }
    setReading(answer);
    // The computer drops a folder it can't allow (the top folder of the disk, the home folder itself).
    if (added !== null && answer.kind === 'values' && answer.folders.length <= folders.length) {
      setError({ removed: null, message: copy.refused });
      return;
    }
    setDraft(null);
  };

  const add = () => {
    const path = (draft ?? '').trim();
    if (path.length === 0) {
      setDraft(null);
      return;
    }
    // Already in the list as typed: nothing to save.
    if (folders.includes(path.replace(/[\\/]+$/, ''))) {
      setDraft(null);
      return;
    }
    void save([...folders, path], path);
  };

  const errorCard: RowCardSpec | null =
    error === null ? null : { tone: 'error', title: copy.failed, detail: masked(error.message) };
  // A folder whose removal failed and that is still listed holds the card; anything else goes to Add folder.
  const errorFolder = error?.removed != null && folders.includes(error.removed) ? error.removed : null;

  return (
    <SettingsScreenLayout intro={copy.intro(computer)}>
      {/* The list is hidden after a read that failed: a failed change then says so here. */}
      {error !== null && reading?.kind !== 'values' ? (
        <NoticeCard tone="error" title={copy.failed} detail={masked(error.message)} />
      ) : null}
      {reading?.kind === 'failed' ? (
        <NoticeCard
          tone="error"
          title="Couldn't read the folders"
          detail={masked(reading.message)}
          action={{ label: 'Try again', onPress: () => void readAllowedFolders(machine).then(setReading) }}
        />
      ) : null}
      {reading?.kind === 'unsupported' ? (
        <NoticeCard
          title="Update Ghostex first"
          detail={`Update Ghostex on ${computer} to set allowed folders from the phone.`}
        />
      ) : null}
      {reading?.kind === 'values' ? (
        <SettingsSection name="settings:permissions:allowed-folders">
          {folders.length === 0 && draft === null ? <Caption>{copy.empty}</Caption> : null}
          <SettingsGroup>
            {folders.map((folder) => (
              <RowWithCard key={folder} card={folder === errorFolder ? errorCard : null}>
                <FramedRow>
                  <Text style={[styles.rowLabel, local.path]} numberOfLines={1} ellipsizeMode="middle">
                    {masked(pathShown(folder))}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={copy.remove(masked(pathShown(folder)))}
                    disabled={busy}
                    hitSlop={8}
                    style={local.remove}
                    onPress={() =>
                      void save(
                        folders.filter((entry) => entry !== folder),
                        null,
                        folder,
                      )
                    }
                  >
                    <XGlyph size={14} color={appearance.mutedGlyph} />
                  </Pressable>
                </FramedRow>
              </RowWithCard>
            ))}
            {draft !== null ? (
              <FramedRow>
                <TextInput
                  keyboardAppearance={appearance.light ? 'light' : 'dark'}
                  accessibilityLabel={copy.entry}
                  autoFocus
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!busy}
                  returnKeyType="done"
                  placeholder={copy.placeholder}
                  placeholderTextColor={appearance.muted}
                  style={[styles.rowLabel, local.field]}
                  value={draft}
                  onChangeText={setDraft}
                  onSubmitEditing={add}
                  onBlur={() => {
                    // An empty field is not kept once it is no longer being written.
                    if ((draft ?? '').trim().length === 0) setDraft(null);
                  }}
                />
              </FramedRow>
            ) : null}
            <RowWithCard card={error !== null && errorFolder === null ? errorCard : null}>
              <AddFolderRow busy={busy} onPress={() => (draft === null ? setDraft('') : add())} />
            </RowWithCard>
          </SettingsGroup>
          <Caption>{copy.footer(computer)}</Caption>
        </SettingsSection>
      ) : null}
    </SettingsScreenLayout>
  );
}

/** A hand-built row, without its own card while a `RowWithCard` frame holds it. */
function FramedRow({ children }: { children: ReactNode }) {
  return <View style={useRowStyle()}>{children}</View>;
}

function AddFolderRow({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const row = useRowStyle();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copy.add}
      disabled={busy}
      style={({ pressed }) => [row, local.add, pressed ? styles.rowPressed : null]}
      onPress={onPress}
    >
      <PlusGlyph size={18} color={appearance.foreground} />
      <Text style={styles.rowLabel}>{copy.add}</Text>
    </Pressable>
  );
}

const local = StyleSheet.create({
  path: { flex: 1 },
  field: { flex: 1, minHeight: 32, paddingVertical: 4, paddingHorizontal: 0 },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  add: { justifyContent: 'flex-start' },
});
