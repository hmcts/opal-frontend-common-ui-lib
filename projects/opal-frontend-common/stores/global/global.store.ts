import { untracked } from '@angular/core';
import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { LDFlagSet } from 'launchdarkly-js-client-sdk';
import {
  ITransferStateLaunchDarklyConfig,
  ITransferStateAppInsightsConfig,
  ITransferStateFeatureFlagConfig,
} from '@hmcts/opal-frontend-common/services/transfer-state-service/interfaces';
import { ISessionTokenExpiry } from '@hmcts/opal-frontend-common/services/session-service/interfaces';
import { IGlobalErrorState } from '@hmcts/opal-frontend-common/stores/global/interfaces';
import { IOpalUserState } from '@hmcts/opal-frontend-common/services/opal-user-service/interfaces';
import { GLOBAL_BACK_LINK_STATE, GLOBAL_ERROR_STATE } from '@hmcts/opal-frontend-common/stores/global/constants';
import type { PageBackLink, PageBackLinkRegistration } from './types/page-back-link.type';

export const GlobalStore = signalStore(
  { providedIn: 'root' },
  withState(() => ({
    authenticated: false,
    bannerError: { ...GLOBAL_ERROR_STATE },
    featureFlags: {},
    userState: {} as IOpalUserState,
    ssoEnabled: false,
    launchDarklyConfig: {} as ITransferStateLaunchDarklyConfig,
    appInsightsConfig: {} as ITransferStateAppInsightsConfig,
    tokenExpiry: {} as ISessionTokenExpiry,
    userStateCacheExpirationMilliseconds: 1800000,
    userStateDomain: undefined as string | undefined,
    featureFlagConfig: {} as ITransferStateFeatureFlagConfig,
    pageBackLink: { ...GLOBAL_BACK_LINK_STATE } as PageBackLink,
  })),
  withMethods((store) => ({
    registerPageBackLink: (backLink: PageBackLinkRegistration) => {
      const registration: PageBackLink = {
        path: backLink.path ?? null,
        onClick: backLink.onClick ?? null,
        id: backLink.id ?? null,
        hidden: backLink.hidden ?? null,
      };
      patchState(store, { pageBackLink: registration });
      return () => {
        if (untracked(store.pageBackLink) === registration) {
          patchState(store, { pageBackLink: { ...GLOBAL_BACK_LINK_STATE } });
        }
      };
    },
    setAuthenticated: (authenticated: boolean) => {
      patchState(store, { authenticated });
    },
    setBannerError: (error: IGlobalErrorState) => {
      patchState(store, { bannerError: error });
    },
    resetBannerError: () => {
      patchState(store, { bannerError: { ...GLOBAL_ERROR_STATE } });
    },
    setFeatureFlags: (featureFlags: LDFlagSet) => {
      patchState(store, { featureFlags });
    },
    setUserState: (userState: IOpalUserState) => {
      patchState(store, { userState });
    },
    setSsoEnabled: (ssoEnabled: boolean) => {
      patchState(store, { ssoEnabled });
    },
    setLaunchDarklyConfig: (config: ITransferStateLaunchDarklyConfig) => {
      patchState(store, { launchDarklyConfig: config });
    },
    setAppInsightsConfig: (config: ITransferStateAppInsightsConfig) => {
      patchState(store, { appInsightsConfig: config });
    },
    setTokenExpiry: (tokenExpiry: ISessionTokenExpiry) => {
      patchState(store, { tokenExpiry });
    },
    setUserStateCacheExpirationMilliseconds: (milliseconds: number) => {
      patchState(store, { userStateCacheExpirationMilliseconds: milliseconds });
    },
    setUserStateDomain: (domain: string) => {
      patchState(store, { userStateDomain: domain });
    },
    setFeatureFlagConfig: (config: ITransferStateFeatureFlagConfig) => {
      patchState(store, { featureFlagConfig: config });
    },
  })),
);
