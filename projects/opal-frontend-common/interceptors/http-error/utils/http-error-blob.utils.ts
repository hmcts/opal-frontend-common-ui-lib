import { HttpErrorResponse } from '@angular/common/http';
import { catchError, defer, map, Observable, of } from 'rxjs';

/**
 * Decodes JSON Blob problem bodies before shared HTTP error classification.
 * The response Content-Type takes precedence over the Blob MIME type.
 * Reading starts on subscription; unsupported, invalid or unreadable bodies preserve the original error.
 */
export function decodeBlobHttpError<T>(error: T): Observable<T | HttpErrorResponse> {
  if (!(error instanceof HttpErrorResponse)) {
    return of(error);
  }

  const body: unknown = error.error;
  if (!(body instanceof Blob)) {
    return of(error);
  }

  const contentType = (error.headers.get('Content-Type') || body.type).split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json' && !contentType.endsWith('+json')) {
    return of(error);
  }

  return defer(() => body.text()).pipe(
    map((text) => {
      const problem: unknown = JSON.parse(text);
      if (!problem || typeof problem !== 'object' || Array.isArray(problem)) {
        return error;
      }

      return new HttpErrorResponse({
        error: problem,
        headers: error.headers,
        status: error.status,
        statusText: error.statusText,
        url: error.url ?? undefined,
        redirected: error.redirected,
        responseType: error.responseType,
      });
    }),
    catchError(() => of(error)),
  );
}
