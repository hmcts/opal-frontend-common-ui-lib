import type { Signal } from '@angular/core';

export type PageBackLinkAction = {
  onClick: (event: Event) => void;
  id?: string | null;
  hidden?: Signal<boolean> | null;
  path?: never;
};
