import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { REDIRECT_TO_SSO } from '@hmcts/opal-frontend-common/guards/auth';
import { httpErrorInterceptor } from '@hmcts/opal-frontend-common/interceptors/http-error';
import { AppInsightsService } from '@hmcts/opal-frontend-common/services/app-insights-service';
import { AuthService } from '@hmcts/opal-frontend-common/services/auth-service';
import { OpalUserService } from '@hmcts/opal-frontend-common/services/opal-user-service';
import { OPAL_USER_STATE_MOCK } from '@hmcts/opal-frontend-common/services/opal-user-service/mocks';
import { sessionContextInterceptor } from '@hmcts/opal-frontend-common/services/session-service';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import type { GlobalStoreType } from '@hmcts/opal-frontend-common/stores/global/types';
import { firstValueFrom } from 'rxjs';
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

  const challenge = { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': 'sign-in' } };

  it.each([true, false])('handles a direct sign-in challenge with SSO enabled = %s', async (sso) => {
    store.setSsoEnabled(sso);
    const navigation = router.navigateByUrl('/sign-in');
    const auth = await authenticationRequest();
    auth.flush(false, challenge);
    await expect(navigation).resolves.toBe(!sso);
    TestBed.tick();

    if (sso) {
      expect(replace).toHaveBeenCalledExactlyOnceWith('/sso/login');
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
    request.flush(false, challenge);
    await vi.waitFor(() => expect(router.url).toBe('/sign-in'));
    await navigation;
    TestBed.tick();

    expect(store.userState()).toEqual({});
    expect(store.authenticated()).toBe(false);
    expect(login).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    http.expectNone('/sso/authenticated');
  });

  it.each(['authentication', 'account'])('redirects once on a marked %s challenge', async (step) => {
    store.setSsoEnabled(true);
    store.setUserState(OPAL_USER_STATE_MOCK);
    const navigation = router.navigateByUrl('/access-denied');
    const request = await requestForStep(step);
    request.flush(false, challenge);
    await expect(navigation).resolves.toBe(false);
    TestBed.tick();

    expect(replace).toHaveBeenCalledExactlyOnceWith('/sso/login');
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

  it.each(['clear', 'refresh'])('ignores a delayed sign-in challenge after a cache %s', async (action) => {
    store.setSsoEnabled(true);
    store.setAuthenticated(true);
    const original = firstValueFrom(users.getLoggedInUserState());
    const stale = http.expectOne('/api/user-state');
    if (action === 'clear') users.clearUserStateCache();

    const fresh = firstValueFrom(action === 'clear' ? users.getLoggedInUserState() : users.refreshUserState());
    http.expectOne('/api/user-state').flush(USER_STATE_MOCK);
    await fresh;
    stale.flush(false, challenge);
    await expect(original).rejects.toMatchObject({ status: 401 });
    TestBed.tick();

    expect(replace).not.toHaveBeenCalled();
    expect(store.authenticated()).toBe(true);
    expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);
    await expect(firstValueFrom(users.getLoggedInUserState())).resolves.toEqual(OPAL_USER_STATE_MOCK);
    http.expectNone('/api/user-state');
  });

  it('stops an outdated account guard without redirecting the new session to sign-in', async () => {
    store.setSsoEnabled(true);
    const navigation = router.navigateByUrl('/access-denied');
    const stale = await authenticateAndWaitForState();
    const fresh = firstValueFrom(users.refreshUserState());
    http.expectOne('/api/user-state').flush(USER_STATE_MOCK);
    await fresh;

    stale.flush(false, challenge);
    await expect(navigation).resolves.toBe(false);
    TestBed.tick();

    expect(replace).not.toHaveBeenCalled();
    expect(login).not.toHaveBeenCalled();
    expect(store.authenticated()).toBe(true);
    expect(store.userState()).toEqual(OPAL_USER_STATE_MOCK);
  });

  it('keeps a newer session when an invalidated account lookup fails', async () => {
    const navigation = router.navigateByUrl('/access-denied');
    const stale = await authenticateAndWaitForState();
    users.clearUserStateCache();

    const fresh = firstValueFrom(users.getLoggedInUserState());
    http.expectOne('/api/user-state').flush(USER_STATE_MOCK);
    await fresh;
    stale.flush('Service Unavailable', { status: 503, statusText: 'Service Unavailable' });
    await navigation;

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

  it('checks only authentication on account-created and permits a later active account', async () => {
    const pending = router.navigateByUrl('/access-denied');
    const state = await authenticateAndWaitForState();
    state.flush({ ...USER_STATE_MOCK, status: 'PENDING' }, { headers: { 'X-OPAL-User-State-Cache-TTL-Ms': '0' } });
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

  it.each([200, 401])('ignores a late account response (%s) after leaving and invalidating state', async (status) => {
    const navigation = router.navigateByUrl('/access-denied');
    const state = await authenticateAndWaitForState();
    await router.navigateByUrl('/error/permission-denied');
    await expect(navigation).resolves.toBe(false);
    users.clearUserStateCache();

    if (status === 401) {
      state.flush('Unauthorized', { status, statusText: 'Unauthorized' });
    } else {
      state.flush(USER_STATE_MOCK);
    }
    expect(store.userState()).toEqual({});
    expect(router.url).toBe('/error/permission-denied');
    expect(login).not.toHaveBeenCalled();
  });
});
