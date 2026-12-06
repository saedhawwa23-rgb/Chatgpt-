import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const panel = await readFile(new URL('../AttachmentPanel.tsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../App.tsx', import.meta.url), 'utf8');

test('Android attachments use system document and photo pickers without broad storage permissions', () => {
  assert.match(panel, /DocumentPicker\.getDocumentAsync\(\{ type: '\*\/\*', multiple: true, copyToCacheDirectory: true \}\)/);
  assert.match(panel, /ImagePicker\.launchImageLibraryAsync\(\{ mediaTypes: \['images'\]/);
  assert.doesNotMatch(panel, /requestMediaLibraryPermissionsAsync|requestPermissionsAsync/);
});

test('Android attachments restrict extensions and size before server-side signature validation', () => {
  for (const ext of ['jpg', 'png', 'pdf', 'docx', 'xlsx', 'csv', 'pptx']) assert.ok(panel.includes(`'${ext}'`), `expected supported type ${ext}`);
  assert.match(panel, /MAX_BYTES = 10 \* 1024 \* 1024/);
  assert.match(panel, /file\.size > 0 && file\.size <= MAX_BYTES/);
});

test('Android upload authenticates, reports progress, and retries with the same idempotency key', () => {
  assert.match(panel, /Authorization', `Bearer \$\{token\}`/);
  assert.match(panel, /Idempotency-Key', item\.uploadKey/);
  assert.match(panel, /xhr\.upload\.onprogress/);
  assert.match(panel, /state: 'failed'/);
  assert.match(panel, /item\.state === 'failed' \? 'Retry'/);
});

test('Android attachment parent keys cover cases, procurement, finance, research, contracts, materials and startups', () => {
  for (const resource of ['resourceType="case"', 'resourceQualifier="procurement-management"', 'resourceQualifier="finance-budget-request"', 'resourceQualifier="laboratory-equipment"', 'resourceQualifier="laboratory-booking"', 'resourceQualifier="contract-partnership"', 'resourceQualifier="material-request"', 'resourceType="startup"']) {
    assert.ok(app.includes(resource), `expected attachment integration: ${resource}`);
  }
});

test('Android authorized downloads include the bearer token and open a native share/viewer chooser', () => {
  assert.match(panel, /File\.downloadFileAsync/);
  assert.match(panel, /Authorization: `Bearer \$\{token\}`/);
  assert.match(panel, /Sharing\.shareAsync/);
});
