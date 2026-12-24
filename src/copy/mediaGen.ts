/** Media Gen's own words (src/screens/MediaGenScreen.tsx and src/mediaGen/): the gallery, the box under it, the details. */

import { localized, t } from '../i18n';

export const MediaGenCopy = localized({
  title: 'Media Gen',
  settings: 'Media Gen settings',
  noComputerTitle: 'No computer connected',
  noComputer: 'Connect a computer to make pictures and videos.',
  chooseComputer: 'Computer',
  spent: (spent: string, cap: string) => 
    t('{spent} of {cap} used today')
      .replace('{spent}', () => spent)
      .replace('{cap}', () => cap),

  show: 'Show',
  showAll: 'All',
  showPictures: 'Pictures',
  showEdits: 'Edits',
  showVideos: 'Videos',
  emptyTitle: 'Nothing here yet',
  empty: 'Say what you want in the box below. Pictures and videos your agents make land here too.',
  kindPicture: 'Picture',
  kindEdited: 'Edited',
  kindVideo: 'Video',
  tileMeta: (kind: string, computer: string) => `${kind} · ${computer}`,
  making: 'Making it now…',
  didNotWork: "Didn't work",

  make: 'What to make',
  makePicture: 'New picture',
  makePictureDetail: 'From your words',
  makeEdit: 'Edit',
  makeEditDetail: 'Changes a picture you pick',
  makeVideo: 'Video',
  makeVideoDetail: 'From your words, or starting from a picture',
  describePicture: 'Describe the picture',
  describeEdit: 'What should change?',
  describeVideo: 'Describe the video',
  addPictureToEdit: 'Add the picture to change',
  addPictureToVideo: 'Start from a picture',
  changePicture: 'Choose another picture',
  removePicture: 'Remove picture',
  editPictureHint: 'This picture will be changed',
  videoPictureHint: 'The video starts from this picture',
  send: 'Make it',

  model: 'Model',
  chooseModel: 'Choose a model',
  otherModel: 'Another model',
  otherModelHint: 'provider:model',
  useOtherModel: 'Use this model',
  everyTime: 'Use this model every time',
  included: 'Included in your plan',
  about: (price: string) => t('About {price}').replace('{price}', () => price),

  videoLook: 'Video',
  seconds: (count: number) => t('{count} s').replace('{count}', String(count)),
  length: 'Length',
  sharpness: 'Sharpness',

  editNeedsPicture: 'Add a picture to edit first.',
  failedTitle: "Couldn't make it",
  dismiss: 'Close',

  openFullSize: 'Open full size',
  savedOn: (parts: string, computer: string) => 
    t('{parts} · saved on {computer}')
      .replace('{parts}', () => parts)
      .replace('{computer}', () => computer),
  otherModelUsed: 'Your first model failed, so another one made this.',
  itemFailed: 'It could not be made. Reuse the words to try again.',
  edit: 'Edit',
  reuse: 'Reuse words',
  copyPath: 'Copy path',
  copied: 'Copied',
  delete: 'Delete',
  deleteTitle: 'Delete this?',
  deleteMessage: (computer: string) => t('The file is removed from {computer}.').replace('{computer}', () => computer),
  cancel: 'Cancel',

  openFailedTitle: "Couldn't open the picture",
  openFailed: 'Your computer did not send it. Try again in a moment.',
  photosFailedTitle: "Couldn't open your photos",
  photosFailed: 'Try again, or allow photos for Ghostex in your phone settings.',
});
