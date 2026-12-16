import { CanDeactivateFn } from '@angular/router';
import { ICanDeactivateCanComponentDeactivate } from './interfaces/can-deactivate-can-component-deactivate.interface';

const DEFAULT_UNSAVED_CHANGES_MESSAGE =
  'WARNING: Are you sure you want to leave this page? Any information you entered will be lost.';

export const canDeactivateGuard: CanDeactivateFn<ICanDeactivateCanComponentDeactivate> = (
  component: ICanDeactivateCanComponentDeactivate,
) => {
  return component.canDeactivate() ? true : confirm(component.unsavedChangesMessage ?? DEFAULT_UNSAVED_CHANGES_MESSAGE);
};
