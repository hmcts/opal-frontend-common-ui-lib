import type { Signal } from '@angular/core';
import type { PageBackLinkAction } from './page-back-link-action.type';

export type PageBackLink = {
  path: string | null;
  onClick: PageBackLinkAction['onClick'] | null;
  id: string | null;
  hidden: Signal<boolean> | null;
};

/** A page registers either an application path or a Back action. */
export type PageBackLinkRegistration =
  { path: string; onClick?: never; id?: never; hidden?: never } | PageBackLinkAction;
