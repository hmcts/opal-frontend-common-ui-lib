import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ActivatedRouteSnapshot,
  RedirectCommand,
  Router,
  RouterStateSnapshot,
  UrlSegment,
  UrlTree,
} from '@angular/router';
import { accountGuard } from './account.guard';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import { OpalUserService } from '@hmcts/opal-frontend-common/services/opal-user-service';
import { of, throwError, Observable } from 'rxjs';
import { handleObservableResult } from '../helpers/handle-observable-result';
import { OPAL_USER_STATE_MOCK } from '@hmcts/opal-frontend-common/services/opal-user-service/mocks';
import { HttpErrorResponse, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

async function runAccountGuard(guard: typeof accountGuard, urlPath: string) {
  const dummyRoute = new ActivatedRouteSnapshot();
  dummyRoute.url = [new UrlSegment(urlPath, {})];

  const dummyState: RouterStateSnapshot = {
    url: urlPath,
    root: new ActivatedRouteSnapshot(),
  };
  const result = TestBed.runInInjectionContext(() => guard(dummyRoute, dummyState));
  const authenticated = result instanceof Observable ? await handleObservableResult(result) : result;
  return authenticated;
}

describe('accountGuard', () => {
  let clearUserStateCache: ReturnType<typeof vi.fn>;
  let getLoggedInUserStateMock: ReturnType<typeof vi.fn>;
  let createUrlTreeMock: ReturnType<typeof vi.fn>;
  let redirect: UrlTree;

  const urlPath = '/manual-account-creation';

  beforeEach(() => {
    getLoggedInUserStateMock = vi.fn();
    clearUserStateCache = vi.fn();
    redirect = new UrlTree();
    createUrlTreeMock = vi.fn().mockReturnValue(redirect);

    TestBed.configureTestingModule({
      providers: [
        {
          provide: OpalUserService,
          useValue: { getLoggedInUserState: getLoggedInUserStateMock, clearUserStateCache },
        },
        {
          provide: Router,
          useValue: { createUrlTree: createUrlTreeMock },
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
  });

  it('should allow access when the user status is active', async () => {
    getLoggedInUserStateMock.mockReturnValue(of(OPAL_USER_STATE_MOCK));

    const result = await runAccountGuard(accountGuard, urlPath);

    expect(result).toBe(true);
    expect(createUrlTreeMock).not.toHaveBeenCalled();
    expect(clearUserStateCache).not.toHaveBeenCalled();
  });

  it.each(['created', 'suspended', 'deactivated', null])(
    'redirects to account created when the user status is %s without clearing user state',
    async (status) => {
      getLoggedInUserStateMock.mockReturnValue(of({ ...OPAL_USER_STATE_MOCK, status }));

      const result = await runAccountGuard(accountGuard, urlPath);

      expect(result).toBe(redirect);
      expect(createUrlTreeMock).toHaveBeenCalledExactlyOnceWith(['/account-created']);
      expect(clearUserStateCache).not.toHaveBeenCalled();
    },
  );

  it('passes only the trimmed operation ID to the error page in navigation state', async () => {
    const error = new HttpErrorResponse({ status: 503, error: { operation_id: ' TEST-123 ', detail: 'Retry' } });
    getLoggedInUserStateMock.mockReturnValue(throwError(() => error));

    const result = await runAccountGuard(accountGuard, urlPath);

    expect(result).toEqual(new RedirectCommand(redirect, { state: { operationId: 'TEST-123' } }));
    expect(createUrlTreeMock).toHaveBeenCalledExactlyOnceWith(['/error/internal-server']);
    expect(getLoggedInUserStateMock).toHaveBeenCalledExactlyOnceWith({ clearOnError: true });
    expect(clearUserStateCache).not.toHaveBeenCalled();
  });

  it.each([
    { operationId: 'TEST-123', clears: true },
    { operationId: 'OTHER-456', clears: false },
  ])('clears a new banner only for the failed lookup (banner ID $operationId)', async ({ operationId, clears }) => {
    const store = TestBed.inject(GlobalStore);
    const initialBanner = store.bannerError();
    const banner = { error: true, title: 'Service error', message: 'Try again', operationId };
    getLoggedInUserStateMock.mockReturnValue(
      throwError(() => {
        store.setBannerError(banner);
        return new HttpErrorResponse({ status: 503, error: { operation_id: 'TEST-123' } });
      }),
    );

    await runAccountGuard(accountGuard, urlPath);

    expect(store.bannerError()).toEqual(clears ? initialBanner : banner);
  });

  it.each([
    ['HTTP 401', new HttpErrorResponse({ status: 401 })],
    ['HTTP 503', new HttpErrorResponse({ status: 503 })],
    ['a missing domain', new Error("User state response does not include required domain 'configured-domain'.")],
  ])('requests stale permission cleanup and returns the service error page on %s', async (_reason, error) => {
    const store = TestBed.inject(GlobalStore);
    const unrelatedBanner = { error: true, title: 'Other error', message: 'Try again', operationId: null };
    store.setBannerError(unrelatedBanner);
    getLoggedInUserStateMock.mockReturnValue(throwError(() => error));

    const result = await runAccountGuard(accountGuard, urlPath);

    expect(store.bannerError()).toEqual(unrelatedBanner);
    expect(result).toBe(redirect);
    expect(createUrlTreeMock).toHaveBeenCalledExactlyOnceWith(['/error/internal-server']);
    expect(getLoggedInUserStateMock).toHaveBeenCalledExactlyOnceWith({ clearOnError: true });
    expect(clearUserStateCache).not.toHaveBeenCalled();
  });
});
