# Account guard

Use `accountGuard` after `authGuard` in the browser. The parent guard checks the session before Angular
activates its children. Guards in the same array can start concurrently.

## Protected browser routes

The shared `/access-denied` route uses this pattern. Keep permission checks and protected resolvers below
the account check. Avoid repeating either guard on descendants.

```ts
import type { Routes } from '@angular/router';
import { accountGuard } from '@hmcts/opal-frontend-common/guards/account';
import { authGuard } from '@hmcts/opal-frontend-common/guards/auth';

export const routes: Routes = [
  {
    path: 'fines',
    canActivate: [authGuard],
    runGuardsAndResolvers: 'always',
    children: [
      {
        path: '',
        canActivate: [accountGuard],
        runGuardsAndResolvers: 'always',
        children: [
          {
            path: 'accounts/:accountId',
            loadComponent: () => import('./account.component').then((component) => component.AccountComponent),
          },
        ],
      },
    ],
  },
];
```

Setting `runGuardsAndResolvers` to `'always'` on both levels covers sibling and query changes that reuse the
parent routes. Each activation that reaches the outer guard makes one `/sso/authenticated` request.
A redirect to another protected route starts a new check. The account guard can reuse unexpired account
state after authentication succeeds.

## Session renewal

Register `sessionContextInterceptor` from `@hmcts/opal-frontend-common/services/session-service`
after `httpErrorInterceptor` and before the digest and retry interceptors. Register it on any separate
protected upload client too. The first successful authentication or account lookup pins the login for
this page. The interceptor sends `X-Opal-Login` only to same-origin protected endpoints. Node handles
silent renewal before dispatch. Angular never retries a session failure or stores credentials.

Only an exact HTTP status and `X-Opal-Session` pair from a protected endpoint selects these outcomes.

| Marked response | Browser behaviour |
| --- | --- |
| 401 `sign-in` | Clear stale state. With SSO enabled, stop protected requests and redirect once to `/sso/login`. A local login uses the existing `/sign-in` route. |
| 401 `changed` | Clear the stale page and return home. Leave the replacement login intact. |
| 503 `unavailable` | On initial navigation, open the service error page. During editing, cancel navigation and show the existing banner. A blocked account lookup expires the permissions cache. The editor keeps its displayed data until a new check succeeds. |

Use `injectSessionRedirect()` in the application shell to remove the editor before the browser leaves.
A full sign-in may lose unsaved changes. A successful silent renewal leaves the editor in place.

## Ordinary outcomes

| Result | Browser behaviour |
| --- | --- |
| Authentication returns `false` or HTTP 401 | Clear cached state, skip the account lookup and go to SSO login or `/sign-in`. |
| Authentication fails for another reason | Show `/error/internal-server` and skip the account lookup. |
| The account is active | Continue to the protected page. |
| The account has any other status | Go to `/account-created`, which checks authentication only. |
| The account lookup returns a non-retriable HTTP 403 or 409 | Clear stale account state. The interceptor sends a 403 to `/error/permission-denied` and a 409 to `/error/concurrency-failure`. |
| The account lookup reports another error, including HTTP 401 after successful authentication | Clear stale account state and show `/error/internal-server`. Leave the session intact so the user can retry. |

The guard requests `getLoggedInUserState({ clearOnError: true })`. The service clears stale permissions even
when the HTTP interceptor redirects before the guard receives the error. Clearing the cache or starting a refresh
cancels the superseded HTTP lookup before it can redirect a newer login. Guards waiting on that lookup
return `false` to cancel navigation without a permission denial. A refresh that runs independently of the guard keeps the last known state on failure.
The interceptor still handles retriable HTTP 409 responses with a banner and completes the request without
forwarding an error. The business-unit permission guard requests `requireResponse: true` so that an
empty response from a current lookup follows the configured denial route. A superseded request still
cancels navigation quietly. Other subscribers to the same lookup keep their usual behaviour.

For failures sent to `/error/internal-server`, the guard or interceptor passes the operation ID in navigation
state. The service error page displays that code once, or `Unavailable` when no valid code is supplied.
The code stays out of the URL.

The local redirect to `/sign-in` carries transient router information so `signedInGuard` skips the duplicate
check. A fresh visit checks authentication and sends an authenticated visitor to `/`.

## Server rendering and migration

Register only the three public error routes (`/error/concurrency-failure`, `/error/permission-denied` and
`/error/internal-server`) followed by `{ path: '**', children: [] }` in the server router. Render the application
shell for all other pages. Keep account data and permissions out of the HTML and transfer state. Node continues
to authenticate and authorise API requests.

- Replace `authenticatedAccountGuard` with the parent and child guards shown above.
- Remove `SERVER_SSO_REDIRECT` and `ServerSsoRedirectTarget` from server providers and response handling.
  The default `REDIRECT_TO_SSO` login helper changes location only in a browser.
- Remove uses of `REDIRECT_TO_SSO_LOGOUT` and `AuthService.logout()`. Keep explicit sign-out in the application header.

## Integration checks

Test a deep link, a sibling navigation and a query change with warm account state. Verify that a failed
session check prevents account and permission lookups. Cancel a navigation during each lookup and confirm
that late responses cannot activate a protected page or restore invalidated state. Test overlapping server
renders and verify that neither requests session or account data.
