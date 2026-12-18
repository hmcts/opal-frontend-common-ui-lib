import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { authGuard, REDIRECT_TO_SSO } from '@hmcts/opal-frontend-common/guards/auth';
import {
  businessUnitRoutePermissionsGuard,
  BUSINESS_UNIT_ID_RESOLVER,
} from '@hmcts/opal-frontend-common/guards/business-unit-route-permissions';
import { httpErrorInterceptor } from '@hmcts/opal-frontend-common/interceptors/http-error';
import { AppInsightsService } from '@hmcts/opal-frontend-common/services/app-insights-service';
import { AuthService } from '@hmcts/opal-frontend-common/services/auth-service';
import { OpalUserService } from '@hmcts/opal-frontend-common/services/opal-user-service';
import { OPAL_USER_STATE_MOCK } from '@hmcts/opal-frontend-common/services/opal-user-service/mocks';
import { sessionContextInterceptor } from '@hmcts/opal-frontend-common/services/session-service';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import type { GlobalStoreType } from '@hmcts/opal-frontend-common/stores/global/types';
import { firstValueFrom, retry } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { USER_STATE_MOCK } from '../../services/opal-user-service/mocks/opal-user-state-response.mock';
import { USER_STATE_DOMAIN_MOCK } from '../../services/opal-user-service/mocks/user-state-domain.mock';
import { routing } from './pages.routes';

