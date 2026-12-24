import { localized } from '../i18n';

/** A computer's page (screens/machine-form/ComputerPage.tsx): Update all and Resources in its More rows. */
export const ComputerPageRowsCopy = localized({
  resources: 'Resources',
  resourcesDetail: 'What is using its memory and processor',
  updatesReady: 'Updates ready',
  updateAll: 'Update all',
  updating: 'Updating',
  updated: 'Updated',
  notUpdated: "Didn't update",
  notStarted: "Your computer didn't start the updates. Try again.",
} as const);
