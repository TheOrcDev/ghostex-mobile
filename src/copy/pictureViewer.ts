import { localized, t } from '../i18n';

/** The full-screen picture viewer (`chat/native/cards/ImageViewer.tsx`): its buttons and its place in the list. */
export const PictureViewerCopy = localized({
  close: 'Close',
  place: (at: number, count: number) => t('{at} of {count}').replace('{at}', String(at)).replace('{count}', String(count)),
  next: 'Next picture',
  previous: 'Previous picture',
  copy: 'Copy',
  save: 'Save',
  share: 'Share',
  copyPath: 'Copy path',
} as const);
