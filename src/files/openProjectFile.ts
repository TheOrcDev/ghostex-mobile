/**
 * Opening a file of a project as Files opens it, from its list and from the Files group of the sessions search: a
 * Ghostex page as its page and an Excalidraw drawing as the computer's drawing page, as from a chat link; any other
 * file in the Docs viewer, which applies Files' preview policy (`preview.ts`). A line of a text search opens its
 * file as source at that line, whatever the file is.
 */

import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { viewerProject } from '../docs/mediaStream';
import { isDrawing, openComputerDrawing, openComputerPage } from '../docs/openComputerFile';
import type { RootStackParamList } from '../navigation/types';
import { currentMachine, projectDocsRpc } from './machine';
import { statProjectFile } from './preview';

export type ProjectFile = {
  machineId: string;
  projectId: string;
  projectPath: string;
  /** Its path in the project, as gxserver names it. */
  entryPath: string;
  /** Its full path on the computer. */
  path: string;
  /** Null when it was listed without one (a search result): it is measured first. */
  size: number | null;
  /** The chat Files was opened from, for the viewer's Reference in Session. */
  session?: RootStackParamList['DocViewer']['session'];
  /** The line to open it at (1-based). */
  line?: number;
};

/** Opens `file`; throws with words for the person when the computer cannot show it. */
export async function openProjectFile(
  navigation: Pick<NativeStackNavigationProp<RootStackParamList>, 'push' | 'navigate'>,
  file: ProjectFile,
): Promise<void> {
  const { machineId, projectId, projectPath, entryPath, path, session, line } = file;
  // A file over the viewer's limits never opens its content, so its size is known before it is read.
  const size = file.size ?? (await statProjectFile(projectDocsRpc(machineId), projectId, entryPath));
  if (line === undefined) {
    if (isDrawing(path)) {
      const project = viewerProject(machineId, projectId) ?? { projectId, projectPath };
      await openComputerDrawing(navigation, currentMachine(machineId), path, project);
      return;
    }
    if (await openComputerPage(navigation, machineId, path, { projectId })) return;
  }
  navigation.push('DocViewer', {
    machineId,
    projectId,
    entryPath,
    path,
    size,
    ...(session !== undefined ? { session } : {}),
    ...(line !== undefined ? { line } : {}),
  });
}
