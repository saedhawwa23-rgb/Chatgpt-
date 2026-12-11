import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../src/main.tsx', import.meta.url), 'utf8');
const review = await readFile(new URL('../src/session8.tsx', import.meta.url), 'utf8');

test('Web student idea client uses the server submission contract', () => {
  assert.match(app, /innovation\/ideas\/dashboard/);
  assert.match(app, /\/submit/);
  assert.match(app, /idempotencyKey/);
  assert.match(app, /revision_requested/);
  assert.match(app, /reviewerId/);
  assert.match(app, /decisionDate/);
});

test('Web teacher review client uses all persisted technical decisions and review fields', () => {
  for (const field of ['feasibilityAssessment', 'comments', 'recommendation', 'decisionReason', 'requiredMaterials', 'requiredLaboratories', 'technicalSupport']) assert.match(review, new RegExp(field));
  for (const decision of ['technically_feasible', 'needs_revision', 'technically_rejected']) assert.match(review, new RegExp(decision));
  assert.match(review, /\/technology\/reviews/);
});
