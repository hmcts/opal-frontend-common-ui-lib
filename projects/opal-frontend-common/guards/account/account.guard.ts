import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, RedirectCommand, Router } from '@angular/router';
import { map, catchError, of } from 'rxjs';
import { OpalUserService } from '@hmcts/opal-frontend-common/services/opal-user-service';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import { PAGES_ROUTING_PATHS } from '@hmcts/opal-frontend-common/pages/routing/constants';

/**
 * Allows active users to proceed and redirects other account statuses to the Account Created page.
 * If the lookup fails, the service clears cached state and the guard returns the service error page.
 *
 * @returns An observable that emits `true` to activate the route or a redirect, with an operation ID when available.
 */
export const accountGuard: CanActivateFn = () => {
  const opalUserService = inject(OpalUserService);
  const router = inject(Router);
  const store = inject(GlobalStore);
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
    catchError((error: unknown) => {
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
