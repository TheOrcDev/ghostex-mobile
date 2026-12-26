/** Edit Project on the phone, in the words of the desktop's window (window/edit_project_modal.rs). */

import { localized, t } from '../i18n';

export const ProjectEditorCopy = localized({
  title: 'Edit Project',
  save: 'Save',
  name: 'Name',
  namePlaceholder: 'Project name',
  nameHint: 'This changes the name in Ghostex. The folder on the computer keeps its name.',
  icon: 'Icon',
  automatic: 'Automatic',
  letter: 'Letter',
  picture: 'Picture',
  looking: "Looking for a logo in the project's folder…",
  found: (file: string) => t('Found: {file}').replace('{file}', () => file),
  builtIn: 'This kind of folder has its own icon.',
  noLogo: 'No logo found, so it shows its first letter.',
  unknown: "Shows the logo in the project's folder, or else its first letter.",
  lookAgain: 'Look again',
  choosePicture: 'Choose picture',
  replacePicture: 'Replace picture',
  badPicture: "That picture couldn't be used. Try another one.",
  missingName: 'Enter a project name.',
  missingPicture: 'Choose a picture first.',
  notSaved: 'Could not save the project',
  computerGone: 'That computer is not connected any more.',
  tooOld: 'The Ghostex on that computer is too old for this. Update it, then try again.',
  tryAgain: 'Try again',
});
