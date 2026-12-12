import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');
const backendTypes = fs.readFileSync(path.join(root, 'backend/src/types.ts'), 'utf8');
const mobileApp = fs.readFileSync(path.join(root, 'android-app/App.tsx'), 'utf8');
const mobilePanel = fs.readFileSync(path.join(root, 'android-app/AttachmentPanel.tsx'), 'utf8');
const webApp = fs.readFileSync(path.join(root, 'web/src/main.tsx'), 'utf8');
const webPanel = fs.readFileSync(path.join(root, 'web/src/attachments.tsx'), 'utf8');
const systemNamesBlock = backendTypes.match(/export const officialSystems = \[([\s\S]*?)\] as const;/)?.[1] ?? '';
const systemNames = [...systemNamesBlock.matchAll(/'([^']+)'/g)].map(match => match[1]);
const definitionBlock = backendTypes.match(/export const domainSystemDefinitions:[\s\S]*?= \[([\s\S]*?)\n\];/)?.[1] ?? '';
const fieldLabels = [...definitionBlock.matchAll(/field\('[^']+', '([^']+)'/g)].map(match => match[1]);
const choiceOptions = [...definitionBlock.matchAll(/field\([^)]*\[([^\]]+)\]\)/g)].flatMap(match => [...match[1].matchAll(/'([^']+)'/g)].map(option => option[1]));
const localeKeys = (file) => new Set([...fs.readFileSync(path.join(root, file), 'utf8').matchAll(/^\s*"([^"]+)"\s*:/gm)].map(match => match[1]));

test('Amharic dictionaries contain all 15 official systems and every canonical intake field', () => {
  assert.equal(systemNames.length, 15, 'backend system registry should remain at 15 systems');
  for (const file of ['web/src/i18n.tsx', 'android-app/i18n.tsx']) {
    const keys = localeKeys(file);
    for (const name of systemNames) assert.ok(keys.has(name), `${file} is missing system name: ${name}`);
    for (const label of fieldLabels) assert.ok(keys.has(label), `${file} is missing field label: ${label}`);
    for (const option of choiceOptions) assert.ok(keys.has(option), `${file} is missing field option: ${option}`);
    for (const required of ['Case title', 'Problem or opportunity', 'Save draft', 'Activate', 'Attach File']) {
      assert.ok(keys.has(required), `${file} is missing requested translation: ${required}`);
    }
  }
});

test('Android and web draft forms queue attachments and upload only after saving the case', () => {
  assert.ok(mobileApp.includes('<AttachmentPanel ref={attachmentQueue}'), 'mobile intake must render the shared attachment queue');
  assert.ok(mobileApp.indexOf('<AttachmentPanel ref={attachmentQueue}') < mobileApp.lastIndexOf('Save draft'), 'mobile attachment panel must appear before Save draft');
  assert.ok(mobileApp.includes('uploadQueued(result.case.caseKey, system.slug)'), 'mobile uploads queued files after case creation');
  assert.ok(webApp.includes('<AttachmentPanel ref={attachmentQueue}'), 'web intake must render the shared attachment queue');
  assert.ok(webApp.indexOf('<AttachmentPanel ref={attachmentQueue}') < webApp.lastIndexOf('Save draft'), 'web attachment panel must appear before Save draft');
  assert.ok(webApp.includes('uploadQueued(result.case.caseKey, active.slug)'), 'web uploads queued files after case creation');
  assert.ok(mobilePanel.includes('Idempotency-Key'), 'mobile retries retain idempotency protection');
  assert.ok(webPanel.includes('Idempotency-Key'), 'web retries retain idempotency protection');
});

test('creation-screen attachment panels do not fetch an empty resource key', () => {
  assert.ok(mobilePanel.includes('if (!parentPath) return;'), 'mobile attachment loading must stop before an empty-key request');
  assert.ok(mobilePanel.includes('{effectiveResourceKey && <><View style={styles.listHead}'), 'mobile saved attachments must wait for a case key');
  assert.ok(mobilePanel.includes('const uploadPath = pathFor(resourceType, resourceKey, resourceQualifier)'), 'mobile queued uploads must use the newly created case path');
  assert.ok(webPanel.includes('if (!parentPath) return;'), 'web attachment loading must stop before an empty-key request');
  assert.ok(webPanel.includes('{resourceKey && <><div className="attachment-list-heading"'), 'web saved attachments must wait for a case key');
});

test('all available systems can open the generic intake form without replacing their specialty workspaces', () => {
  assert.ok(mobileApp.includes('system?.fields.map'), 'mobile intake uses server-provided fields for each system');
  assert.ok(mobileApp.includes('{system && !item && system.available'), 'mobile intake action is available above specialty routes');
  assert.ok(webApp.includes('systems.filter(system => system.available)'), 'web intake selector includes every accessible system');
  assert.ok(webApp.includes('setForceGenericIntake(true)'), 'web can access generic intake from specialty routes');
});


test('Amharic dictionaries and UI wrappers cover student registration and staff management', () => {
  const required = ['Create your student account to join GW INNOVATE.', 'Full name', 'Create student account', 'Student? Sign up', 'Already registered? Sign in', 'Temporary password', 'Department (optional)', 'Assigned roles', 'Create staff account', 'Staff account created. Share the temporary password securely and ask the user to change it.'];
  for (const file of ['web/src/i18n.tsx', 'android-app/i18n.tsx']) {
    const keys = localeKeys(file);
    for (const key of required) assert.ok(keys.has(key), `${file} is missing registration/admin translation: ${key}`);
  }
  assert.ok(webApp.includes("translate(registering ? 'Create your student account to join GW INNOVATE.'"), 'web student registration copy is localized');
  assert.ok(webApp.includes("translate('Temporary password')"), 'first-dean staff form copy is localized');
  assert.ok(mobileApp.includes("translate(registering ? 'Choose a strong password'"), 'Android registration copy is localized');
});
