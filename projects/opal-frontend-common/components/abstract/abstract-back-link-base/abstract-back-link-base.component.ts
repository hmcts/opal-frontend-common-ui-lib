import { Directive, inject, Injector, OnDestroy } from '@angular/core';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import type { PageBackLink } from '@hmcts/opal-frontend-common/stores/global/types';

@Directive()
export abstract class AbstractBackLinkBaseComponent implements OnDestroy {
  private readonly backLinkInjector = inject(Injector);
  private clearBackLink?: () => void;

  /** Registers a shell Back link for this page and clears it when the page is destroyed. */
  protected setBackLink(backLink: PageBackLink): void {
    const store = this.backLinkInjector.get(GlobalStore);
    const registration = { ...backLink };
    store.setPageBackLink(registration);
    this.clearBackLink = () => store.clearPageBackLink(registration);
  }

  /** Clears this page’s Back link. Overrides must call `super.ngOnDestroy()`. */
  public ngOnDestroy(): void {
    this.clearBackLink?.();
    this.clearBackLink = undefined;
  }
}
