/**
 * Settings > Updates: what runs now first, then where the release notes are, then the details.
 *
 * The top card names the Ghostex version the phone really runs (the over-the-air update's, else the app's own),
 * when it last checked, and the one button that fits: Check for updates, Restart to update (a newer update is
 * downloaded), or the newer app's action (Download and install for the GitHub APK, the store page for the others).
 * Under it, Release notes on GitHub opens the releases page in the browser. Details lists the app build, where it
 * came from, and the running update's date, id, commits and what's new. A build without the update server
 * (development) shows the app only.
 *
 * CDXC:Updates 2026-11-12 DECISION: the user, on the GitHub APK 11.4.0 with two updates applied:
 * "I can't see the actual OTA update version here. I see the same version three times. This is
 * useless." The page names the running update (date, id, commits, what's new) instead of repeating
 * the app version, and offers the action that fits where the app came from.
 *
 * CDXC:Updates 2026-12-04 DECISION: the user, on the GitHub APK 12.5.0 running the 12.9.0 update, read "you have
 * the newest update and app" while GitHub had 12.9.0: "Why is it not telling me about newer ghostex versions?" and
 * "please make this page link to the github of ghostex (releases page) so i can see the changelog there". They
 * picked design B (Q382, "what you run, first"): the top card says the version really running and, when a newer
 * release came over the air, that there is no app to reinstall; a Release notes on GitHub row sits right under
 * it; no accent-coloured text.
 * SEE-ALSO: src/updates/updateNotice.ts (the Sessions screen's Update button),
 * tooling/release-mobile/ota-publish.mjs (what an update carries in `extra.ghostex`).
 */

import * as Application from 'expo-application';
import { useUpdates } from 'expo-updates';
import type { ReactNode } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { SetupButton } from '../../components/onboarding/SetupPrimitives';
import { useAppearance } from '../../theme/useAppearance';
import { formatByteSize, GITHUB_REPO, isNewerVersion } from '../../updates/androidSelfUpdate';
import {
  availableUpdate,
  checksForNewApp,
  useAppUpdateStore,
  type CheckForUpdatesResult,
  type NewApp,
  type UpdateCheckState,
  type UpdateDownloadState,
} from '../../updates/appUpdateStore';
import { InstallSourceCopy, StoreButtonCopy } from '../../updates/installSource';
import {
  OTA_ENABLED,
  restartToApplyUpdate,
  useDownloadedUpdate,
  useRunningUpdate,
  type UpdateDetails,
} from '../../updates/overTheAir';
import { SettingsSection } from './SectionBoundary';
import { LinkRow, NoticeCard, SectionHeader, SettingsScreenLayout, useSettingsStyles } from './SettingsControls';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';

/** Every Ghostex release and its changes, on GitHub. */
export const RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;

const UpdatesCopy = {
  current: (version: string) => (version === '' ? 'Ghostex' : `Ghostex ${version}`),
  readyTitle: (version: string | null) =>
    version === null ? 'A newer update is ready' : `Ghostex ${version} is ready`,
  readyDetail: (current: string) =>
    current === ''
      ? 'Downloaded over the air. Applies automatically after a break, or restart now.'
      : `Downloaded over the air. You're on ${current} until your next break or restart.`,
  newAppTitle: (version: string) => `Ghostex ${version} needs a new app`,
  newAppDetail: (current: string) =>
    current === ''
      ? "Its changes can't arrive over the air."
      : `Its changes can't arrive over the air. You're on ${current}.`,
  newest: 'The newest version.',
  cameOverTheAir: "It came over the air, so there's no app to reinstall.",
  rollback: 'The app goes back to its built-in code at the next start.',
  checked: (when: string) => `Checked ${when}.`,
  checking: 'Checking the update server and for a newer app…',
  downloading: (percent: number | null) =>
    percent === null ? 'Downloading a newer update…' : `Downloading a newer update… ${percent}%`,
  releasesTitle: 'Release notes on GitHub',
  releasesDetail: 'What changed in each version of Ghostex',
  detailsHeader: 'Details',
  appBuildLabel: 'App build',
  sourceLabel: 'Installed from',
  updateLabel: 'Update',
  builtIn: 'Built in',
  builtInHint: 'The code inside the app. An update replaces it on the next start.',
  update: (at: Date | null) => (at === null ? 'An update' : formatDateTime(at)),
  idLabel: 'Update id',
  commitsLabel: 'Built from',
  whatsNew: "What's new",
  noServer: 'This build has no update server: it runs the code it was built with.',
  restartButton: 'Restart to update',
  updateErrorTitle: "Couldn't check for updates",
  updateErrorDetail: (message: string | null) => message ?? 'The update server did not answer.',
  appErrorTitle: "Couldn't look for a newer app",
  publishingTitle: (version: string) => `The Android app for ${version} is still being published.`,
  publishingDetail: 'It shows up here, ready to install, as soon as it is published.',
  downloadErrorTitle: "Couldn't download the app",
  installErrorTitle: "Couldn't start the installer",
  storeErrorTitle: "Couldn't open the store",
  retry: 'Retry',
  downloadButton: (size: number) => `Download and install (${formatByteSize(size)})`,
  downloadingApp: (percent: number) => `Downloading… ${percent}%`,
  cancelButton: 'Cancel download',
  installButton: (version: string) => `Install Ghostex ${version}`,
  installHint: 'Android asks once to allow installs from Ghostex, then shows the installer.',
  checkButton: 'Check for updates',
} as const;

