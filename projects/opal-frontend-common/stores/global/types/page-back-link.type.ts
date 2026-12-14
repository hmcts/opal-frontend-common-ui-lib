import type { Signal } from '@angular/core';

export type PageBackLinkAction = {
  onClick: (event: Event) => void;
  id?: string;
  hidden?: Signal<boolean>;
  path?: never;
};

/** The shell renders either an application path or a page-owned Back action. */
export type PageBackLink = { path: string; onClick?: never; id?: never; hidden?: never } | PageBackLinkAction;
