/**
 * Opening a file on the computer from anywhere on the phone (a chat file link or card, the
 * transcript menu, a terminal `file://` link, a link inside the file viewer). What the phone's file
 * viewer shows opens there (`previewKindForPath`); a PDF is downloaded through the computer's gxserver
 * and opens in the phone's own PDF app (Quick Look on the iPhone), a ZIP file the same way once the
 * person agrees to the download (`files/handToPhone.ts`); an Excalidraw drawing opens the computer's
 * drawing page (the one the desktop's Open Externally shows, which saves back) in the Web preview.
 * Anything else copies its path, which is all the phone can offer for it.
 *
 * CDXC:RemoteMachines 2026-10-16 DECISION:
 * User picked: PDFs on the phone "download through the computer's gxserver and open in the phone's own PDF viewer (Android intent; iOS share/QuickLook if the phone app supports iOS)", and Excalidraw drawings "open the computer's drawing page in the phone's web preview through the gxserver connection", instead of copying the path. On iOS the PDF opens in the Web preview because WebKit renders PDFs natively, which needs no new native module (a share sheet or QuickLook would).
 * SEE-ALSO: src/docs/mediaStream.ts (the file link), server/src/file_links/ (what it serves).
 * CDXC:RemoteMachines 2026-12-03 SEE-ALSO:
 * PDFs open in the phone's own app on the iPhone too now (Quick Look), and ZIP files ask, download and open in the
 * phone's ZIP app (Q5929, Q5930); the user's words are on src/files/handToPhone.ts.
 *
 * CDXC:SessionChat 2026-11-06 SEE-ALSO:
 * An HTML file that declares itself a Ghostex page opens as its page with the page kit, in the chat's page sheet when a chat opened it (else the Web preview), not in the file viewer as plain HTML; the user's decision is on server/src/visual_pages/file_page.rs.
 */

import * as Clipboard from 'expo-clipboard';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Platform } from 'react-native';

import { showAlert } from '../components/common/dialog/alert';

