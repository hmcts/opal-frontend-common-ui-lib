import { isPlatformBrowser } from '@angular/common';
import { HttpInterceptorFn } from '@angular/common/http';
import {
  afterNextRender,
  DOCUMENT,
  inject,
  InjectionToken,
  Injector,
  PLATFORM_ID,
  signal,
  WritableSignal,
} from '@angular/core';
import { tap } from 'rxjs';
import { sessionFailure } from '@hmcts/opal-frontend-common/interceptors/helpers';
import { SSO_ENDPOINTS } from '@hmcts/opal-frontend-common/services/auth-service/constants';
import { isStaleUserStateChallenge, OpalUserService } from '@hmcts/opal-frontend-common/services/opal-user-service';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';

const SESSION_REDIRECT = new InjectionToken<{ pending: WritableSignal<boolean>; injector: Injector }>(
  'sessionRedirect',
  {
    providedIn: 'root',
    factory: () => ({ pending: signal(false), injector: inject(Injector) }),
  },
);

/** The application shell removes the editor before the browser leaves for sign-in. */
export function injectSessionRedirect() {
  return inject(SESSION_REDIRECT).pending.asReadonly();
}

export const sessionContextInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return next(req);

  const store = inject(GlobalStore);
  const users = inject(OpalUserService);
  const document = inject(DOCUMENT);
  const { pending, injector } = inject(SESSION_REDIRECT);

  return next(req).pipe(
    tap({
      error: (error: unknown) => {
        if (sessionFailure(error) !== 'sign-in' || !store.ssoEnabled() || pending()) return;
        if (isStaleUserStateChallenge(error, req.context)) return;

        pending.set(true);
        users.clearUserStateCache();
        store.setAuthenticated(false);
        // Use the root injector so the redirect survives removal of a component's upload client.
        afterNextRender(() => document.location.replace(SSO_ENDPOINTS.login), { injector });
      },
    }),
  );
};
