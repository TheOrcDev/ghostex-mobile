/**
 * Add skill in Settings › Agents Hub: search skills.sh, paste a GitHub link, or write your own; then a look at the
 * skill (what it does, its SKILL.md), Where (every project or only this one), and one button that names the
 * destination. The toast after it says how to use the skill.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { showToast } from '../../../components/common/appToast';
import PromptDialog from '../../../components/common/PromptDialog';
import { AgentsHubCopy } from '../../../copy/agentsHub';
import { t } from '../../../i18n';
import {
  addAgentsHubSkill,
  previewAgentsHubSkill,
  searchAgentsHubSkills,
  type HubAnswer,
  type HubPreview,
  type HubSearchResult,
  type HubSkillSource,
} from '../../../settings/agentsHub';
import { useAppearance } from '../../../theme/useAppearance';
import { SettingsSection } from '../SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  SectionHeader,
  SegmentedRow,
  SettingsGroup,
  useSettingsStyles,
} from '../SettingsControls';
import { HubButton, HubRow, SearchField, TextBox, useHub, ViewTitle } from './parts';

/** Typing pauses this long before skills.sh is asked. */
const SEARCH_PAUSE_MS = 400;

type Where = 'shared' | 'project';

function installsText(count: number | null): string {
  if (count === null) return '';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (count >= 1_000) return `${Math.round(count / 1_000)}K`;
  return String(count);
}

/** Where a new skill goes: every project, or only the project the Hub shows (when it shows one). */
function WhereChoice({ where, onChange }: { where: Where; onChange: (where: Where) => void }) {
  const { projectPath, projectName } = useHub();
  if (projectPath === null) return null;
  return (
    <>
      <SectionHeader title={AgentsHubCopy.where} />
      <SegmentedRow
        label={AgentsHubCopy.where}
        options={[
          { value: 'shared', label: AgentsHubCopy.everyProjectChoice },
          { value: 'project', label: AgentsHubCopy.onlyProject(projectName ?? '') },
        ]}
        value={where}
        onChange={onChange}
      />
    </>
  );
}

/** A SKILL.md without its front matter: the title above already shows the name and what it's for (the desktop's `skill_body`). */
function skillBody(content: string): string {
  if (!content.startsWith('---')) return content;
  const end = content.indexOf('\n---', 3);
  if (end < 0) return content;
  return content.slice(end + 4).replace(/^[\r\n]+/, '');
}

function destinationLabel(where: Where, projectName: string | null): string {
  return where === 'project' && projectName !== null
    ? AgentsHubCopy.addToProject(projectName)
    : AgentsHubCopy.addToEvery;
}

export function AddSkillView() {
  const { machine, open } = useHub();
  const appearance = useAppearance();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<HubAnswer<HubSearchResult[]> | null>(null);
  const [searching, setSearching] = useState(false);
  const [pasting, setPasting] = useState(false);
  const asked = useRef('');

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(null);
      setSearching(false);
      return undefined;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      asked.current = trimmed;
      void searchAgentsHubSkills(machine, trimmed).then((answer) => {
        if (asked.current !== trimmed) return;
        setResults(answer);
        setSearching(false);
      });
    }, SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [machine, query]);

  return (
    <>
      <ViewTitle title={AgentsHubCopy.addTitle} detail={AgentsHubCopy.addDetail} />
      <SearchField value={query} onChange={setQuery} placeholder={AgentsHubCopy.searchSkillsSh} />
      {searching ? <ActivityIndicator color={appearance.muted} /> : null}
      {!searching && results?.kind === 'failed' ? (
        <NoticeCard tone="error" title={AgentsHubCopy.previewFailed} detail={results.message} />
      ) : null}
      {!searching && results?.kind === 'ok' ? (
        <SettingsSection name="settings:agentsHub:add:results">
          <SectionHeader title={AgentsHubCopy.onSkillsSh} />
          {results.value.length > 0 ? (
            <SettingsGroup>
              {results.value.map((result) => (
                <HubRow
                  key={result.id}
                  title={result.name}
                  description={
                    result.installs === null
                      ? result.source
                      : AgentsHubCopy.installs(result.source, installsText(result.installs))
                  }
                  chevron
                  onPress={() => open({ kind: 'preview', source: { kind: 'skillsSh', id: result.id } })}
                />
              ))}
            </SettingsGroup>
          ) : null}
          {results.value.length === 0 ? <Caption>{AgentsHubCopy.noResults}</Caption> : null}
        </SettingsSection>
      ) : null}
      <SettingsSection name="settings:agentsHub:add:other">
        <SettingsGroup>
          <LinkRow
            title={AgentsHubCopy.pasteLink}
            help={AgentsHubCopy.pasteLinkDetail}
            onPress={() => setPasting(true)}
          />
          <LinkRow
            title={AgentsHubCopy.writeOwn}
            help={AgentsHubCopy.writeOwnDetail}
            onPress={() => open({ kind: 'write' })}
          />
        </SettingsGroup>
      </SettingsSection>
      <PromptDialog
        visible={pasting}
        title={AgentsHubCopy.pasteLink}
        body={AgentsHubCopy.pasteLinkDetail}
        placeholder={AgentsHubCopy.pastePlaceholder}
        confirmLabel={AgentsHubCopy.pasteConfirm}
        onSubmit={(value) => {
          const url = value.trim();
          if (url.length === 0) return;
          setPasting(false);
          open({ kind: 'preview', source: { kind: 'url', url } });
        }}
        onCancel={() => setPasting(false)}
      />
    </>
  );
}