describe('shared page routing', () => {
  let router: Router;
  let http: HttpTestingController;
  let store: GlobalStoreType;
  let users: OpalUserService;
  let replace: ReturnType<typeof vi.fn>;
  let login: ReturnType<typeof vi.fn>;
  let logException: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    replace = vi.fn();
    login = vi.fn();
    logException = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routing),
        provideHttpClient(withInterceptors([httpErrorInterceptor, sessionContextInterceptor])),
        provideHttpClientTesting(),
        { provide: AppInsightsService, useValue: { logException } },
        { provide: REDIRECT_TO_SSO, useValue: login },
        {
          provide: DOCUMENT,
          useValue: new Proxy(document, {
            set: (target, key, value) => Reflect.set(target, key, value),
            get(target, key) {
              if (key === 'location') return { origin: target.location.origin, replace };
              const value = Reflect.get(target, key);
              return typeof value === 'function' ? value.bind(target) : value;
            },
          }),
        },
      ],
    });

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate');
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(GlobalStore);
    store.setSsoEnabled(false);
    store.setUserStateDomain(USER_STATE_DOMAIN_MOCK);
    store.setUserStateCacheExpirationMilliseconds(60000);
    users = TestBed.inject(OpalUserService);
  });

  afterEach(() => {
    expect(router.navigate).not.toHaveBeenCalled();
    http.expectNone('/sso/logout');
    http.verify();
  });

  async function authenticationRequest() {
    const request = await vi.waitFor(() => http.expectOne('/sso/authenticated'));
    http.expectNone('/api/user-state');
    return request;
  }

  async function authenticateAndWaitForState() {
    const auth = await authenticationRequest();
    auth.flush(true);
    return vi.waitFor(() => http.expectOne('/api/user-state'));
  }

  function requestForStep(step: string) {
    return step === 'authentication' ? authenticationRequest() : authenticateAndWaitForState();
  }

  it.each([
    { sso: true, marker: 'sign-in', destination: '/sso/login' },
    { sso: true, marker: 'changed', destination: '/' },
    { sso: false, marker: 'sign-in', destination: null },
  ])('handles a direct sign-in visit for $marker with SSO $sso', async ({ sso, marker, destination }) => {
    store.setSsoEnabled(sso);
    const navigation = router.navigateByUrl('/sign-in');
    const auth = await authenticationRequest();
    auth.flush(false, { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': marker } });
    await expect(navigation).resolves.toBe(!destination);
    TestBed.tick();

    if (destination) {
      expect(replace).toHaveBeenCalledExactlyOnceWith(destination);
    } else {
      expect(router.url).toBe('/sign-in');
      expect(replace).not.toHaveBeenCalled();
    }
    expect(login).not.toHaveBeenCalled();
  });

  it.each(['authentication', 'account'])('uses one local sign-in check on a marked %s challenge', async (step) => {
    store.setUserState(OPAL_USER_STATE_MOCK);
    const navigation = router.navigateByUrl('/access-denied');
    const request = await requestForStep(step);
    request.flush(false, { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': 'sign-in' } });
    await vi.waitFor(() => expect(router.url).toBe('/sign-in'));
    await navigation;
    TestBed.tick();

    expect(store.userState()).toEqual({});
    expect(store.authenticated()).toBe(false);
    expect(login).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    http.expectNone('/sso/authenticated');
  });

  it.each([
    ['authentication', 'sign-in', '/sso/login'],
    ['account', 'sign-in', '/sso/login'],
    ['authentication', 'changed', '/'],
    ['account', 'changed', '/'],
  ])('redirects once on a marked %s failure (%s)', async (step, marker, destination) => {
    store.setSsoEnabled(true);
    store.setUserState(OPAL_USER_STATE_MOCK);
    const navigation = router.navigateByUrl('/access-denied');
    const request = await requestForStep(step);
    request.flush(false, { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': marker } });
    await expect(navigation).resolves.toBe(false);
    TestBed.tick();

    expect(replace).toHaveBeenCalledExactlyOnceWith(destination);
    expect(login).not.toHaveBeenCalled();
    expect(logException).not.toHaveBeenCalled();
    expect(store.authenticated()).toBe(false);
    expect(store.userState()).toEqual({});
  });

  const outage = { status: 503, statusText: 'Unavailable', headers: { 'X-Opal-Session': 'unavailable' } };

  it.each(['authentication', 'account'])('shows a single service error on an initial %s outage', async (step) => {
    store.setSsoEnabled(true);
    const navigation = router.navigateByUrl('/access-denied');
    const request = await requestForStep(step);
    request.flush({}, outage);
    await navigation;
    await vi.waitFor(() => expect(router.url).toBe('/error/internal-server'));
    expect(router.navigate).toHaveBeenCalledOnce();
    vi.mocked(router.navigate).mockClear();
    expect(store.bannerError().error).toBeFalsy();
    expect(logException).not.toHaveBeenCalled();
    expect(login).not.toHaveBeenCalled();
  });

  it('shows the service error after a cancelled first visit left no page mounted', async () => {
    router.resetConfig([{ path: 'cancelled', canActivate: [() => false], children: [] }, ...routing]);
    await expect(router.navigateByUrl('/cancelled')).resolves.toBe(false);
    expect(router.lastSuccessfulNavigation()).toBeNull();

    const navigation = router.navigateByUrl('/access-denied');
    const state = await authenticateAndWaitForState();
    state.flush({}, outage);
    await navigation;

    await vi.waitFor(() => expect(router.url).toBe('/error/internal-server'));
    expect(router.navigate).toHaveBeenCalledOnce();
    vi.mocked(router.navigate).mockClear();
    expect(store.bannerError().error).toBeFalsy();
  });

  it('keeps the current page when a direct sign-in visit encounters a marked outage', async () => {
    const initial = router.navigateByUrl('/access-denied');
    const active = await authenticateAndWaitForState();
    active.flush(USER_STATE_MOCK);
    await initial;

    const navigation = router.navigateByUrl('/sign-in');
    const auth = await authenticationRequest();
    auth.flush({ detail: 'Temporarily unavailable' }, outage);
    await expect(navigation).resolves.toBe(false);
    expect(router.url).toBe('/access-denied');
    expect(store.bannerError().message).toBe('Temporarily unavailable');
  });

  it.each(['authentication', 'account'])('keeps the mounted page through a marked %s outage', async (step) => {
    store.setSsoEnabled(true);
    const harness = await RouterTestingHarness.create();
    const initial = harness.navigateByUrl('/access-denied');
    const active = await authenticateAndWaitForState();
    active.flush(USER_STATE_MOCK, { headers: { 'X-OPAL-User-State-Cache-TTL-Ms': '0' } });
    const mounted = await initial;

    const navigation = router.navigateByUrl('/access-denied?page=2');
    const request = await requestForStep(step);
    request.flush({ detail: 'Temporarily unavailable', retriable: false }, outage);
    await expect(navigation).resolves.toBe(false);
    expect(router.url).toBe('/access-denied');
    expect(harness.routeDebugElement?.componentInstance).toBe(mounted);
    expect(store.authenticated()).toBe(true);
    expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);
    expect(store.bannerError().message).toBe('Temporarily unavailable');
    expect(logException).not.toHaveBeenCalled();
    expect(login).not.toHaveBeenCalled();

    const retry = router.navigateByUrl('/access-denied?page=2');
    const fresh = await authenticateAndWaitForState();
    fresh.flush(USER_STATE_MOCK);
    await expect(retry).resolves.toBe(true);
    expect(store.bannerError().error).toBeFalsy();
  });

  it('keeps displayed state when the guard joins a refresh blocked before dispatch', async () => {
    const initial = router.navigateByUrl('/access-denied');
    const active = await authenticateAndWaitForState();
    active.flush(USER_STATE_MOCK);
    await initial;

    const navigation = router.navigateByUrl('/access-denied?page=2');
    const auth = await authenticationRequest();
    const refresh = firstValueFrom(users.refreshUserState());
    const state = http.expectOne('/api/user-state');
    const lookup = vi.spyOn(users, 'getLoggedInUserState');
    auth.flush(true);
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
    http.expectNone('/api/user-state');
    state.flush({}, outage);
    await expect(refresh).rejects.toMatchObject({ status: 503 });
    await expect(navigation).resolves.toBe(false);
    expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);
    const next = firstValueFrom(users.getLoggedInUserState());
    http.expectOne('/api/user-state').flush(USER_STATE_MOCK);
    await expect(next).resolves.toEqual(OPAL_USER_STATE_MOCK);
  });

  it.each([
    { status: 503, body: { retriable: true, operation_id: ' TEST-123 ' }, operationId: 'TEST-123' },
    { status: 401, body: 'Unauthorized', operationId: undefined },
    { status: 503, body: { operation_id: '   ' }, operationId: undefined },
    { status: 503, body: { operation_id: 123 }, operationId: undefined },
  ])('shows one error code for account lookup $status with body $body', async ({ status, body, operationId }) => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/access-denied');
    const state = await authenticateAndWaitForState();
    state.flush(body, { status, statusText: 'Account lookup failed' });
    await navigation;

    expect(router.url).toBe('/error/internal-server');
    expect(router.lastSuccessfulNavigation()?.extras.state?.['operationId']).toBe(operationId);
    expect(harness.routeNativeElement?.textContent).toContain(`Error code: ${operationId ?? 'Unavailable'}.`);
    expect(store.bannerError().error).toBeFalsy();
    expect(logException).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status, error: body }));
  });

  it.each([
    { status: 503, destination: '/error/internal-server' },
    { status: 403, destination: '/error/permission-denied' },
    { status: 409, destination: '/error/concurrency-failure' },
  ])('clears expired account state when the interceptor redirects on $status', async ({ status, destination }) => {
    const harness = await RouterTestingHarness.create();
    const initial = harness.navigateByUrl('/access-denied');
    const active = await authenticateAndWaitForState();
    active.flush(USER_STATE_MOCK, { headers: { 'X-OPAL-User-State-Cache-TTL-Ms': '0' } });
    await initial;
    expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);

    const navigation = router.navigateByUrl('/access-denied?page=2');
    const state = await authenticateAndWaitForState();
    const body = { retriable: false, operation_id: 'TEST-503' };
    state.flush(body, { status, statusText: 'Account lookup failed' });
    await expect(navigation).resolves.toBe(false);
    await vi.waitFor(() => expect(router.url).toBe(destination));
    expect(router.navigate).toHaveBeenCalledTimes(1);
    vi.mocked(router.navigate).mockClear();

    if (status === 503) {
      harness.detectChanges();
      expect(harness.routeNativeElement?.textContent).toContain('Error code: TEST-503.');
    }
    expect(logException).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status, error: body }));
    expect(store.bannerError().error).toBeFalsy();
    expect(store.authenticated()).toBe(true);
    expect(login).not.toHaveBeenCalled();
    expect(store.userState()).toEqual({});
  });

  it('clears stale account state when the guard joins a failing refresh', async () => {
    store.setUserState(OPAL_USER_STATE_MOCK);
    const navigation = router.navigateByUrl('/access-denied');
    const auth = await authenticationRequest();
    const refresh = firstValueFrom(users.refreshUserState());
    const state = http.expectOne('/api/user-state');
    const lookup = vi.spyOn(users, 'getLoggedInUserState');
    auth.flush(true);
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
    http.expectNone('/api/user-state');

    state.flush('Service Unavailable', { status: 503, statusText: 'Service Unavailable' });
    await expect(refresh).rejects.toMatchObject({ status: 503 });
    await navigation;
    expect(store.userState()).toEqual({});
  });

  it.each(['clear', 'refresh'])('ignores a superseded sign-in challenge after a cache %s', async (action) => {
    store.setSsoEnabled(true);
    store.setAuthenticated(true);
    const retired = users.getLoggedInUserState({ clearOnError: true }).subscribe({ error: vi.fn() });
    const stale = http.expectOne('/api/user-state');
    retired.unsubscribe();

    if (action === 'clear') users.clearUserStateCache();
    const fresh = firstValueFrom(action === 'refresh' ? users.refreshUserState() : users.getLoggedInUserState());
    const loginContext = crypto.randomUUID();
    http.expectOne('/api/user-state').flush(USER_STATE_MOCK, { headers: { 'X-Opal-Login': loginContext } });
    await fresh;
    expect(stale.cancelled).toBe(true);
    TestBed.tick();

    expect(replace).not.toHaveBeenCalled();
    expect(login).not.toHaveBeenCalled();
    expect(store.authenticated()).toBe(true);
    expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);
    const check = firstValueFrom(TestBed.inject(AuthService).checkAuthenticated());
    const auth = http.expectOne('/sso/authenticated');
    expect(auth.request.headers.get('X-Opal-Login')).toBe(loginContext);
    auth.flush(true, { headers: { 'X-Opal-Login': loginContext } });
    await expect(check).resolves.toBe(true);
  });

  it.each(['clear', 'refresh'])('cancels a resubscribed account lookup on cache %s', async (action) => {
    store.setSsoEnabled(true);
    store.setAuthenticated(true);
    const lookup = users.getLoggedInUserState({ clearOnError: true });
    const initial = firstValueFrom(lookup);
    http.expectOne('/api/user-state').flush({}, outage);
    await expect(initial).rejects.toMatchObject({ status: 503 });

    const complete = vi.fn();
    lookup.subscribe({ complete });
    const pending = http.expectOne('/api/user-state');
    if (action === 'clear') users.clearUserStateCache();
    const current = firstValueFrom(action === 'refresh' ? users.refreshUserState() : users.getLoggedInUserState());
    http.expectOne('/api/user-state').flush(USER_STATE_MOCK);
    await current;

    expect(pending.cancelled).toBe(true);
    expect(complete).toHaveBeenCalledOnce();
    expect(store.authenticated()).toBe(true);
    expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);
    expect(replace).not.toHaveBeenCalled();
  });

  it.each(['refresh', 'new lookup'])('stops an RxJS retry when superseded by a %s', async (action) => {
    const complete = vi.fn();
    users.getLoggedInUserState().pipe(retry(1)).subscribe({ complete });
    http.expectOne('/api/user-state').flush({}, { status: 502, statusText: 'Bad Gateway' });
    const pending = http.expectOne('/api/user-state');

    const current = firstValueFrom(action === 'refresh' ? users.refreshUserState() : users.getLoggedInUserState());
    http.expectOne('/api/user-state').flush(USER_STATE_MOCK);
    await expect(current).resolves.toEqual(OPAL_USER_STATE_MOCK);
    expect(pending.cancelled).toBe(true);
    expect(complete).toHaveBeenCalledOnce();
  });

  it('does not dispatch a superseded account lookup on a late subscription', async () => {
    const retired = users.getLoggedInUserState();
    const fresh = firstValueFrom(users.refreshUserState());
    http.expectOne('/api/user-state').flush(USER_STATE_MOCK);
    await fresh;

    const complete = vi.fn();
    retired.subscribe({ next: () => expect.fail('Superseded account lookup emitted'), complete });
    http.expectNone('/api/user-state');
    expect(complete).toHaveBeenCalledOnce();
    expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);
  });

  describe('business-unit permission lookup', () => {
    function configurePermissionRoute(accessDeniedPath?: string) {
      router.resetConfig([
        {
          path: 'editor',
          canActivate: [authGuard],
          children: [
            {
              path: 'edit',
              canActivate: [businessUnitRoutePermissionsGuard],
              providers: [{ provide: BUSINESS_UNIT_ID_RESOLVER, useValue: { resolveBusinessUnitId: () => 1 } }],
              data: { routePermissionId: [1], accessDeniedPath },
              children: [],
            },
          ],
        },
        { path: 'denied', children: [] },
        ...routing,
      ]);
    }

    it.each([false, true])(
      'keeps the 409 banner and denial route for a retriable conflict (shared = %s)',
      async (shared) => {
        configurePermissionRoute('/denied');
        const navigation = router.navigateByUrl('/editor/edit');
        const auth = await authenticationRequest();
        const complete = vi.fn();
        if (shared) users.getLoggedInUserState().subscribe({ complete });
        const lookup = vi.spyOn(users, 'getLoggedInUserState');
        auth.flush(true);
        await vi.waitFor(() => expect(lookup).toHaveBeenCalledOnce());
        http
          .expectOne('/api/user-state')
          .flush({ retriable: true, detail: 'Please try again' }, { status: 409, statusText: 'Conflict' });

        await expect(navigation).resolves.toBe(true);
        expect(router.url).toBe('/denied');
        expect(store.bannerError().message).toBe('Please try again');
        if (shared) expect(complete).toHaveBeenCalledOnce();
        expect(logException).not.toHaveBeenCalled();
      },
    );

    it('cancels a superseded permission lookup without visiting the denial route', async () => {
      configurePermissionRoute();
      await router.navigateByUrl('/error/permission-denied');
      const navigation = router.navigateByUrl('/editor/edit');
      const request = await authenticateAndWaitForState();
      users.clearUserStateCache();
      expect(request.cancelled).toBe(true);
      await expect(navigation).resolves.toBe(false);
      expect(router.url).toBe('/error/permission-denied');
      expect(store.bannerError().error).toBeFalsy();
    });

    it('checks the protected default denial page after a retriable conflict', async () => {
      configurePermissionRoute();
      const navigation = router.navigateByUrl('/editor/edit');
      const lookup = await authenticateAndWaitForState();
      lookup.flush({ retriable: true }, { status: 409, statusText: 'Conflict' });
      expect(store.bannerError().error).toBe(true);

      const next = await authenticateAndWaitForState();
      next.flush(USER_STATE_MOCK);
      await expect(navigation).resolves.toBe(true);
      expect(router.url).toBe('/access-denied');
      expect(store.bannerError().error).toBeFalsy();
    });

    it('retains the concurrency error page for a non-retriable conflict', async () => {
      configurePermissionRoute();
      const navigation = router.navigateByUrl('/editor/edit');
      const request = await authenticateAndWaitForState();
      request.flush({ retriable: false }, { status: 409, statusText: 'Conflict' });
      await navigation;
      await vi.waitFor(() => expect(router.url).toBe('/error/concurrency-failure'));
      expect(router.navigate).toHaveBeenCalledOnce();
      vi.mocked(router.navigate).mockClear();
      expect(store.bannerError().error).toBeFalsy();
    });
  });

  it('cancels an invalidated account guard without clearing the newer session', async () => {
    const navigation = router.navigateByUrl('/access-denied');
    const stale = await authenticateAndWaitForState();
    users.clearUserStateCache();

    const fresh = firstValueFrom(users.getLoggedInUserState());
    http.expectOne('/api/user-state').flush(USER_STATE_MOCK);
    await fresh;
    expect(stale.cancelled).toBe(true);
    await expect(navigation).resolves.toBe(false);

    expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);
    await expect(firstValueFrom(users.getLoggedInUserState())).resolves.toEqual(OPAL_USER_STATE_MOCK);
    http.expectNone('/api/user-state');
  });

  describe.each([false, true])('with SSO enabled = %s', (ssoEnabled) => {
    beforeEach(() => store.setSsoEnabled(ssoEnabled));

    it.each([
      { status: 401, statusText: 'Unauthorized' },
      { status: 503, statusText: 'Service Unavailable' },
    ])('rejects a failed account lookup ($status) without ending a valid session and allows retry', async (error) => {
      // The store can still hold the last known permissions after the local cache has expired.
      store.setUserState(OPAL_USER_STATE_MOCK);
      const navigation = router.navigateByUrl('/access-denied');
      const state = await authenticateAndWaitForState();
      state.flush(error.statusText, error);
      http.expectNone('/sso/logout');

      await expect(navigation).resolves.toBe(true);
      expect(router.url).toBe('/error/internal-server');
      expect(store.userState()).toEqual({});
      expect(store.authenticated()).toBe(true);
      expect(login).not.toHaveBeenCalled();
      expect(logException).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(error));

      const retry = router.navigateByUrl('/access-denied');
      const freshState = await authenticateAndWaitForState();
      freshState.flush(USER_STATE_MOCK);
      await expect(retry).resolves.toBe(true);
      expect(router.url).toBe('/access-denied');
      expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);
    });

    it.each([
      { status: 200, statusText: 'OK' },
      { status: 401, statusText: 'Unauthorized' },
    ])('clears warm permissions on authentication $status false without looking up state', async (response) => {
      const warmState = firstValueFrom(users.getLoggedInUserState());
      http.expectOne('/api/user-state').flush(USER_STATE_MOCK);
      await warmState;
      const getState = vi.spyOn(users, 'getLoggedInUserState');

      const navigation = router.navigateByUrl('/access-denied');
      const auth = await authenticationRequest();
      expect(getState).not.toHaveBeenCalled();
      auth.flush(false, response);
      await expect(navigation).resolves.toBe(!ssoEnabled);

      expect(router.url).toBe(ssoEnabled ? '/' : '/sign-in');
      expect(login).toHaveBeenCalledTimes(ssoEnabled ? 1 : 0);
      expect(store.userState()).toEqual({});
      expect(getState).not.toHaveBeenCalled();
      http.expectNone('/sso/authenticated');
      http.expectNone('/api/user-state');
    });

    it('shows the service error without looking up state when authentication fails', async () => {
      const getState = vi.spyOn(users, 'getLoggedInUserState');
      const navigation = router.navigateByUrl('/access-denied');
      const auth = await authenticationRequest();
      auth.flush('Service Unavailable', { status: 503, statusText: 'Service Unavailable' });

      await expect(navigation).resolves.toBe(true);
      expect(router.url).toBe('/error/internal-server');
      expect(getState).not.toHaveBeenCalled();
      expect(login).not.toHaveBeenCalled();
      expect(logException).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: 503 }));
    });
  });

  it('checks again on a fresh sign-in visit after the one-use local redirect', async () => {
    const check = vi.spyOn(TestBed.inject(AuthService), 'checkAuthenticated');
    const navigation = router.navigateByUrl('/account-created');
    const auth = await authenticationRequest();
    auth.flush(false);
    await navigation;
    expect(router.url).toBe('/sign-in');
    expect(check).toHaveBeenCalledTimes(1);

    await router.navigateByUrl('/error/permission-denied');
    const freshVisit = router.navigateByUrl('/sign-in');
    const freshAuth = await authenticationRequest();
    freshAuth.flush(false, { status: 401, statusText: 'Unauthorized' });
    await freshVisit;
    expect(router.url).toBe('/sign-in');
    expect(check).toHaveBeenCalledTimes(2);
  });

  it.each(['PENDING', null])('allows a later active account after a status of %s', async (status) => {
    const pending = router.navigateByUrl('/access-denied');
    const state = await authenticateAndWaitForState();
    state.flush({ ...USER_STATE_MOCK, status }, { headers: { 'X-OPAL-User-State-Cache-TTL-Ms': '0' } });
    const accountCreatedAuth = await authenticationRequest();
    accountCreatedAuth.flush(true);
    await pending;
    expect(router.url).toBe('/account-created');
    http.expectNone('/api/user-state');

    const active = router.navigateByUrl('/access-denied');
    const freshState = await authenticateAndWaitForState();
    freshState.flush(USER_STATE_MOCK);
    await active;
    expect(router.url).toBe('/access-denied');
  });

  it('checks authentication before cached account state when only the query changes', async () => {
    const initial = router.navigateByUrl('/access-denied');
    const state = await authenticateAndWaitForState();
    state.flush(USER_STATE_MOCK);
    await initial;
    const getState = vi.spyOn(users, 'getLoggedInUserState');

    const next = router.navigateByUrl('/access-denied?page=2');
    const auth = await authenticationRequest();
    expect(getState).not.toHaveBeenCalled();
    auth.flush(true);
    await expect(next).resolves.toBe(true);
    expect(getState).toHaveBeenCalledTimes(1);
    http.expectNone('/api/user-state');
  });

  it('cancels a pending authentication check when navigating to a public page', async () => {
    const navigation = router.navigateByUrl('/access-denied');
    const auth = await authenticationRequest();
    await router.navigateByUrl('/error/permission-denied');
    await expect(navigation).resolves.toBe(false);
    expect(auth.cancelled).toBe(true);
    expect(router.url).toBe('/error/permission-denied');
    expect(login).not.toHaveBeenCalled();
  });

  it('cancels the old account lookup after leaving and invalidating state', async () => {
    const navigation = router.navigateByUrl('/access-denied');
    const state = await authenticateAndWaitForState();
    await router.navigateByUrl('/error/permission-denied');
    await expect(navigation).resolves.toBe(false);
    users.clearUserStateCache();

    expect(state.cancelled).toBe(true);
    expect(store.userState()).toEqual({});
    expect(router.url).toBe('/error/permission-denied');
    expect(login).not.toHaveBeenCalled();
  });
});
