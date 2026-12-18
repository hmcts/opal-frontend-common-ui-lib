import { catchError, EMPTY } from 'rxjs';
import { HttpClient, HttpErrorResponse, HttpHeaders, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { authGuard, REDIRECT_TO_SSO } from '@hmcts/opal-frontend-common/guards/auth';
import { contentDigestInterceptor } from '@hmcts/opal-frontend-common/interceptors/content-digest';
import { createEnvironmentInjector, DOCUMENT, effect, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { httpErrorInterceptor } from '@hmcts/opal-frontend-common/interceptors/http-error';
import { httpRetryInterceptor, withHttpRetry } from '@hmcts/opal-frontend-common/interceptors/http-retry';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import { AppInsightsService } from '@hmcts/opal-frontend-common/services/app-insights-service';
import { sessionContextInterceptor, sessionFailure } from '@hmcts/opal-frontend-common/services/session-service';

it.each([1, 2])('does not retain a login context in SSR injector %s', () => {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withInterceptors([sessionContextInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(HttpClient).get('/sso/authenticated').subscribe();
  http.expectOne('/sso/authenticated').flush(true, { headers: { 'X-Opal-Login': crypto.randomUUID() } });
  TestBed.inject(HttpClient).get('/opal-user-service/info').subscribe();
  const read = http.expectOne('/opal-user-service/info');
  expect(read.request.headers.has('X-Opal-Login')).toBe(false);
  read.flush({});
  http.verify();
});
describe('OPAL login context', () => {
  let client: HttpClient, http: HttpTestingController;
  const url = '/opal-fines-service/save';
  const header = 'X-Opal-Login';
  const auth = '/sso/authenticated';
  const report = vi.fn();
  const replace = vi.fn();
  beforeEach(() => {
    report.mockClear();
    replace.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(
          withInterceptors([
            httpErrorInterceptor,
            sessionContextInterceptor,
            (req, next) => (req.url.endsWith('/digest') ? contentDigestInterceptor(req, next) : next(req)),
            httpRetryInterceptor,
          ]),
        ),
        provideHttpClientTesting(),
        {
          provide: DOCUMENT,
          useValue: new Proxy(document, {
            get(target, key) {
              if (key === 'location') return { origin: target.location.origin, replace };
              const value = Reflect.get(target, key);
              return typeof value === 'function' ? value.bind(target) : value;
            },
          }),
        },
        { provide: REDIRECT_TO_SSO, useValue: vi.fn() },
        { provide: AppInsightsService, useValue: { logException: report } },
      ],
    });
    TestBed.inject(GlobalStore).setSsoEnabled(true);
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it.each(['GET', 'POST', 'DELETE'])('sends one %s from an effect when the banner changes', (method) => {
    const body = method === 'POST' ? new FormData() : undefined;
    let runs = 0;
    const requestEffect = TestBed.runInInjectionContext(() =>
      effect(() => {
        // Bound the regression so an unintended signal dependency cannot loop indefinitely.
        if (++runs <= 2) client.request(method, url + '/digest', { body }).subscribe();
      }),
    );
    try {
      TestBed.tick();
      const requests = http.match({ method, url: url + '/digest' });
      expect(requests).toHaveLength(1);
      TestBed.inject(GlobalStore).resetBannerError();
      TestBed.tick();
      requests[0].flush({});
      TestBed.tick();
      expect(runs).toBe(1);
      http.expectNone(url + '/digest');
    } finally {
      requestEffect.destroy();
    }
  });

  it('reports one challenge to the effect that started the request', () => {
    const error = vi.fn();
    const requestEffect = TestBed.runInInjectionContext(() =>
      effect(() => {
        client.get(url).subscribe({ error });
      }),
    );
    try {
      TestBed.tick();
      http.expectOne(url).flush(false, {
        status: 401,
        statusText: 'Unauthorized',
        headers: { 'X-Opal-Session': 'sign-in' },
      });
      TestBed.tick();

      expect(error).toHaveBeenCalledOnce();
      expect(replace).toHaveBeenCalledExactlyOnceWith('/sso/login');
      http.expectNone(url);
    } finally {
      requestEffect.destroy();
    }
  });

  it('redirects to Microsoft once on a blocked Save, even with an active guard and a second Save', async () => {
    const error = vi.fn();
    client.post(url, {}).subscribe({ error });
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: 'editor', canActivate: [authGuard], children: [] }]);
    const navigating = router.navigateByUrl('/editor');
    const check = await vi.waitFor(() => http.expectOne(auth));
    http
      .expectOne(url)
      .flush(null, { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': 'sign-in' } });
    expect(check.cancelled).toBe(true);
    expect(replace).not.toHaveBeenCalled();
    TestBed.tick();
    expect(replace).toHaveBeenCalledWith('/sso/login');
    await expect(navigating).resolves.toBe(false);
    expect(TestBed.inject(REDIRECT_TO_SSO)).not.toHaveBeenCalled();
    expect(error.mock.calls[0][0].url).toBe(url);
    client.post(url, {}).subscribe({ error });
    http.expectNone(url);
    expect(replace).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledTimes(2);
    expect(report).not.toHaveBeenCalled();
  });

  it.each([
    ['sign-in', '/sso/login'],
    ['changed', '/'],
  ])('finishes the %s redirect after the upload client is destroyed', (reason, destination) => {
    const upload = '/opal-file-handling-service/upload';
    const child = createEnvironmentInjector(
      [
        provideHttpClient(withInterceptors([httpErrorInterceptor, sessionContextInterceptor])),
        provideHttpClientTesting(),
      ],
      TestBed.inject(EnvironmentInjector),
    );
    const error = vi.fn();
    child.get(HttpClient).post(upload, new FormData()).subscribe({ error });
    const backend = child.get(HttpTestingController);
    backend.expectOne(upload).flush(null, {
      status: 401,
      statusText: 'Unauthorized',
      headers: { 'X-Opal-Session': reason },
    });
    backend.verify();
    child.destroy();

    expect(replace).not.toHaveBeenCalled();
    client.get(auth).subscribe({ error });
    http.expectNone(auth);
    expect(error).toHaveBeenCalledTimes(2);
    TestBed.tick();
    expect(replace).toHaveBeenCalledExactlyOnceWith(destination);
  });

  it('leaves stub sign-in in the application', () => {
    TestBed.inject(GlobalStore).setSsoEnabled(false);
    client.get(auth).subscribe({ error: vi.fn() });
    http
      .expectOne(auth)
      .flush(false, { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': 'sign-in' } });
    TestBed.tick();
    expect(replace).not.toHaveBeenCalled();
  });

  it('returns a stale tab home without signing out the replacement login', () => {
    const error = vi.fn();
    client.post(url, {}).subscribe({ error });
    http
      .expectOne(url)
      .flush(null, { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': 'changed' } });
    TestBed.tick();
    expect(replace).toHaveBeenCalledWith('/');
    expect(replace).toHaveBeenCalledOnce();
    http.expectNone('/sso/logout');
  });

  it.each(['/sso/authenticated', '/api/user-state', '/opal-user-service/list'])(
    'blocks a late %s success after a sign-in challenge',
    (path) => {
      const error = vi.fn(),
        next = vi.fn();
      client.get(path).subscribe({ error, next });
      const slow = http.expectOne(path);
      client.post(url, {}).subscribe({ error: () => undefined });
      http
        .expectOne(url)
        .flush(null, { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': 'sign-in' } });
      expect(slow.cancelled).toBe(true);
      expect(next).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledOnce();
      expect(sessionFailure(error.mock.calls[0][0])).toBe('sign-in');
    },
  );
  it('cancels a pending digest before it can dispatch a write', async () => {
    const hash = vi.spyOn(crypto.subtle, 'digest').mockResolvedValueOnce(new ArrayBuffer(64));
    try {
      const error = vi.fn();
      client.post(url + '/digest', {}).subscribe({ error });
      expect(hash).toHaveBeenCalledOnce();
      client.get(auth).subscribe({ error });
      http
        .expectOne(auth)
        .flush(null, { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': 'sign-in' } });
      await new Promise((resolve) => setTimeout(resolve, 0));
      http.expectNone(url + '/digest');
      expect(error).toHaveBeenCalledTimes(2);
    } finally {
      hash.mockRestore();
    }
  });

  it.each([auth, '/api/user-state'])('keeps the outage banner when an overlapping %s succeeds', (late) => {
    const failed = late === auth ? '/api/user-state' : auth;
    const store = TestBed.inject(GlobalStore);
    client.get(failed).subscribe({ error: vi.fn() });
    client.get(late).subscribe();
    http
      .expectOne(failed)
      .flush(
        { detail: 'Temporarily unavailable' },
        { status: 503, statusText: 'Unavailable', headers: { 'X-Opal-Session': 'unavailable' } },
      );
    http.expectOne(late).flush(late === auth ? true : {});
    expect(store.bannerError().message).toBe('Temporarily unavailable');
    client.get(failed).subscribe();
    http.expectOne(failed).flush({});
    expect(store.bannerError().error).toBeFalsy();
  });

  it('routes an initial resolver outage to the service error page even when the resolver swallows it', async () => {
    const router = TestBed.inject(Router);
    const path = '/opal-maintenance-service/draft-casefiles/1';
    router.resetConfig([
      { path: 'draft', resolve: { draft: () => client.get(path).pipe(catchError(() => EMPTY)) }, children: [] },
      { path: 'error/internal-server', children: [] },
    ]);
    const navigating = router.navigateByUrl('/draft');
    const draft = await vi.waitFor(() => http.expectOne(path));
    draft.flush(null, { status: 503, statusText: 'Unavailable', headers: { 'X-Opal-Session': 'unavailable' } });
    await navigating;
    await vi.waitFor(() => expect(router.url).toBe('/error/internal-server'));
    expect(replace).not.toHaveBeenCalled();
  });

  it('checks the login and sends one Save when the browser lacks URL.canParse', () => {
    class BrowserURL extends URL {}
    Object.defineProperty(BrowserURL, 'canParse', { value: undefined });
    vi.stubGlobal('URL', BrowserURL);
    try {
      const error = vi.fn();
      const context = crypto.randomUUID();
      client.get(auth).subscribe({ error });
      http.expectOne(auth).flush(true, { headers: { [header]: context } });

      client.post(url, {}).subscribe({ error });
      const save = http.expectOne({ method: 'POST', url });
      expect(save.request.headers.get(header)).toBe(context);
      save.flush({});

      for (const path of ['/assets/config', 'https://example.invalid' + url, 'https://[bad']) {
        client.get(path).subscribe({ error });
        const read = http.expectOne(path);
        expect(read.request.headers.has(header)).toBe(false);
        read.flush({});
      }
      expect(error).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends the pinned context only on same-origin OPAL paths', () => {
    const context = crypto.randomUUID();
    client.get(auth).subscribe();
    http.expectOne(auth).flush(true, { headers: { [header]: context } });
    for (const path of [
      url,
      '/api/user-state',
      '/opal-maintenance-service/cases',
      '/opal-file-handling-service/upload',
      '/opal-user-service/info',
    ]) {
      client.get(path).subscribe();
      const r = http.expectOne(path);
      expect(r.request.headers.get(header)).toBe(context);
      r.flush({}, { headers: { [header]: context } });
    }
    for (const path of ['https://example.invalid' + url, '/opal-fines-service-other', '/sso/login', 'https://[bad']) {
      client.get(path).subscribe();
      const r = http.expectOne(path);
      expect(r.request.headers.has(header)).toBe(false);
      r.flush({});
    }
  });
  it('leaves an unmarked stub alone and prevents a new login taking over an old page', () => {
    client.get(auth).subscribe();
    http.expectOne(auth).flush(true);
    client.post(url, {}).subscribe();
    const stub = http.expectOne(url);
    expect(stub.request.headers.has(header)).toBe(false);
    stub.flush({});
    const error = vi.fn();
    client.get('/api/user-state').subscribe({ error });
    http.expectOne('/api/user-state').flush({}, { headers: { [header]: crypto.randomUUID() } });
    TestBed.tick();
    expect(replace).toHaveBeenCalledWith('/');
    client.post(url, {}).subscribe({ error });
    http.expectNone(url);
    expect(error).toHaveBeenCalledTimes(2);
  });
  it('uses the existing error banner for an outage without logging or replay', () => {
    const store = TestBed.inject(GlobalStore);
    store.setAuthenticated(true);
    const error = vi.fn();
    client.post(url, {}).subscribe({ error });
    http
      .expectOne(url)
      .flush(
        { retriable: false },
        { status: 503, statusText: 'Unavailable', headers: { 'X-Opal-Session': 'unavailable' } },
      );
    expect(error.mock.calls[0][0]).toBeInstanceOf(HttpErrorResponse);
    expect(store.authenticated()).toBe(true);
    expect(store.bannerError().error).toBe(true);
    expect(report).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    http.expectNone(url);
  });
  it('cancels an opted-in read retry if another request requires sign-in during backoff', async () => {
    vi.useFakeTimers();
    try {
      const error = vi.fn();
      client.get(url, { context: withHttpRetry({ retryCount: 1, delayMs: 50, maxDelayMs: 50 }) }).subscribe({ error });
      client.get(auth).subscribe({ error });
      http.expectOne(url).flush(null, { status: 502, statusText: 'Bad gateway' });
      http
        .expectOne(auth)
        .flush(false, { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': 'sign-in' } });
      await vi.advanceTimersByTimeAsync(100);
      http.expectNone(url);
      expect(error).toHaveBeenCalledTimes(2);
      expect(sessionFailure(error.mock.calls[1][0])).toBe('sign-in');
      expect(report).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not retry a marked blob read', () => {
    const error = vi.fn();
    client
      .get(url, { responseType: 'blob', context: withHttpRetry({ retryCount: 2, delayMs: 0, maxDelayMs: 0 }) })
      .subscribe({ error });
    http
      .expectOne(url)
      .flush(new Blob(), { status: 503, statusText: 'Unavailable', headers: { 'X-Opal-Session': 'unavailable' } });
    http.expectNone(url);
    expect(TestBed.inject(GlobalStore).bannerError().error).toBe(true);
    expect(error).toHaveBeenCalledOnce();
  });
  it.each([auth, '/api/user-state'])('pins the first verified %s response during concurrent checks', (path) => {
    const second = path === auth ? '/api/user-state' : auth;
    const original = crypto.randomUUID();
    const error = vi.fn();
    const store = TestBed.inject(GlobalStore);
    store.setAuthenticated(true);
    client.get(path).subscribe();
    client.get(second).subscribe({ error });
    http.expectOne(path).flush(path === auth ? true : {}, { headers: { [header]: original } });
    http.expectOne(second).flush(second === auth ? true : {}, { headers: { [header]: crypto.randomUUID() } });
    TestBed.tick();
    expect(replace).toHaveBeenCalledWith('/');
    expect(store.authenticated()).toBe(false);
    expect(error).toHaveBeenCalledOnce();
    client.delete(url).subscribe({ error });
    http.expectNone(url);
  });

  it('never redirects or replays a manual retry that loses its response', () => {
    const error = vi.fn();
    client.post(url, {}).subscribe({ error });
    http
      .expectOne(url)
      .flush(false, { status: 503, statusText: 'Unavailable', headers: { 'X-Opal-Session': 'unavailable' } });
    expect(replace).not.toHaveBeenCalled();
    client.post(url, {}).subscribe({ error });
    http.expectOne(url).error(new ProgressEvent('error'));
    expect(replace).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(GlobalStore).bannerError().error).toBe(true);
  });

  it('does not trust a session marker in a response body or a non-OPAL header', () => {
    const error = vi.fn();
    client.get(url).subscribe({ error });
    http.expectOne(url).flush({ 'X-Opal-Session': 'sign-in' }, { status: 401, statusText: 'error' });
    const remote = 'https://other.invalid' + url;
    client.get(remote).subscribe({ error });
    http.expectOne(remote).flush(false, { status: 401, statusText: 'error', headers: { 'X-Opal-Session': 'changed' } });
    expect(replace).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledTimes(2);
  });

  it('does not accept login context from an arbitrary success or a false authentication response', () => {
    client.get(url).subscribe();
    http.expectOne(url).flush({}, { headers: { [header]: crypto.randomUUID() } });
    client.get(auth).subscribe();
    http.expectOne(auth).flush(false, { headers: { [header]: crypto.randomUUID() } });
    client.get(url).subscribe();
    const read = http.expectOne(url);
    expect(read.request.headers.has(header)).toBe(false);
    read.flush({});
  });

  it('redirects a boolean 401 and blocks further requests until navigation', () => {
    const error = vi.fn();
    client.get(auth).subscribe({ error });
    http.expectOne(auth).flush(false, { status: 401, statusText: 'error', headers: { 'X-Opal-Session': 'sign-in' } });
    TestBed.tick();
    expect(replace).toHaveBeenCalledWith('/sso/login');
    client.post(url, {}).subscribe({ error });
    http.expectNone(url);
    expect(error).toHaveBeenCalledTimes(2);
  });
});

it('requires one exact status and header pair from a protected endpoint', () => {
  for (const [status, marker] of [
    [401, 'unavailable'],
    [403, 'sign-in'],
    [503, 'changed'],
    [401, ['sign-in', 'changed']],
  ] as const) {
    const headers = new HttpHeaders({ 'X-Opal-Session': typeof marker === 'string' ? marker : [...marker] });
    expect(sessionFailure(new HttpErrorResponse({ status, headers }))).toBeNull();
  }
  const headers = new HttpHeaders({ 'X-Opal-Session': 'sign-in' });
  expect(sessionFailure(new HttpErrorResponse({ status: 401, headers, url: '/unrelated' }))).toBeNull();
  expect(sessionFailure({ status: 401, headers })).toBeNull();
});