export function PreviewView({ source }: { source: HubSkillSource }) {
  const { machine, projectPath, projectName, home, reload } = useHub();
  const appearance = useAppearance();
  const [preview, setPreview] = useState<HubAnswer<HubPreview> | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [where, setWhere] = useState<Where>('shared');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const read = useCallback(async () => {
    setPreview(null);
    setPreview(await previewAgentsHubSkill(machine, source));
  }, [machine, source]);

  useEffect(() => {
    void read();
  }, [read]);

  if (preview === null) return <ActivityIndicator color={appearance.muted} style={{ marginTop: 16 }} />;
  if (preview.kind !== 'ok' || preview.value.skills.length === 0) {
    return (
      <NoticeCard
        tone="error"
        title={AgentsHubCopy.previewFailed}
        detail={preview.kind === 'failed' ? preview.message : null}
        action={{ label: AgentsHubCopy.tryAgain, onPress: () => void read() }}
      />
    );
  }
  const { repository, skills } = preview.value;
  const chosen = skills.length === 1 ? skills[0] : (skills.find((skill) => skill.folder === folder) ?? null);
  if (chosen === null) {
    return (
      <>
        <ViewTitle title={AgentsHubCopy.pickOne} detail={AgentsHubCopy.pickOneDetail(repository)} />
        <SettingsSection name="settings:agentsHub:preview:pick">
          {skills.map((skill) => (
            <HubRow
              key={skill.folder}
              title={skill.name}
              description={skill.description || skill.folder}
              chevron
              onPress={() => setFolder(skill.folder)}
            />
          ))}
        </SettingsSection>
      </>
    );
  }

  const add = async () => {
    setAdding(true);
    setAddError(null);
    const answer = await addAgentsHubSkill(machine, source, chosen.folder || null, where, projectPath);
    setAdding(false);
    if (answer.kind !== 'ok') {
      setAddError(answer.kind === 'failed' ? answer.message : AgentsHubCopy.addFailed);
      return;
    }
    const name = answer.value.name || chosen.name;
    showToast(AgentsHubCopy.ready(name), { title: AgentsHubCopy.readyTitle });
    reload();
    home();
  };

  return (
    <>
      <ViewTitle title={chosen.name} detail={[repository, chosen.description].filter(Boolean).join(' · ')} />
      <SettingsSection name="settings:agentsHub:preview:inside">
        <SectionHeader title={AgentsHubCopy.whatsInside} />
        <Caption>{AgentsHubCopy.fileCount(chosen.fileCount)}</Caption>
        <TextBox label="SKILL.md" text={skillBody(chosen.content)} maxHeight={360} markdown />
      </SettingsSection>
      <WhereChoice where={where} onChange={setWhere} />
      {addError !== null ? <NoticeCard tone="error" title={AgentsHubCopy.addFailed} detail={addError} /> : null}
      <View style={styles.action}>
        <HubButton
          label={destinationLabel(projectPath === null ? 'shared' : where, projectName)}
          primary
          busy={adding}
          onPress={() => void add()}
        />
      </View>
    </>
  );
}

export function WriteView() {
  const { machine, projectPath, projectName, open, reload } = useHub();
  const settingsStyles = useSettingsStyles();
  const appearance = useAppearance();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [where, setWhere] = useState<Where>('shared');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cleanName = name.trim();
  const valid = /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(cleanName);

  const add = async () => {
    setAdding(true);
    setError(null);
    const answer = await addAgentsHubSkill(
      machine,
      { kind: 'new', name: cleanName, description: description.trim() },
      null,
      projectPath === null ? 'shared' : where,
      projectPath,
    );
    setAdding(false);
    if (answer.kind !== 'ok') {
      setError(answer.kind === 'failed' ? answer.message : AgentsHubCopy.addFailed);
      return;
    }
    const added = answer.value.name || cleanName;
    showToast(AgentsHubCopy.ready(added), { title: AgentsHubCopy.readyTitle });
    reload();
    if (answer.value.skillFile.length > 0) {
      open(
        { kind: 'editor', path: answer.value.skillFile, title: `${added}/SKILL.md`, strip: null },
        { fromHome: true },
      );
    }
  };

  const field = [settingsStyles.input, { color: appearance.foreground }];
  return (
    <>
      <ViewTitle title={AgentsHubCopy.writeTitle} detail={AgentsHubCopy.writeOwnDetail} />
      <Text style={settingsStyles.sectionHeader}>{t(AgentsHubCopy.nameLabel)}</Text>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder={t(AgentsHubCopy.namePlaceholder)}
        placeholderTextColor={appearance.muted}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={t(AgentsHubCopy.nameLabel)}
        style={field}
      />
      <Caption>{AgentsHubCopy.nameHint}</Caption>
      <Text style={settingsStyles.sectionHeader}>{t(AgentsHubCopy.descriptionLabel)}</Text>
      <TextInput
        value={description}
        onChangeText={setDescription}
        placeholder={t(AgentsHubCopy.descriptionPlaceholder)}
        placeholderTextColor={appearance.muted}
        multiline
        textAlignVertical="top"
        accessibilityLabel={t(AgentsHubCopy.descriptionLabel)}
        style={[field, styles.description]}
      />
      <WhereChoice where={where} onChange={setWhere} />
      {error !== null ? <NoticeCard tone="error" title={AgentsHubCopy.addFailed} detail={error} /> : null}
      <View style={styles.action}>
        <HubButton
          label={destinationLabel(projectPath === null ? 'shared' : where, projectName)}
          primary
          busy={adding}
          disabled={!valid || description.trim().length === 0}
          onPress={() => void add()}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  action: { marginTop: 14 },
  description: { minHeight: 88, paddingTop: 10 },
});
