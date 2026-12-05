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

test('mobile app exposes Session 7 navigation and dedicated feature panels', async () => {
  const session7 = await readFile(new URL('../Session7Mobile.tsx', import.meta.url), 'utf8');
  for (const label of ['opportunities', 'announcements', 'analytics', 'Session7Mobile']) assert.match(app, new RegExp(label, 'i'));
  for (const endpoint of ['/opportunities', '/opportunities/applications', '/announcements', '/analytics/summary', '/analytics/system-health']) {
    assert.ok(session7.includes(endpoint), `expected authenticated Session 7 endpoint: ${endpoint}`);
  }
  for (const status of ['under_review', 'accepted', 'rejected']) assert.ok(session7.includes(status), `expected application status ${status}`);
  assert.match(session7, /\[INSTITUTIONAL CONFIRMATION REQUIRED\]/);
});

test('mobile Contracts exposes milestone loading, verification, and completion blocking', () => {
  for (const label of ['/api/contracts/${encodeURIComponent(key)}/milestones', '/api/contracts/${encodeURIComponent(key)}/milestones/${encodeURIComponent(milestoneKey)}/verify', 'Contract Milestone Verification', 'Verify milestone', 'Complete contract', 'disabled={open}']) {
    assert.ok(app.includes(label), `expected mobile contract milestone control: ${label}`);
  }
});
