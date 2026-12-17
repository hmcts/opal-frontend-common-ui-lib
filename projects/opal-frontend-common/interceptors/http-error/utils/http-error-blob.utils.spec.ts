import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeBlobHttpError } from './http-error-blob.utils';

describe('decodeBlobHttpError', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(['application/json', 'application/problem+json'])(
    'should decode %s while preserving HTTP metadata and backend problem fields',
    async (contentType) => {
      const problem = {
        title: 'Permission denied',
        detail: 'The report cannot be downloaded.',
        status: 403,
        retriable: false,
        operation_id: 'test-download-operation',
      };
      const headers = new HttpHeaders({ 'Content-Type': contentType, 'X-Test-Request': 'download-1' });
      const error = new HttpErrorResponse({
        error: new Blob([JSON.stringify(problem)], { type: contentType }),
        headers,
        status: 403,
        statusText: 'Forbidden',
        url: '/downloads/1?format=pdf',
        redirected: true,
        responseType: 'basic',
      });

      const decoded = await firstValueFrom(decodeBlobHttpError(error));

      expect(decoded).toBeInstanceOf(HttpErrorResponse);
      expect(decoded).not.toBe(error);
      expect(decoded.error).toEqual(problem);
      expect(decoded.headers).toBe(headers);
      expect(decoded.status).toBe(error.status);
      expect(decoded.message).toBe(error.message);
      expect(decoded.url).toBe(error.url);
      expect(decoded.redirected).toBe(error.redirected);
      expect(decoded.responseType).toBe(error.responseType);
    },
  );

  it('should use a JSON Content-Type header before the Blob MIME type and accept case and charset parameters', async () => {
    const problem = { title: 'Unavailable', retriable: true };
    const error = new HttpErrorResponse({
      error: new Blob([JSON.stringify(problem)], { type: 'application/octet-stream' }),
      headers: new HttpHeaders({ 'Content-Type': ' Application/Problem+JSON ; charset=UTF-8' }),
      status: 503,
    });

    const decoded = await firstValueFrom(decodeBlobHttpError(error));

    expect(decoded.error).toEqual(problem);
  });

  it('should preserve the original error without reading when a non-JSON header overrides a JSON Blob MIME type', async () => {
    const body = new Blob(['{"retriable":false}'], { type: 'application/problem+json' });
    const read = vi.spyOn(body, 'text');
    const error = new HttpErrorResponse({
      error: body,
      headers: new HttpHeaders({ 'Content-Type': 'text/plain' }),
      status: 403,
    });

    await expect(firstValueFrom(decodeBlobHttpError(error))).resolves.toBe(error);
    expect(read).not.toHaveBeenCalled();
  });

  it('should fall back to the Blob MIME type and preserve absent optional HTTP metadata', async () => {
    const problem = { title: 'Unavailable', detail: 'Try again.' };
    const body = new Blob([JSON.stringify(problem)], { type: 'application/problem+json' });
    const error = new HttpErrorResponse({
      error: body,
      status: 503,
    });

    const decoded = await firstValueFrom(decodeBlobHttpError(error));

    expect(decoded.error).toEqual(problem);
    expect(error.error).toBe(body);
    expect(decoded.headers).toBe(error.headers);
    expect(decoded.status).toBe(error.status);
    expect(decoded.message).toBe(error.message);
    expect(decoded.url).toBe(error.url);
    expect(decoded.redirected).toBe(error.redirected);
    expect(decoded.responseType).toBe(error.responseType);
  });

  it('should preserve an unlabelled Blob without attempting to infer JSON from its contents', async () => {
    const body = new Blob(['{"retriable":false}']);
    const read = vi.spyOn(body, 'text');
    const error = new HttpErrorResponse({ error: body, status: 403 });

    await expect(firstValueFrom(decodeBlobHttpError(error))).resolves.toBe(error);
    expect(read).not.toHaveBeenCalled();
  });

  it('should read the JSON Blob only after subscription', async () => {
    const problem = { title: 'Unavailable' };
    const body = new Blob([JSON.stringify(problem)], { type: 'application/json' });
    const read = vi.spyOn(body, 'text');
    const error = new HttpErrorResponse({ error: body, status: 503 });

    const decoded = decodeBlobHttpError(error);

    expect(read).not.toHaveBeenCalled();
    const result = await firstValueFrom(decoded);
    expect(read).toHaveBeenCalledOnce();
    expect(result.error).toEqual(problem);

    const secondResult = await firstValueFrom(decoded);
    expect(read).toHaveBeenCalledTimes(2);
    expect(secondResult.error).toEqual(problem);
  });

  it.each([new Error('Request failed'), 'Request failed', null, undefined, 503, { status: 503 }])(
    'should preserve a non-HTTP thrown value unchanged (%#)',
    async (error) => {
      await expect(firstValueFrom(decodeBlobHttpError(error))).resolves.toBe(error);
    },
  );

  it.each([{ title: 'Already decoded' }, new ProgressEvent('error'), 'Error body', null])(
    'should preserve an HTTP error with a non-Blob body unchanged (%#)',
    async (body) => {
      const error = new HttpErrorResponse({ error: body, status: 503 });

      await expect(firstValueFrom(decodeBlobHttpError(error))).resolves.toBe(error);
    },
  );

  it.each(['{', 'null', '[]', '"Unavailable"', 'false', '503'])(
    'should preserve the original error for malformed or non-object JSON: %s',
    async (content) => {
      const error = new HttpErrorResponse({
        error: new Blob([content], { type: 'application/json' }),
        status: 503,
      });

      await expect(firstValueFrom(decodeBlobHttpError(error))).resolves.toBe(error);
    },
  );

  it('should preserve the original error when reading the Blob rejects', async () => {
    const body = new Blob(['{"title":"Unavailable"}'], { type: 'application/json' });
    const read = vi.spyOn(body, 'text').mockRejectedValue(new Error('The Blob could not be read'));
    const error = new HttpErrorResponse({ error: body, status: 503 });

    await expect(firstValueFrom(decodeBlobHttpError(error))).resolves.toBe(error);
    expect(read).toHaveBeenCalledOnce();
  });

  it('should preserve the original error when reading the Blob throws synchronously', async () => {
    const body = new Blob(['{"title":"Unavailable"}'], { type: 'application/json' });
    const read = vi.spyOn(body, 'text').mockImplementation(() => {
      throw new Error('The Blob could not be read');
    });
    const error = new HttpErrorResponse({ error: body, status: 503 });

    await expect(firstValueFrom(decodeBlobHttpError(error))).resolves.toBe(error);
    expect(read).toHaveBeenCalledOnce();
  });
});
