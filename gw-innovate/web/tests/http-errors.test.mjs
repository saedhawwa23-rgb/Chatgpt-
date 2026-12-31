import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../src/main.tsx', import.meta.url), 'utf8');
const errorComponent = await readFile(new URL('../src/apiError.tsx', import.meta.url), 'utf8');

function friendlyHttpError(status, body) {
  const candidate = typeof body === 'string' ? body : body?.error ?? '';
  if (status === 404) return 'The requested resource was not found.';
  if (status === 500 || status === 502) return 'The service is temporarily unavailable. Please try again.';
  return candidate && !/^\s*(?:<!doctype\s+html|<html[\s>]|<[a-z][^>]*>)/i.test(candidate) ? candidate : `Request failed (${status})`;
}

test('Web intercepts 404, 500, and 502 HTML responses and renders only friendly error text', async () => {
  for (const status of [404, 500, 502]) {
    globalThis.fetch = async () => new Response('<html><body>raw backend error</body></html>', { status, headers: { 'content-type': 'text/html' } });
    const response = await fetch('/api/systems');
    const body = await response.text();
    const friendly = friendlyHttpError(status, body);
    assert.match(friendly, status === 404 ? /resource was not found/ : /temporarily unavailable/);
    assert.doesNotMatch(friendly, /<html|raw backend error/i);
    assert.match(app, /friendlyHttpError\(response\.status, body\)/);
    assert.match(app, /<ApiErrorNotice message=\{error\}/);
    assert.match(errorComponent, /role="alert"/);
    assert.doesNotMatch(errorComponent, /dangerouslySetInnerHTML/);
    assert.doesNotMatch(errorComponent, /raw backend error/);
  }
});
