import { HttpErrorResponse } from '@angular/common/http';
import { SSO_ENDPOINTS } from '@hmcts/opal-frontend-common/services/auth-service/constants';

const marker = 'X-Opal-Session';
const proxy = /^\/opal-(?:fines|user|file-handling|maintenance)-service(?:\/|$)/;
type SessionFailure = 'sign-in' | 'unavailable';

/**
 * Match only the identity and proxy paths served by this application's Node server.
 */
function isSessionEndpoint(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw, document.baseURI);
  } catch {
    return false;
  }
  const { origin, pathname } = url;
  return (
    origin === document.location?.origin &&
    (pathname === SSO_ENDPOINTS.authenticated || pathname === '/api/user-state' || proxy.test(pathname))
  );
}

/** Only the Node proxy can confirm that a request failed before dispatch. */
export function sessionFailure(error: unknown): SessionFailure | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const values = error.headers.getAll(marker);
  if (values?.length !== 1) return null;
  if (error.url && typeof document !== 'undefined' && !isSessionEndpoint(error.url)) return null;
  const [reason] = values;
  if (error.status === 503 && reason === 'unavailable') return reason;
  if (error.status === 401 && reason === 'sign-in') return reason;
  return null;
}
