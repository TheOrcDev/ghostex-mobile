/** The words of Mark up, which draws on a picture in the chat box before it is sent. */

import { localized } from '../i18n';

export const MarkUpCopy = localized({
  open: 'Mark up',
  discard: 'Discard',
  save: 'Save',
  undo: 'Undo',
  crop: 'Crop',
  arrow: 'Arrow',
  box: 'Rectangle',
  text: 'Text',
  red: 'Red',
  yellow: 'Yellow',
  blue: 'Blue',
  white: 'White',
  typeText: 'Type your text',
  addTextTitle: 'Add text',
  addText: 'Add',
  cancelText: 'Cancel',
  openFailedTitle: "Couldn't open the picture",
  openFailed: 'This phone cannot draw on this kind of picture. It is still in the chat box.',
  stoppedTitle: 'Mark up closed',
  stopped: 'The phone ran out of memory for it. The picture is still in the chat box, without your drawing.',
  saveFailedTitle: "Couldn't save the picture",
  saveFailed: 'Your drawing is still here. Try Save again.',
});
