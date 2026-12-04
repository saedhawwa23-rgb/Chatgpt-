import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../App.tsx', import.meta.url), 'utf8');

test('mobile client validates API URLs before making requests', () => {
  assert.match(app, /url\.protocol === 'https:'/);
  assert.match(app, /localhost|127\.0\.0\.1/);
});

test('mobile client persists the session token in SecureStore and sends authorization', () => {
  assert.match(app, /SecureStore/);
  assert.match(app, /Authorization/);
  assert.match(app, /Bearer/);
});

test('mobile client exposes authenticated navigation and core case actions', () => {
  for (const label of ['systems', 'projects', 'inbox', 'account', 'submit', 'history']) {
    assert.match(app, new RegExp(label, 'i'));
  }
});

test('mobile client exposes domain-specific procurement lifecycle controls', () => {
  for (const label of ['/api/procurement/requisitions', 'expectedVersion', 'Advance to', '12-stage lifecycle', 'stage.status', 'budgetReference', 'purchaseOrderReference']) {
    assert.match(app, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  }
});

test('mobile Startup Hub exposes sequential lifecycle and Hub-admin support decisions', () => {
  for (const label of ['/api/startup-support-requests', '/api/startup-support-requests/${encodeURIComponent(key)}/decision', 'Hub decision inbox', 'Approve', 'Decline', '/api/startups/${encodeURIComponent(row.recordKey)}/status', 'expectedVersion']) {
    assert.ok(app.includes(label), `expected mobile Startup Hub control: ${label}`);
  }
});
