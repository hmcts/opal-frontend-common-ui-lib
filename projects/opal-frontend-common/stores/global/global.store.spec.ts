import { effect, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GlobalStoreType } from './types/global-store.type';
import { GlobalStore } from './global.store';
import { ISessionTokenExpiry } from '@hmcts/opal-frontend-common/services/session-service/interfaces';
import {
  ITransferStateFeatureFlagConfig,
  ITransferStateLaunchDarklyConfig,
} from '@hmcts/opal-frontend-common/services/transfer-state-service/interfaces';
import { SESSION_TOKEN_EXPIRY_MOCK } from '@hmcts/opal-frontend-common/services/session-service/mocks';
import {
  TRANSFER_STATE_APP_INSIGHTS_CONFIG_MOCK,
  TRANSFER_STATE_LAUNCH_DARKLY_CONFIG_MOCK,
} from '@hmcts/opal-frontend-common/services/transfer-state-service/mocks';
import { LAUNCH_DARKLY_CHANGE_FLAGS_MOCK } from '@hmcts/opal-frontend-common/services/launch-darkly-service/mocks';
import { IOpalUserState } from '@hmcts/opal-frontend-common/services/opal-user-service/interfaces';
import { OPAL_USER_STATE_MOCK } from '@hmcts/opal-frontend-common/services/opal-user-service/mocks';
import { GLOBAL_BACK_LINK_STATE, GLOBAL_ERROR_STATE } from '@hmcts/opal-frontend-common/stores/global/constants';
import { describe, beforeEach, it, expect } from 'vitest';

describe('GlobalStore', () => {
  let store: GlobalStoreType;

  beforeEach(() => {
    store = TestBed.inject(GlobalStore);
  });

  it('should initialise with the default state', () => {
    expect(store.authenticated()).toBe(false);
    expect(store.bannerError()).toEqual({ ...GLOBAL_ERROR_STATE });
    expect(store.featureFlags()).toEqual({});
    expect(store.userState()).toEqual({} as IOpalUserState);
    expect(store.ssoEnabled()).toBe(false);
    expect(store.launchDarklyConfig()).toEqual({} as ITransferStateLaunchDarklyConfig);
    expect(store.tokenExpiry()).toEqual({} as ISessionTokenExpiry);
    expect(store.userStateCacheExpirationMilliseconds()).toBe(1800000);
    expect(store.userStateDomain()).toBeUndefined();
    expect(store.featureFlagConfig()).toEqual({} as ITransferStateFeatureFlagConfig);
    expect(store.pageBackLink()).toEqual({ path: null, onClick: null, id: null, hidden: null });
  });

  it('should clear only the active Back link registration', () => {
    const backLink = { path: '/previous' };
    const clearFirst = store.registerPageBackLink(backLink);
    expect(store.pageBackLink()).toEqual({ ...GLOBAL_BACK_LINK_STATE, ...backLink });

    const clearSecond = store.registerPageBackLink(backLink);
    const secondRegistration = store.pageBackLink();
    clearFirst();
    expect(store.pageBackLink()).toBe(secondRegistration);

    clearSecond();
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
  });

  it('stores Back actions with a null path and preserves their ID and visibility signal', () => {
    const onClick = () => undefined;
    const hidden = signal(false);
    const releaseAction = store.registerPageBackLink({ onClick, id: 'back-action', hidden });

    expect(store.pageBackLink()).toEqual({ path: null, onClick, id: 'back-action', hidden });
    releaseAction();
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
  });

  it('keeps the child’s Back link when the parent releases its previous link in an effect', () => {
    const parentPath = signal('/one');
    let parentEffectRuns = 0;
    let releaseParentLink: (() => void) | undefined;
    TestBed.runInInjectionContext(() =>
      effect(() => {
        parentEffectRuns++;
        const releasePreviousLink = releaseParentLink;
        releaseParentLink = store.registerPageBackLink({ path: parentPath() });
        releasePreviousLink?.();
      }),
    );

    TestBed.tick();
    expect(store.pageBackLink().path).toBe('/one');

    parentPath.set('/two');
    TestBed.tick();
    expect(store.pageBackLink().path).toBe('/two');

    const releaseChildLink = store.registerPageBackLink({ path: '/child' });
    const childRegistration = store.pageBackLink();
    expect(childRegistration.path).toBe('/child');
    TestBed.tick();

    expect(store.pageBackLink()).toBe(childRegistration);
    expect(parentEffectRuns).toBe(2);
    releaseChildLink();
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
  });

  it('should update authenticated state', () => {
    store.setAuthenticated(true);
    expect(store.authenticated()).toBe(true);
  });

  it('should update banner error state', () => {
    const errorState = {
      ...GLOBAL_ERROR_STATE,
      error: true,
      message: 'Test Error',
      title: 'Test Title',
      operationId: '12345',
    };
    store.setBannerError(errorState);
    expect(store.bannerError()).toEqual(errorState);
  });

  it('should update feature flags', () => {
    const featureFlags = LAUNCH_DARKLY_CHANGE_FLAGS_MOCK;
    store.setFeatureFlags(featureFlags);
    expect(store.featureFlags()).toEqual(featureFlags);
  });

  it('should update user state', () => {
    const userState = OPAL_USER_STATE_MOCK;
    store.setUserState(userState);
    expect(store.userState()).toEqual(userState);
  });

  it('should update SSO enabled state', () => {
    store.setSsoEnabled(true);
    expect(store.ssoEnabled()).toBe(true);
  });

  it('should update LaunchDarkly config', () => {
    const config = TRANSFER_STATE_LAUNCH_DARKLY_CONFIG_MOCK;
    store.setLaunchDarklyConfig(config);
    expect(store.launchDarklyConfig()).toEqual(config);
  });

  it('should update App Insights config', () => {
    const config = TRANSFER_STATE_APP_INSIGHTS_CONFIG_MOCK;
    store.setAppInsightsConfig(config);
    expect(store.appInsightsConfig()).toEqual(config);
  });

  it('should update token expiry', () => {
    const tokenExpiry = SESSION_TOKEN_EXPIRY_MOCK;
    store.setTokenExpiry(tokenExpiry);
    expect(store.tokenExpiry()).toEqual(tokenExpiry);
  });
  it('should reset banner error state', () => {
    store.setBannerError({ ...GLOBAL_ERROR_STATE, error: true, message: 'banner' });
    store.resetBannerError();
    expect(store.bannerError()).toEqual(GLOBAL_ERROR_STATE);
  });

  it('should update user state cache expiration milliseconds', () => {
    const expirationMilliseconds = 45 * 60 * 1000; // Convert minutes to milliseconds
    store.setUserStateCacheExpirationMilliseconds(expirationMilliseconds);
    expect(store.userStateCacheExpirationMilliseconds()).toBe(expirationMilliseconds);
  });

  it('should update user state domain', () => {
    store.setUserStateDomain('confiscation');
    expect(store.userStateDomain()).toBe('confiscation');
  });

  it('should update feature flag config', () => {
    const config: ITransferStateFeatureFlagConfig = {
      override: true,
      releases: {
        'release-1a': true,
      },
    };

    store.setFeatureFlagConfig(config);

    expect(store.featureFlagConfig()).toEqual(config);
  });
});
