import { HttpErrorResponse, HttpHeaders, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  DOCUMENT,
  inject,
  InjectionToken,
  Injector,
  PLATFORM_ID,
  signal,
  untracked,
  WritableSignal,
} from '@angular/core';
import { Subject, takeUntil, tap, throwError } from 'rxjs';
import { sessionEndpoint, sessionFailure } from '@hmcts/opal-frontend-common/interceptors/helpers';
import { SSO_ENDPOINTS } from '@hmcts/opal-frontend-common/services/auth-service/constants';
import { OpalUserService, USER_STATE_INVALIDATED } from '@hmcts/opal-frontend-common/services/opal-user-service';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';

const loginHeader = 'X-Opal-Login';

// One context per browser application. Undefined means unverified, null means an access-only login.
const SESSION_CONTEXT = new InjectionToken<{
  login?: string | null;
  blocked: WritableSignal<HttpErrorResponse | null>;
  cancel: Subject<never>;
  injector: Injector;
}>('opalSessionContext', {
  providedIn: 'root',
  factory: () => ({
    blocked: signal<HttpErrorResponse | null>(null),
    cancel: new Subject<never>(),
    injector: inject(Injector),
  }),
});

/** The app shell removes the current editor before a forced browser navigation. */
export function injectSessionRedirect() {
  return inject(SESSION_CONTEXT).blocked.asReadonly();
}

export const sessionContextInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return next(req);
  const document = inject(DOCUMENT);
  const endpoint = sessionEndpoint(req.url, document);
  if (!endpoint) return next(req);
  const context = inject(SESSION_CONTEXT);
  // An effect that sends a request must not run again when a redirect starts.
  const blocked = untracked(context.blocked);
  if (blocked) return throwError(() => blocked);
  const store = inject(GlobalStore);
  const users = inject(OpalUserService);

  function redirect(reason: 'sign-in' | 'changed'): void {
    if (untracked(context.blocked)) return;
    const failure = new HttpErrorResponse({ status: 401, headers: new HttpHeaders({ 'X-Opal-Session': reason }) });
    context.blocked.set(failure);
    // Stop pending digests, responses and retry timers without signalling a successful completion.
    context.cancel.error(failure);
    users.clearUserStateCache();
    store.setAuthenticated(false);
    // The root injector survives removal of the editor, its upload client and its beforeunload listener.
    afterNextRender(() => document.location.replace(reason === 'changed' ? '/' : SSO_ENDPOINTS.login), {
      injector: context.injector,
    });
  }

  const outgoing = context.login ? req.clone({ setHeaders: { [loginHeader]: context.login } }) : req;
  const response = next(outgoing);
  const current = endpoint === 'account' ? response.pipe(takeUntil(req.context.get(USER_STATE_INVALIDATED))) : response;
  return current.pipe(
    takeUntil(context.cancel),
    tap({
      next: (event) => {
        if (!(event instanceof HttpResponse) || req.method !== 'GET' || endpoint === 'proxy') return;
        if (endpoint === 'authentication' ? event.body !== true : !event.body) return;
        const login = event.headers.get(loginHeader);
        if (context.login === undefined) context.login = login;
        if (context.login !== login) {
          redirect('changed');
          throw untracked(context.blocked);
        }
      },
      error: (error: unknown) => {
        const reason = sessionFailure(error);
        if (reason === 'changed' || (reason === 'sign-in' && untracked(store.ssoEnabled))) redirect(reason);
      },
    }),
  );
};
