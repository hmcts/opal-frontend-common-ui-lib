import { DestroyRef, inject, Injector } from '@angular/core';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import type { PageBackLink, PageBackLinkAction } from '@hmcts/opal-frontend-common/stores/global/types';

export abstract class AbstractBackLinkBaseComponent {
  private readonly backLinkInjector = inject(Injector);
  private readonly backLinkDestroyRef = inject(DestroyRef);
  private releaseBackLink?: () => void;

  /** Sets an application-root-relative Back path, or clears this page's link when passed null. */
  protected setBackLink(path: string | null): void {
    if (path === null) {
      this.releaseBackLink?.();
      this.releaseBackLink = undefined;
      return;
    }
    this.#registerBackLink({ path });
  }

  /** Sets a Back link that runs page-owned logic when activated. */
  protected setBackLinkAction(action: PageBackLinkAction): void {
    this.#registerBackLink(action);
  }

  #registerBackLink(backLink: PageBackLink): void {
    const clearRegistration = this.backLinkInjector.get(GlobalStore).registerPageBackLink(backLink);
    this.releaseBackLink?.();
    const unregisterCleanup = this.backLinkDestroyRef.onDestroy(clearRegistration);
    this.releaseBackLink = () => {
      unregisterCleanup();
      clearRegistration();
    };
  }
}
