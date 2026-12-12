import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../src/main.tsx', import.meta.url), 'utf8');

test('Web mentorship exposes student request statuses and teacher decision controls', () => {
  for (const endpoint of ['/mentorship/teachers', '/mentorship/requests', '/mentorship/assignments', '/mentorship/requests/${encodeURIComponent(key)}/decision']) {
    assert.ok(app.includes(endpoint), `expected mentorship endpoint: ${endpoint}`);
  }
  assert.ok(app.includes('Your mentorship requests'), 'students need a request status list');
  assert.ok(app.includes('Status: {statusLabel(row.payload.status)}'), 'students and teachers need normalized status labels');
  assert.ok(app.includes("row.payload.status === 'pending'"), 'decision actions must be limited to pending requests');
  assert.ok(app.includes('Reject'), 'teacher inbox must expose rejection');
});