import { DocsCopy } from '../copy';
import { downloadForPhone, openInPhoneApp, phoneAppKindFor, type PhoneAppKind } from '../files/handToPhone';
import { useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { gxserverComputerPort, gxserverPhoneOrigin, type ComputerAddress } from '../webPreview/machineLinks';
import {
  computerBrowserLinkPath,
  computerFileLinkPath,
  computerPagePath,
  computerFileUrl,
  viewerProject,
} from './mediaStream';
import { baseName, extensionOf, normalizeRemotePath, previewKindForPath } from './paths';

/** What opens a file the phone's viewer does not show: one of the phone's apps, or the drawing page. */
type Opener = PhoneAppKind | 'drawing';

function openerForPath(path: string): Opener | null {
  if (extensionOf(path) === 'excalidraw') return 'drawing';
  return phoneAppKindFor(path);
}

/** Whether `path` is an Excalidraw drawing, which opens the computer's drawing page. */
export function isDrawing(path: string): boolean {
  return openerForPath(path) === 'drawing';
}

/** Whether the phone opens `path` at all, rather than only copying it. */
export function phoneOpensFile(path: string): boolean {
  return previewKindForPath(path) !== null || openerForPath(path) !== null;
}

type FileNavigation = Pick<NativeStackNavigationProp<RootStackParamList>, 'push' | 'navigate'>;

export type OpenComputerFileOptions = {
  /** The session's project: its file link reads the file (`mediaStream.ts`). */
  projectId?: string;
  /** An anchor the viewer scrolls to. */
  fragment?: string;
  /** Shows a short message: progress, a copied path, or a failure (`error`). */
  notify: (message: string, error: boolean, title?: string) => void;
  /** Opens a Ghostex page in the chat's page sheet; without it the page opens in the Web preview. */
  openPage?: (address: ComputerAddress) => void;
};

/**
 * Opens `path` (absolute on the computer) as the Ghostex page it declares itself to be, in `openPage` when given,
 * else in the Web preview. Resolves false, having opened nothing, for any other file, for a computer from before
 * `openPage`, and without the computer or the project to ask: the caller then opens the file its own way
 * (`openComputerFile` in the viewer; the Files list in the viewer with its preview policy).
 */
export async function openComputerPage(
  navigation: FileNavigation,
  machineId: string,
  path: string,
  options: Pick<OpenComputerFileOptions, 'projectId' | 'openPage'>,
): Promise<boolean> {
  const target = normalizeRemotePath(path);
  const projectId = options.projectId !== undefined && options.projectId.length > 0 ? options.projectId : undefined;
  const machine = useMachinesStore.getState().machines.find((candidate) => candidate.id === machineId);
  const project = viewerProject(machineId, projectId);
  if (previewKindForPath(target) !== 'html' || machine === undefined || project === null) return false;
  try {
    const [pagePath, remotePort] = await Promise.all([
      computerPagePath(machine, target, project),
      gxserverComputerPort(machine),
    ]);
    if (pagePath === null) return false;
    const address: ComputerAddress = { scheme: 'http', remotePort, host: '127.0.0.1', path: pagePath };
    if (options.openPage !== undefined) options.openPage(address);
    else navigation.navigate('WebPreview', { machineId, ...address });
    return true;
  } catch {
    return false;
  }
}

/** Opens `path` (absolute on the computer) as the header comment describes. */
export function openComputerFile(
  navigation: FileNavigation,
  machineId: string,
  path: string,
  options: OpenComputerFileOptions,
): void {
  const target = normalizeRemotePath(path);
  const projectId = options.projectId !== undefined && options.projectId.length > 0 ? options.projectId : undefined;
  const machine = useMachinesStore.getState().machines.find((candidate) => candidate.id === machineId);
  const openInViewer = (): void => {
    navigation.push('DocViewer', {
      machineId,
      path: target,
      ...(options.fragment !== undefined ? { fragment: options.fragment } : {}),
      ...(projectId !== undefined ? { projectId } : {}),
    });
  };
  const project = viewerProject(machineId, projectId);
  if (previewKindForPath(target) === 'html' && machine !== undefined && project !== null) {
    void openComputerPage(navigation, machineId, target, options).then((opened) => {
      if (!opened) openInViewer();
    });
    return;
  }
  if (previewKindForPath(target) !== null) {
    openInViewer();
    return;
  }
  const opener = openerForPath(target);
  if (opener === null || machine === undefined) {
    void Clipboard.setStringAsync(target);
    options.notify(DocsCopy.pathCopiedNote(target), false, DocsCopy.cantPreview);
    return;
  }
  if (opener !== 'drawing') {
    const kind = opener;
    const hand = (): void => {
      void handComputerFileToPhone(machine, target, project, kind, options.notify);
    };
    if (kind === 'zip') askZipDownload(baseName(target), null, hand);
    else hand();
    return;
  }
  openComputerDrawing(navigation, machine, target, project).catch((error: unknown) => {
    options.notify(error instanceof Error ? error.message : String(error), true, DocsCopy.openFailed);
  });
}

/** Opens the computer's drawing page for `path` in the Web preview; throws with words for the person. */
export async function openComputerDrawing(
  navigation: FileNavigation,
  machine: Parameters<typeof computerFileLinkPath>[0],
  path: string,
  project: Parameters<typeof computerFileLinkPath>[2],
): Promise<void> {
  const [linkPath, remotePort] = await Promise.all([
    computerFileLinkPath(machine, path, project),
    gxserverComputerPort(machine),
  ]);
  // gxserver binds `127.0.0.1`, so the preview shares the chat's forward to it.
  navigation.navigate('WebPreview', {
    machineId: machine.id,
    scheme: 'http',
    remotePort,
    host: '127.0.0.1',
    path: linkPath,
  });
}

/**
 * Open in Browser from a chat file's hold menu: the file in the Web preview, through the link the
 * computer hands out for it (`computerBrowserLinkPath`), so an HTML page loads its scripts, styles
 * and pictures as it does in the desktop's browser.
 *
 * CDXC:SessionChat 2026-12-05 DECISION:
 * User (HTML links page, Q470 B): "Add Open in Browser to the hold menu, shown in the Web preview". Only for a computer that lists `browserLinks`; an older computer keeps today's menu. The desktop's two rows (Embedded and External) are one row here: the phone's own browser cannot reach the computer. The rest of the user's picks are on server/src/project_docs/browser_link.rs in the main repo.
 */
export function openComputerFileInBrowser(
  navigation: FileNavigation,
  machineId: string,
  path: string,
  options: { projectId: string; sessionId: string; notify: OpenComputerFileOptions['notify'] },
): void {
  const machine = useMachinesStore.getState().machines.find((candidate) => candidate.id === machineId);
  if (machine === undefined) return;
  // Android's Web preview can't draw a PDF: it downloads through the same browser link (which
  // resolves a project or `~/` path and keeps the chat rule) and opens in the phone's PDF app, as a
  // tap on it does.
  if (Platform.OS === 'android' && openerForPath(normalizeRemotePath(path)) === 'pdf') {
    void (async () => {
      options.notify(DocsCopy.openingPdf, false);
      const [linkPath, origin] = await Promise.all([
        computerBrowserLinkPath(machine, path, options.projectId, options.sessionId),
        gxserverPhoneOrigin(machine),
      ]);
      const file = await downloadForPhone(`${origin}${linkPath}`, path);
      await openInPhoneApp(file, 'pdf', path);
    })().catch((error: unknown) => {
      options.notify(error instanceof Error ? error.message : String(error), true, DocsCopy.openFailed);
    });
    return;
  }
  void (async () => {
    const [linkPath, remotePort] = await Promise.all([
      computerBrowserLinkPath(machine, path, options.projectId, options.sessionId),
      gxserverComputerPort(machine),
    ]);
    // gxserver binds `127.0.0.1`, so the preview shares the chat's forward to it.
    navigation.navigate('WebPreview', { machineId, scheme: 'http', remotePort, host: '127.0.0.1', path: linkPath });
  })().catch((error: unknown) => {
    options.notify(error instanceof Error ? error.message : String(error), true, DocsCopy.openFailed);
  });
}

/**
 * Downloads `path` (absolute on the computer) through its gxserver and opens it in the phone's app for `kind`
 * (`files/handToPhone.ts`), telling `notify` of the download and of a failure.
 */
export async function handComputerFileToPhone(
  machine: Parameters<typeof computerFileUrl>[0],
  path: string,
  project: Parameters<typeof computerFileUrl>[2],
  kind: PhoneAppKind,
  notify: OpenComputerFileOptions['notify'],
): Promise<void> {
  try {
    notify(kind === 'pdf' ? DocsCopy.openingPdf : DocsCopy.openingZip, false);
    const file = await downloadForPhone(await computerFileUrl(machine, path, project), path);
    await openInPhoneApp(file, kind, path);
  } catch (error) {
    notify(error instanceof Error ? error.message : String(error), true, DocsCopy.openFailed);
  }
}

/** Asks before a ZIP file comes to the phone (Q5930); `size` is its size in words when known. */
export function askZipDownload(name: string, size: string | null, onDownload: () => void): void {
  showAlert(DocsCopy.zipAskTitle(name), DocsCopy.zipAskBody(size), [
    { text: DocsCopy.zipAskCancel, style: 'cancel' },
    { text: DocsCopy.zipAskDownload, onPress: onDownload },
  ]);
}
