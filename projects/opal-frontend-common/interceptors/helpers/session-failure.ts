import { HttpErrorResponse } from '@angular/common/http';
import { SSO_ENDPOINTS } from '@hmcts/opal-frontend-common/services/auth-service/constants';

const marker = 'X-Opal-Session';
const proxy = /^\/opal-(?:fines|user|file-handling|maintenance)-service(?:\/|$)/;
type SessionFailure = 'sign-in' | 'changed' | 'unavailable';

/**
 * Match only the identity and proxy paths served by this application's Node server.
 */
export function sessionEndpoint(raw: string, document: Document): 'authentication' | 'account' | 'proxy' | null {
  let url: URL;
  try {
    url = new URL(raw, document.baseURI);
  } catch {
    return null;
  }
  if (url.origin !== document.location?.origin) return null;
  const { pathname } = url;
  if (pathname === SSO_ENDPOINTS.authenticated) return 'authentication';
  if (pathname === '/api/user-state') return 'account';
  return proxy.test(pathname) ? 'proxy' : null;
}

/** Only the Node proxy can confirm that a request failed before dispatch. */
export function sessionFailure(error: unknown): SessionFailure | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const values = error.headers.getAll(marker);
  if (values?.length !== 1) return null;
  if (error.url && typeof document !== 'undefined' && !sessionEndpoint(error.url, document)) return null;
  const [reason] = values;
  if (error.status === 503 && reason === 'unavailable') return reason;
  if (error.status === 401 && (reason === 'sign-in' || reason === 'changed')) return reason;
  return null;
}
