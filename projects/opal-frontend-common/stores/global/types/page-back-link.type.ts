import type { Signal } from '@angular/core';
import type { UrlTree } from '@angular/router';

/** A page can supply either a resolved router destination or a Back action. */
export type PageBackLink = {
  id?: string;
  hidden?: Signal<boolean>;
} & ({ route: UrlTree; onClick?: never } | { onClick: (event: Event) => void; route?: never });
