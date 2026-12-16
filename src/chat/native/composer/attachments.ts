/**
 * The phone's attachment sources for the composer's paperclip: the photo library, the camera and
 * the Files picker, the same pickers the terminal's attach flow uses
 * (`src/components/terminal/uploads.ts`), plus Paste image for an image on the clipboard (iOS's
 * long-press Paste offers none for a text field). Picked files go to the host's `attachFiles`,
 * which uploads them and has the core insert their reference pills.
 */

import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

import { logAppEvent } from '../../../app/appLog';
import { uploadSizeText } from '../../../components/terminal/uploads';

export type AttachSource = 'library' | 'camera' | 'files' | 'clipboard';

/** A picker's name in the app log. */
const PICKER_NAMES: { [source in Exclude<AttachSource, 'clipboard'>]: string } = {
  library: 'photo library',
  camera: 'camera',
  files: 'Files',
};

/** One picked file for the app log: its type, size and, when it is not a local copy, its kind of address. Never its name. */
function pickedSummary(file: { uri: string; mimeType?: string | null; size?: number | null }): string {
  const scheme = /^([a-z][a-z0-9+.-]*):/iu.exec(file.uri)?.[1]?.toLowerCase() ?? 'path';
  return [
    file.mimeType ?? 'unknown type',
    typeof file.size === 'number' ? uploadSizeText(file.size) : 'size unknown',
    ...(scheme === 'file' ? [] : [`${scheme} address`]),
  ].join(', ');
}

/**
 * CDXC:SessionChat 2026-12-16 WHY: a picture picked on a Xiaomi phone never reached the chat (issue #1694) and the
 * log could not say whether the picker gave it back, failed, or was lost while the app sat in the background. Each
 * pick logs that it opened and what it returned (type and size only, never names); a pick with no result line after
 * it, followed by `App: in front` or `App: started`, is a picture the phone lost before any upload began.
 */
function logPick(
  source: Exclude<AttachSource, 'clipboard'>,
  picked: readonly Parameters<typeof pickedSummary>[0][],
): void {
  const name = PICKER_NAMES[source];
  if (picked.length === 0) {
    logAppEvent(`Attach: ${name} closed with nothing picked`);
    return;
  }
  logAppEvent(`Attach: ${name} gave ${picked.length} (${picked.slice(0, 10).map(pickedSummary).join('; ')})`);
}

export type PickedFile = { uri: string; name?: string };

function imageName(asset: ImagePicker.ImagePickerAsset, index: number): string | undefined {
  if (typeof asset.fileName === 'string' && asset.fileName.trim().length > 0) return asset.fileName;
  const fromUri = asset.uri.split('?')[0]?.split('/').pop()?.trim() ?? '';
  if (fromUri.length > 0) return fromUri;
  const subtype = asset.mimeType?.startsWith('image/') === true ? asset.mimeType.slice('image/'.length) : 'jpg';
  return `image-${index + 1}.${subtype === 'jpeg' ? 'jpg' : subtype}`;
}

/** Whether the clipboard holds an image; asking does not show iOS's paste prompt. */
export function clipboardHasImage(): Promise<boolean> {
  return Clipboard.hasImageAsync().catch(() => false);
}

/** A pasted image's `data:image/png;base64,…` URI as a PNG in the app's cache, ready to upload. */
export async function savePastedImage(dataUri: string): Promise<PickedFile> {
  const name = `pasted-image-${Date.now()}.png`;
  const file = new File(Paths.cache, name);
  file.create({ intermediates: true, overwrite: true });
  await file.write(dataUri.replace(/^data:[^,]*,/u, ''), { encoding: 'base64' });
  return { uri: file.uri, name };
}

/**
 * The clipboard's image, read directly: Android, and iOS before 16. iOS 16 and later answer null
 * unless the user allows the paste, so there the sheet shows Apple's Paste control instead
 * (`PasteImageRow`).
 */
async function pasteClipboardImage(): Promise<PickedFile[]> {
  const image = await Clipboard.getImageAsync({ format: 'png' });
  if (image === null) throw new Error('There is no image on the clipboard. Copy a screenshot or photo first.');
  return [await savePastedImage(image.data)];
}

/** Opens one picker; resolves the picked files, or `[]` when the user cancelled. */
export async function pickAttachments(source: AttachSource): Promise<PickedFile[]> {
  if (source === 'clipboard') return pasteClipboardImage();
  try {
    return await openPicker(source);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    // The log never names files (`logUploadFailure`): an address or path in the picker's words becomes `<file>`.
    const text = (error instanceof Error ? error.message : String(error))
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/giu, '<file>')
      .replace(/(^|[\s'"(])\/\S+/gu, '$1<file>');
    logAppEvent(
      `Attach: ${PICKER_NAMES[source]} failed (${typeof code === 'string' ? code : 'error'}: ${text.slice(0, 160)})`,
    );
    throw error;
  }
}

async function openPicker(source: Exclude<AttachSource, 'clipboard'>): Promise<PickedFile[]> {
  if (source === 'files') {
    logAppEvent(`Attach: opening ${PICKER_NAMES[source]}`);
    const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    const assets = result.canceled ? [] : result.assets;
    logPick(source, assets);
    return assets.map((asset) => ({ uri: asset.uri, name: asset.name }));
  }
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Ghostex needs camera access to take a photo. Turn it on in Settings.');
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 1,
    ...(source === 'library' ? { allowsMultipleSelection: true, selectionLimit: 10 } : {}),
  };
  logAppEvent(`Attach: opening ${PICKER_NAMES[source]}`);
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const assets = result.canceled ? [] : (result.assets ?? []);
  logPick(
    source,
    assets.map((asset) => ({ uri: asset.uri, mimeType: asset.mimeType, size: asset.fileSize })),
  );
  return assets.map((asset, index) => {
    const name = imageName(asset, index);
    return name !== undefined ? { uri: asset.uri, name } : { uri: asset.uri };
  });
}
