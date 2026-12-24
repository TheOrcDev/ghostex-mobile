import { localized, t } from '../i18n';

/** A computer's page (screens/machine-form/ComputerPage.tsx): Update all and Resources in its More rows. */
export const ComputerPageRowsCopy = localized({
  resources: 'Resources',
  resourcesDetail: 'What is using its memory and processor',
  updatesReady: 'Updates ready',
  updateAll: 'Update all',
  /** The Update card's button when the computer can only be updated on its own page (machines/UpdateComputerCard.tsx). */
  seeUpdates: 'See updates',
  updating: 'Updating',
  updated: 'Updated',
  /** `names` is one or more: Codex, or Codex and Pi. */
  notUpdated: (names: string) => t("{names} didn't update").replace('{names}', () => names),
  upToDate: (names: string, count: number) =>
    (count === 1 ? t('{names} is up to date') : t('{names} are up to date')).replace('{names}', () => names),
  tryAgain: 'Try again',
  notStarted: "Your computer didn't start the updates. Try again.",
} as const);
