import { ChangeDetectorRef, DestroyRef, inject, Injector, type ViewRef } from '@angular/core';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import type { PageBackLinkAction, PageBackLinkRegistration } from '@hmcts/opal-frontend-common/stores/global/types';

export abstract class AbstractBackLinkBaseComponent {
  private readonly backLinkInjector = inject(Injector);
  private readonly backLinkDestroyRef = inject(DestroyRef);
  private readonly backLinkView = inject(ChangeDetectorRef, { optional: true }) as ViewRef | null;
  private backLinkDestroyed = false;
  private releaseBackLink: (() => void) | null = null;

  constructor() {
    this.backLinkDestroyRef.onDestroy(() => {
      this.backLinkDestroyed = true;
      this.clearPageBackLink();
    });
  }

  private registerPageBackLink(backLink: PageBackLinkRegistration): void {
    // Angular 18 and 19 expose the destruction state on the component's view.
    if (this.backLinkDestroyed || (this.backLinkDestroyRef.destroyed ?? this.backLinkView?.destroyed)) {
      return;
    }
    this.releaseBackLink = this.backLinkInjector.get(GlobalStore).registerPageBackLink(backLink);
  }

  private clearPageBackLink(): void {
    this.releaseBackLink?.();
    this.releaseBackLink = null;
  }

  /** Sets an application-root-relative Back path, or clears this page's link when passed null. */
  protected setBackLink(path: string | null): void {
    if (path === null) {
      this.clearPageBackLink();
      return;
    }
    this.registerPageBackLink({ path });
  }

  /** Sets a Back link that runs page-owned logic when activated. */
  protected setBackLinkAction(action: PageBackLinkAction): void {
    this.registerPageBackLink(action);
  }
}