function formatDateTime(at: Date): string {
  const sameYear = at.getFullYear() === new Date().getFullYear();
  const date = at.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${date}, ${time}`;
}

function formatRelativeTime(at: number): string {
  const elapsedMinutes = Math.max(0, Math.round((Date.now() - at) / 60_000));
  if (elapsedMinutes < 1) return 'just now';
  if (elapsedMinutes < 60) return `${elapsedMinutes} min ago`;
  const elapsedHours = Math.round(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours} h ago`;
  return new Date(at).toLocaleDateString();
}

/** The text of an error-like value; expo-updates hands errors over as plain `{ message }` objects (or null on iOS). */
function errorText(error: unknown): string | null {
  if (error === null || error === undefined || error === false) return null;
  if (typeof error === 'string') return error.length > 0 ? error : null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.length > 0 ? message : null;
}

function hasError(error: unknown): boolean {
  return error !== null && error !== undefined && error !== false;
}

/** `candidate` is newer than `installed`; a version that isn't MAJOR.MINOR.PATCH counts as not newer. */
function newerVersion(candidate: string, installed: string): boolean {
  try {
    return isNewerVersion(candidate, installed);
  } catch {
    return false;
  }
}

/** What the page reads from expo-updates; a build without the update server reads nothing. */
type OverTheAirView = {
  running: { builtIn: boolean; details: UpdateDetails } | null;
  ready: UpdateDetails | null;
  /** Percent of a newer update downloading now (null while the size is unknown), or undefined when none is. */
  downloading: number | null | undefined;
  error: unknown;
};

const NO_OVER_THE_AIR: OverTheAirView = { running: null, ready: null, downloading: undefined, error: null };

/** Reads expo-updates, which can throw: only called inside a SettingsSection of a build with the update server. */
function useOverTheAirView(): OverTheAirView {
  const { isDownloading, downloadProgress, checkError, downloadError } = useUpdates();
  const running = useRunningUpdate();
  const ready = useDownloadedUpdate();
  return {
    running,
    ready,
    downloading: isDownloading
      ? typeof downloadProgress === 'number'
        ? Math.round(downloadProgress * 100)
        : null
      : undefined,
    error: hasError(downloadError) ? downloadError : checkError,
  };
}

/** The Ghostex version running now: the update's, or the app's own. */
function currentVersion(view: OverTheAirView): string {
  return view.running?.details.version ?? Application.nativeApplicationVersion ?? '';
}

function lastCheckedAt(check: UpdateCheckState): number | null {
  return check.phase === 'checked' || check.phase === 'publishing' || check.phase === 'error' ? check.checkedAt : null;
}

/**
 * The top card's lines under the version when nothing waits: what the latest checks found and when. Each side has one
 * source: the newer app is the store's live `check`, whichever ran it (Check for updates, Retry on its notice, or the
 * automatic check), and the update server is the last Check for updates (`result`, the only thing that asks it).
 * "The newest version" needs both: a fresh `check` without errors and a Check for updates whose server answer was
 * fine. Failures are the notice cards below and a still-publishing app is its own card, so neither is repeated here.
 */
function statusLines(
  result: CheckForUpdatesResult | null,
  check: UpdateCheckState,
  current: string,
  view: OverTheAirView,
  appChecks: boolean,
): string[] {
  if (view.downloading !== undefined) return [UpdatesCopy.downloading(view.downloading)];
  const times = [lastCheckedAt(check), result?.at ?? null].filter((at): at is number => at !== null);
  if (times.length === 0) return [];
  const checked = UpdatesCopy.checked(formatRelativeTime(Math.max(...times)));
  if (result === null) return [checked];
  if (result.overTheAir.kind === 'rollback') return [`${UpdatesCopy.rollback} ${checked}`];
  if (result.overTheAir.kind === 'error' || (appChecks && check.phase !== 'checked')) return [checked];
  const lines = [`${UpdatesCopy.newest} ${checked}`];
  if (check.phase === 'checked' && check.overTheAir !== null && !newerVersion(check.overTheAir, current)) {
    lines.push(UpdatesCopy.cameOverTheAir);
  }
  return lines;
}

