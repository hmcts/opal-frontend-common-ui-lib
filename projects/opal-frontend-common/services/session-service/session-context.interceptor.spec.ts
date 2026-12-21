import { HttpClient, HttpErrorResponse, HttpHeaders, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DOCUMENT, EnvironmentInjector, PLATFORM_ID, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpErrorInterceptor } from '@hmcts/opal-frontend-common/interceptors/http-error';
import { httpRetryInterceptor, withHttpRetry } from '@hmcts/opal-frontend-common/interceptors/http-retry';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import { AppInsightsService } from '@hmcts/opal-frontend-common/services/app-insights-service';
import { sessionFailure } from '@hmcts/opal-frontend-common/interceptors/helpers';
import { injectSessionRedirect, sessionContextInterceptor } from './session-context.interceptor';

const challenge = { status: 401, statusText: 'Unauthorized', headers: { 'X-Opal-Session': 'sign-in' } };

it('leaves sign-in to the browser during server rendering', () => {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withInterceptors([sessionContextInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  TestBed.inject(GlobalStore).setSsoEnabled(true);
  const error = vi.fn();
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(HttpClient).get('/sso/authenticated').subscribe({ error });
  http.expectOne('/sso/authenticated').flush(false, challenge);
  expect(error).toHaveBeenCalledOnce();
  expect(TestBed.runInInjectionContext(injectSessionRedirect)()).toBe(false);
  http.verify();
});

describe('OPAL session failures', () => {
  let client: HttpClient, http: HttpTestingController;
  const url = '/opal-fines-service/save';
  const auth = '/sso/authenticated';
  const report = vi.fn();
  const replace = vi.fn();
  beforeEach(() => {
    report.mockClear();
    replace.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([httpErrorInterceptor, sessionContextInterceptor, httpRetryInterceptor])),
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
        { provide: AppInsightsService, useValue: { logException: report } },
      ],
    });
    TestBed.inject(GlobalStore).setSsoEnabled(true);
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('redirects once for concurrent sign-in challenges without cancelling or replaying either request', () => {
    const error = vi.fn();
    client.post(url, {}).subscribe({ error });
    client.get(auth).subscribe({ error });
    const save = http.expectOne(url);
    const check = http.expectOne(auth);

    save.flush(null, challenge);
    expect(check.cancelled).toBe(false);
    check.flush(false, challenge);
    expect(error).toHaveBeenCalledTimes(2);
    TestBed.tick();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/sso/login');
    expect(report).not.toHaveBeenCalled();
  });

  it('redirects for a failed upload even after its local client has been destroyed', () => {
    const child = createEnvironmentInjector(
      [provideHttpClient(withInterceptors([sessionContextInterceptor])), provideHttpClientTesting()],
      TestBed.inject(EnvironmentInjector),
    );
    const upload = '/opal-file-handling-service/upload';
    child.get(HttpClient).post(upload, new FormData()).subscribe({ error: vi.fn() });
    const backend = child.get(HttpTestingController);
    backend.expectOne(upload).flush(null, challenge);
    backend.verify();
    child.destroy();

    TestBed.tick();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/sso/login');
  });

  it('leaves stub sign-in in the application', () => {
    TestBed.inject(GlobalStore).setSsoEnabled(false);
    client.get(auth).subscribe({ error: vi.fn() });
    http.expectOne(auth).flush(false, challenge);
    TestBed.tick();
    expect(replace).not.toHaveBeenCalled();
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

  it('does not trust a session marker in a response body or a third-party response', () => {
    const error = vi.fn();
    client.get(url).subscribe({ error });
    http.expectOne(url).flush({ 'X-Opal-Session': 'sign-in' }, { status: 401, statusText: 'error' });
    const remote = 'https://other.invalid' + url;
    client.get(remote).subscribe({ error });
    http.expectOne(remote).flush(false, challenge);
    TestBed.tick();
    expect(replace).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledTimes(2);
  });
});

it('requires one exact status and header pair from a protected endpoint', () => {
  for (const [status, marker] of [
    [401, 'unavailable'],
    [403, 'sign-in'],
    [401, 'changed'],
    [401, ['sign-in', 'sign-in']],
  ] as const) {
    const headers = new HttpHeaders({ 'X-Opal-Session': typeof marker === 'string' ? marker : [...marker] });
    expect(sessionFailure(new HttpErrorResponse({ status, headers }))).toBeNull();
  }
  const headers = new HttpHeaders({ 'X-Opal-Session': 'sign-in' });
  for (const url of ['/unrelated', 'https://']) {
    expect(sessionFailure(new HttpErrorResponse({ status: 401, headers, url }))).toBeNull();
  }
  expect(sessionFailure({ status: 401, headers })).toBeNull();
});
