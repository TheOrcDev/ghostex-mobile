/**
 * Handing a file to the phone's own apps: a PDF or a ZIP archive from the computer (downloaded through its gxserver
 * into the cache, then opened by the phone), and a picture from a chat (saved to Photos or shared).
 *
 * CDXC:RemoteMachines 2026-12-03 DECISION:
 * User picked "Phone's own app" for PDFs (Q5929): a PDF opens in the phone's PDF app on Android and in Quick Look on
 * the iPhone, never in a viewer inside Ghostex. For ZIP archives (Q5930) the user wrote "Just download it if user
 * confirms them open it on users device with the zip opener apps": Ghostex asks first, downloads it, then Android hands
 * it to the app that opens ZIP files and the iPhone shows its share sheet (Save to Files, or an app that unpacks it),
 * because iOS opens no ZIP on its own. Nothing lists or unpacks the archive inside Ghostex.
 * SEE-ALSO: src/docs/openComputerFile.ts (chat and page links), src/screens/DocViewerScreen.tsx (the Open button).
 */

import { Directory, File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { Platform } from 'react-native';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { DocsCopy } from '../copy';
import { baseName, extensionOf } from '../docs/paths';

/** `Intent.FLAG_GRANT_READ_URI_PERMISSION`: lets the opening app read the content URI. */
const FLAG_GRANT_READ_URI_PERMISSION = 0x00000001;

/** The files Ghostex hands to the phone's own apps. */
export type PhoneAppKind = 'pdf' | 'zip';

const MEDIA_TYPES: Record<PhoneAppKind, string> = { pdf: 'application/pdf', zip: 'application/zip' };

/** Which of the phone's apps opens `path`, or null when none is asked to. */
export function phoneAppKindFor(path: string): PhoneAppKind | null {
  const extension = extensionOf(path);
  if (extension === 'pdf') return 'pdf';
  if (extension === 'zip') return 'zip';
  return null;
}

/** The cache folder the downloads sit in; the phone may clear it. */
const DOWNLOAD_FOLDER = 'computer-files';

/** Downloads `url` into the cache as `remotePath`'s file name, replacing an earlier download of that name. */
export async function downloadForPhone(url: string, remotePath: string): Promise<File> {
  const folder = new Directory(Paths.cache, DOWNLOAD_FOLDER);
  if (!folder.exists) folder.create({ intermediates: true });
  const destination = new File(folder, baseName(remotePath));
  if (destination.exists) destination.delete();
  return File.downloadFileAsync(url, destination, { idempotent: true });
}

/** Opens a downloaded `file` in the phone's app for `kind` (header comment); throws with words for the person. */
export async function openInPhoneApp(file: File, kind: PhoneAppKind, remotePath: string): Promise<void> {
  if (Platform.OS === 'android') {
    try {
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: file.contentUri,
        flags: FLAG_GRANT_READ_URI_PERMISSION,
        type: MEDIA_TYPES[kind],
      });
    } catch {
      throw new Error(kind === 'pdf' ? DocsCopy.noPdfApp(remotePath) : DocsCopy.noZipApp(remotePath));
    }
    return;
  }
  try {
    if (kind === 'pdf') await GhostexNative.previewFile(file.uri);
    else await GhostexNative.shareFile(file.uri);
  } catch (failure) {
    // A cancelled share sheet resolves; a failure here is the sheet or Quick Look not showing.
    throw new Error(
      kind === 'pdf' ? DocsCopy.pdfPreviewFailed(remotePath) : DocsCopy.zipShareFailed(failureMessage(failure)),
    );
  }
}

function failureMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** The picture viewer's copies, each in a folder of its own so two pictures of one name never meet. */
const PICTURE_FOLDER = 'picture-share';
let pictureCount = 0;

/** A picture the viewer shows, as a file of the cache: what Save and Share hand over. `drop` deletes the copy. */
export type PictureFile = { file: File; mediaType: string; drop: () => void };

const PICTURE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  bmp: 'image/bmp',
};

/**
 * The picture at `uri` (a `data:` address, a file of the phone, or a web address) as a cache file named `name`,
 * with its media type. A file of the phone is used where it is and never deleted.
 */
export async function pictureFile(uri: string, name: string): Promise<PictureFile> {
  if (uri.startsWith('file:')) {
    const file = new File(uri);
    return { file, mediaType: pictureType(name, null), drop: () => undefined };
  }
  pictureCount += 1;
  const folder = new Directory(Paths.cache, PICTURE_FOLDER, `${Date.now().toString(36)}-${pictureCount}`);
  folder.create({ intermediates: true });
  const drop = () => {
    if (folder.exists) folder.delete();
  };
  try {
    if (uri.startsWith('data:')) {
      const comma = uri.indexOf(',');
      const header = uri.slice(5, comma);
      const mediaType = header.split(';')[0] ?? '';
      const file = new File(folder, withExtension(name, mediaType));
      file.create();
      await file.write(uri.slice(comma + 1), { encoding: 'base64' });
      return { file, mediaType: pictureType(file.name, mediaType), drop };
    }
    const file = await File.downloadFileAsync(uri, new File(folder, name), { idempotent: true });
    return { file, mediaType: pictureType(file.name, null), drop };
  } catch (failure) {
    drop();
    throw failure;
  }
}

/** `name` with the extension of `mediaType` when it has none of its own. */
function withExtension(name: string, mediaType: string): string {
  if (extensionOf(name).length > 0) return name;
  const extension = Object.keys(PICTURE_TYPES).find((key) => PICTURE_TYPES[key] === mediaType);
  return extension === undefined ? name : `${name}.${extension}`;
}

function pictureType(name: string, given: string | null): string {
  if (given !== null && given.startsWith('image/')) return given;
  return PICTURE_TYPES[extensionOf(name)] ?? 'image/png';
}

/** Save to Photos for the picture viewer; throws with words for the person. */
export async function savePicture(picture: PictureFile): Promise<void> {
  try {
    await GhostexNative.saveImageToPhotos(picture.file.uri, picture.mediaType);
  } catch (failure) {
    const code = (failure as { code?: unknown } | null)?.code;
    if (code === 'E_PHOTOS_DENIED') throw new Error(DocsCopy.photosDenied);
    if (code === 'E_SAVE_UNSUPPORTED') throw new Error(DocsCopy.saveNeedsNewerAndroid);
    throw new Error(DocsCopy.pictureSaveFailed(failureMessage(failure)));
  }
}

/** Share for the picture viewer: the share sheet of either phone. */
export async function sharePicture(picture: PictureFile): Promise<void> {
  if (Platform.OS === 'android') await GhostexNative.shareContentUri(picture.file.contentUri, picture.mediaType);
  else await GhostexNative.shareFile(picture.file.uri);
}
