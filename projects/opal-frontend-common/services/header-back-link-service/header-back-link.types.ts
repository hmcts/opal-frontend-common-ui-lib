import type { UrlTree } from '@angular/router';

interface HeaderBackLinkBase {
  label?: string;
  id?: string;
}

export type HeaderBackLink =
  | (HeaderBackLinkBase & {
      kind: 'route';
      url: UrlTree;
      state?: Record<string, unknown>;
      replaceUrl?: boolean;
      skipLocationChange?: boolean;
    })
  | (HeaderBackLinkBase & {
      kind: 'custom';
      href: string;
      onClick: (event: MouseEvent) => void;
    })
  | (HeaderBackLinkBase & {
      kind: 'action';
      onClick: (event: MouseEvent) => void;
    });

export interface HeaderBackLinkRegistration {
  setActive(active: boolean): void;
  dispose(): void;
}
