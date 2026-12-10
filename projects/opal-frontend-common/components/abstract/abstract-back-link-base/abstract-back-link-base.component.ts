import { DestroyRef, inject, Injector } from '@angular/core';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import type { PageBackLink } from '@hmcts/opal-frontend-common/stores/global/types';

export abstract class AbstractBackLinkBaseComponent {
  private readonly backLinkInjector = inject(Injector);
  private readonly backLinkDestroyRef = inject(DestroyRef);
  private unregisterBackLinkCleanup?: () => void;

  /** Registers a shell Back link for this page and clears it when the page is destroyed. */
  protected setBackLink(backLink: PageBackLink): void {
    const store = this.backLinkInjector.get(GlobalStore);
    const registration = { ...backLink };
    this.unregisterBackLinkCleanup?.();
    store.setPageBackLink(registration);
    this.unregisterBackLinkCleanup = this.backLinkDestroyRef.onDestroy(() => store.clearPageBackLink(registration));
  }
}
