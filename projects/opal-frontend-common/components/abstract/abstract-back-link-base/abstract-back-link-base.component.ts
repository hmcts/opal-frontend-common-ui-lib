import { ChangeDetectorRef, DestroyRef, inject, Injector, type ViewRef } from '@angular/core';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import type { PageBackLink, PageBackLinkAction } from '@hmcts/opal-frontend-common/stores/global/types';

export abstract class AbstractBackLinkBaseComponent {
  private readonly backLinkInjector = inject(Injector);
  private readonly backLinkDestroyRef = inject(DestroyRef);
  private readonly backLinkView = inject(ChangeDetectorRef, { optional: true }) as ViewRef | null;
  private backLinkDestroyed = false;
  private releaseBackLink?: () => void;

  constructor() {
    this.backLinkDestroyRef.onDestroy(() => {
      this.backLinkDestroyed = true;
      this.#clearBackLink();
    });
  }

  /** Sets an application-root-relative Back path, or clears this page's link when passed null. */
  protected setBackLink(path: string | null): void {
    if (path === null) {
      this.#clearBackLink();
      return;
    }
    this.#registerBackLink({ path });
  }

  /** Sets a Back link that runs page-owned logic when activated. */
  protected setBackLinkAction(action: PageBackLinkAction): void {
    this.#registerBackLink(action);
  }

  #registerBackLink(backLink: PageBackLink): void {
    // Angular 18 and 19 expose the destruction state on the component's view.
    if (this.backLinkDestroyed || (this.backLinkDestroyRef.destroyed ?? this.backLinkView?.destroyed)) {
      return;
    }
    this.releaseBackLink = this.backLinkInjector.get(GlobalStore).registerPageBackLink(backLink);
  }

  #clearBackLink(): void {
    this.releaseBackLink?.();
    this.releaseBackLink = undefined;
  }
}
