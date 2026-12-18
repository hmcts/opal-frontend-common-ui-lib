import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, RedirectCommand, Router } from '@angular/router';
import { map, catchError, defaultIfEmpty, of } from 'rxjs';
import { injectSessionGuard } from '@hmcts/opal-frontend-common/guards/auth';
import { OpalUserService } from '@hmcts/opal-frontend-common/services/opal-user-service';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import { PAGES_ROUTING_PATHS } from '@hmcts/opal-frontend-common/pages/routing/constants';

/**
 * Allows active users to proceed and redirects other account statuses to the Account Created page.
 * Handle session failures first. Ordinary lookup failures clear stale permissions and open the service error page.
 *
 * @returns An observable that emits `true` to activate the route or a redirect, with an operation ID when available.
 */
export const accountGuard: CanActivateFn = () => {
  const opalUserService = inject(OpalUserService);
  const router = inject(Router);
  const store = inject(GlobalStore);
  const { sessionGuardFailure } = injectSessionGuard();
  const previousBanner = store.bannerError();

  const redirectToAccountCreated = () => router.createUrlTree([`/${PAGES_ROUTING_PATHS.children.accountCreated}`]);

  return opalUserService.getLoggedInUserState({ clearOnError: true }).pipe(
    map((userState) => {
      if (userState?.status === 'active') {
        return true;
      }

      if (userState?.status === 'created') {
        return redirectToAccountCreated();
      }

      return redirectToAccountCreated();
    }),
    defaultIfEmpty(false),
    catchError((error: unknown) => {
      const result = sessionGuardFailure(error);
      if (result !== undefined) return of(result);

      const errorPage = router.createUrlTree([`/${PAGES_ROUTING_PATHS.children.internalServerError}`]);
      if (!(error instanceof HttpErrorResponse)) {
        return of(errorPage);
      }

      // The interceptor sets the retriable error banner before forwarding the failure to this guard.
      const operationId: unknown = error.error?.operation_id;
      const banner = store.bannerError();
      if (banner !== previousBanner && banner.error && banner.operationId === (operationId || null)) {
        store.resetBannerError();
      }

      return of(
        typeof operationId === 'string' && operationId.trim()
          ? new RedirectCommand(errorPage, { state: { operationId: operationId.trim() } })
          : errorPage,
      );
    }),
  );
};