/** No details yet: Check for updates just downloaded an update and expo-updates hasn't marked it pending. */
const JUST_DOWNLOADED: UpdateDetails = {
  id: null,
  createdAt: null,
  version: null,
  mainSha: null,
  phoneSha: null,
  whatsNew: [],
  urgent: false,
};

function Card({ children, style }: { children: ReactNode; style?: object }) {
  const settings = useSettingsStyles();
  return <View style={[settings.card, style]}>{children}</View>;
}

/** One label and value inside a card. */
function Line({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const settings = useSettingsStyles();
  const appearance = useAppearance();
  return (
    <View style={styles.line}>
      <View style={styles.lineRow}>
        <Text style={[settings.rowLabel, styles.lineLabel]}>{label}</Text>
        <Text selectable style={[settings.value, styles.lineValue]}>
          {value}
        </Text>
      </View>
      {hint !== undefined ? <Text style={[styles.hint, { color: appearance.muted }]}>{hint}</Text> : null}
    </View>
  );
}

/** A muted line: on the page it lines up with the section headers, inside a card with the card's text. */
function Muted({ text, inCard = false }: { text: string; inCard?: boolean }) {
  const appearance = useAppearance();
  return <Text style={[styles.status, inCard ? null : styles.statusOnPage, { color: appearance.muted }]}>{text}</Text>;
}

function WhatsNew({ lines }: { lines: string[] }) {
  const appearance = useAppearance();
  if (lines.length === 0) return null;
  return (
    <View style={styles.whatsNew}>
      <Text style={[styles.whatsNewTitle, { color: appearance.foreground }]}>{UpdatesCopy.whatsNew}</Text>
      {lines.map((line, index) => (
        <View key={index} style={styles.bulletRow}>
          <Text style={[styles.bullet, { color: appearance.muted }]}>•</Text>
          <Text style={[styles.bulletText, { color: appearance.foreground }]}>{line}</Text>
        </View>
      ))}
    </View>
  );
}

function commitsText(details: UpdateDetails): string | null {
  const parts = [
    details.mainSha === null ? null : `main ${details.mainSha.slice(0, 8)}`,
    details.phoneSha === null ? null : `phone ${details.phoneSha.slice(0, 8)}`,
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(' · ');
}

function downloadPercent(download: UpdateDownloadState): number {
  if (download.phase !== 'downloading' || download.totalBytes <= 0) return 0;
  return Math.min(100, Math.floor((download.bytesWritten / download.totalBytes) * 100));
}

/** The top card: a title, the lines under it, then its one action. */
function StatusCardFrame({ title, lines, children }: { title: string; lines: string[]; children?: ReactNode }) {
  const appearance = useAppearance();
  return (
    <Card style={styles.statusCard}>
      <View>
        <Text style={[styles.statusTitle, { color: appearance.foreground }]}>{title}</Text>
        {lines.map((line) => (
          <Text key={line} style={[styles.statusLine, { color: appearance.muted }]}>
            {line}
          </Text>
        ))}
      </View>
      {children}
    </Card>
  );
}

/** The newer app's action: download and install for the GitHub APK, the store page for the others. */
function NewAppActions({ newApp }: { newApp: NewApp }) {
  const source = useAppUpdateStore((state) => state.source);
  const download = useAppUpdateStore((state) => state.download);
  const takeNewApp = useAppUpdateStore((state) => state.takeNewApp);
  const cancelDownload = useAppUpdateStore((state) => state.cancelDownload);
  const installUpdate = useAppUpdateStore((state) => state.installUpdate);

  if (source !== 'github') {
    const label = source === 'development' ? null : StoreButtonCopy[source];
    return label === null ? null : (
      <SetupButton variant="primary" label={label} accessibilityLabel={label} onPress={() => void takeNewApp()} />
    );
  }

  return (
    <View style={styles.actions}>
      {download.phase === 'ready' ? (
        <SetupButton
          variant="primary"
          label={UpdatesCopy.installButton(download.version)}
          accessibilityLabel={UpdatesCopy.installButton(download.version)}
          onPress={() => void installUpdate()}
        />
      ) : download.phase === 'downloading' ? (
        <>
          <SetupButton
            variant="primary"
            disabled
            label={UpdatesCopy.downloadingApp(downloadPercent(download))}
            onPress={() => undefined}
          />
          <SetupButton label={UpdatesCopy.cancelButton} onPress={cancelDownload} />
        </>
      ) : newApp.apk !== null ? (
        <SetupButton
          variant="primary"
          label={UpdatesCopy.downloadButton(newApp.apk.size)}
          accessibilityLabel={UpdatesCopy.downloadButton(newApp.apk.size)}
          onPress={() => void takeNewApp()}
        />
      ) : null}
      <Muted inCard text={UpdatesCopy.installHint} />
    </View>
  );
}

function CheckButton() {
  const running = useAppUpdateStore((state) => state.manualCheck.running);
  const checkEverything = useAppUpdateStore((state) => state.checkEverything);
  return (
    <SettingsSearchAnchor label={UpdatesCopy.checkButton}>
      <SetupButton
        label={UpdatesCopy.checkButton}
        accessibilityLabel={UpdatesCopy.checkButton}
        busy={running}
        onPress={() => void checkEverything()}
      />
    </SettingsSearchAnchor>
  );
}

/** Each thing besides the top card's own words, as one card each, once: what went wrong, or is still on its way. */
function Notices({ view }: { view: OverTheAirView }) {
  const source = useAppUpdateStore((state) => state.source);
  const check = useAppUpdateStore((state) => state.check);
  const download = useAppUpdateStore((state) => state.download);
  const storeError = useAppUpdateStore((state) => state.storeError);
  const checked = useAppUpdateStore((state) => state.manualCheck.result);
  const checkForUpdates = useAppUpdateStore((state) => state.checkForUpdates);
  const takeNewApp = useAppUpdateStore((state) => state.takeNewApp);
  const app = checksForNewApp(source);
  // What Check for updates just heard from the update server, when expo-updates kept no error of its own.
  const checkedProblem = checked?.overTheAir.kind === 'error' ? checked.overTheAir.message : null;
  const showUpdateError =
    view.ready === null && view.downloading === undefined && (hasError(view.error) || checkedProblem !== null);
  return (
    <>
      {showUpdateError ? (
        <NoticeCard
          title={UpdatesCopy.updateErrorTitle}
          detail={UpdatesCopy.updateErrorDetail(errorText(view.error) ?? checkedProblem)}
        />
      ) : null}
      {app && check.phase === 'publishing' ? (
        <NoticeCard
          tone="info"
          title={UpdatesCopy.publishingTitle(check.version)}
          detail={UpdatesCopy.publishingDetail}
        />
      ) : null}
      {app && check.phase === 'error' ? (
        <NoticeCard
          title={UpdatesCopy.appErrorTitle}
          detail={check.message}
          actions={[{ label: UpdatesCopy.retry, onPress: () => void checkForUpdates() }]}
        />
      ) : null}
      {app && download.phase === 'error' ? (
        <NoticeCard
          title={UpdatesCopy.downloadErrorTitle}
          detail={download.message}
          actions={[{ label: UpdatesCopy.retry, onPress: () => void takeNewApp() }]}
        />
      ) : null}
      {app && download.phase === 'ready' && download.installError !== null ? (
        <NoticeCard title={UpdatesCopy.installErrorTitle} detail={download.installError} />
      ) : null}
      {app && storeError !== null ? <NoticeCard title={UpdatesCopy.storeErrorTitle} detail={storeError} /> : null}
    </>
  );
}

/** The version running now and the one action that fits, then any notice. */
function StatusSection({ view }: { view: OverTheAirView }) {
  const source = useAppUpdateStore((state) => state.source);
  const check = useAppUpdateStore((state) => state.check);
  const manual = useAppUpdateStore((state) => state.manualCheck);
  const current = currentVersion(view);
  const newApp = checksForNewApp(source) ? availableUpdate(check) : null;
  const canCheck = OTA_ENABLED || checksForNewApp(source);
  // A downloaded update counts as ready at once, so "The newest version" never flashes before expo-updates flips it.
  const ready = view.ready ?? (manual.result?.overTheAir.kind === 'downloaded' ? JUST_DOWNLOADED : null);

  let card: ReactNode;
  if (ready !== null) {
    card = (
      <StatusCardFrame title={UpdatesCopy.readyTitle(ready.version)} lines={[UpdatesCopy.readyDetail(current)]}>
        <WhatsNew lines={ready.whatsNew} />
        <SetupButton
          variant="primary"
          label={UpdatesCopy.restartButton}
          accessibilityLabel={UpdatesCopy.restartButton}
          onPress={() => void restartToApplyUpdate()}
        />
      </StatusCardFrame>
    );
  } else if (newApp !== null) {
    card = (
      <StatusCardFrame title={UpdatesCopy.newAppTitle(newApp.version)} lines={[UpdatesCopy.newAppDetail(current)]}>
        <NewAppActions newApp={newApp} />
      </StatusCardFrame>
    );
  } else {
    const lines = manual.running
      ? [UpdatesCopy.checking]
      : statusLines(manual.result, check, current, view, checksForNewApp(source));
    card = (
      <StatusCardFrame title={UpdatesCopy.current(current)} lines={lines}>
        {canCheck ? <CheckButton /> : null}
      </StatusCardFrame>
    );
  }
  return (
    <>
      {card}
      <Notices view={view} />
    </>
  );
}

function StatusSectionWithUpdates() {
  return <StatusSection view={useOverTheAirView()} />;
}

function ReleaseNotesRow() {
  return (
    <LinkRow
      external
      title={UpdatesCopy.releasesTitle}
      description={UpdatesCopy.releasesDetail}
      onPress={() => void Linking.openURL(RELEASES_URL).catch(() => undefined)}
    />
  );
}

/** The app build, where it came from, and the update it runs. */
function DetailsSection({ view }: { view: OverTheAirView }) {
  const source = useAppUpdateStore((state) => state.source);
  const buildNumber = Application.nativeBuildVersion;
  const appBuild = [Application.nativeApplicationVersion, buildNumber === null ? null : `(${buildNumber})`]
    .filter((part): part is string => part !== null && part !== '')
    .join(' ');
  const running = view.running;
  const commits = running === null ? null : commitsText(running.details);
  return (
    <>
      <SectionHeader title={UpdatesCopy.detailsHeader} />
      <Card>
        {appBuild !== '' ? <Line label={UpdatesCopy.appBuildLabel} value={appBuild} /> : null}
        <Line label={UpdatesCopy.sourceLabel} value={InstallSourceCopy[source]} />
        {running === null ? null : running.builtIn ? (
          <Line label={UpdatesCopy.updateLabel} value={UpdatesCopy.builtIn} hint={UpdatesCopy.builtInHint} />
        ) : (
          <>
            <Line label={UpdatesCopy.updateLabel} value={UpdatesCopy.update(running.details.createdAt)} />
            {running.details.id !== null ? (
              <Line label={UpdatesCopy.idLabel} value={running.details.id.slice(0, 8)} />
            ) : null}
            {commits !== null ? <Line label={UpdatesCopy.commitsLabel} value={commits} /> : null}
            <WhatsNew lines={running.details.whatsNew} />
          </>
        )}
      </Card>
      {OTA_ENABLED ? null : <Muted text={UpdatesCopy.noServer} />}
    </>
  );
}

function DetailsSectionWithUpdates() {
  return <DetailsSection view={useOverTheAirView()} />;
}

export default function UpdatesPage() {
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:updates:check">
        {OTA_ENABLED ? <StatusSectionWithUpdates /> : <StatusSection view={NO_OVER_THE_AIR} />}
      </SettingsSection>

      <SettingsSection name="settings:updates:releases">
        <ReleaseNotesRow />
      </SettingsSection>

      <SettingsSection name="settings:updates:app">
        {OTA_ENABLED ? <DetailsSectionWithUpdates /> : <DetailsSection view={NO_OVER_THE_AIR} />}
      </SettingsSection>
    </SettingsScreenLayout>
  );
}

const styles = StyleSheet.create({
  statusCard: {
    gap: 12,
    paddingTop: 14,
  },
  statusTitle: {
    fontSize: 20,
    fontWeight: '600',
    lineHeight: 26,
  },
  statusLine: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  status: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  statusOnPage: {
    paddingHorizontal: 4,
  },
  actions: {
    gap: 8,
  },
  line: {
    gap: 2,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  /** The label keeps its own width: a long value shrinks and wraps beside it, it never squeezes the label to nothing. */
  lineLabel: {
    flex: 0,
    flexShrink: 0,
  },
  lineValue: {
    flex: 1,
    textAlign: 'right',
  },
  hint: {
    fontSize: 12,
    lineHeight: 17,
  },
  whatsNew: {
    gap: 4,
  },
  whatsNewTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  bulletRow: {
    flexDirection: 'row',
    gap: 6,
  },
  bullet: {
    fontSize: 13,
    lineHeight: 18,
  },
  bulletText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
});
