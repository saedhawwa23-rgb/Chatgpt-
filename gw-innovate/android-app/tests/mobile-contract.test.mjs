import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../App.tsx', import.meta.url), 'utf8');
const messaging = await readFile(new URL('../MessagingMobile.tsx', import.meta.url), 'utf8');
const i18n = await readFile(new URL('../i18n.tsx', import.meta.url), 'utf8');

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

test('mobile Messaging navigation is independent and root errors stay within their originating section', () => {
  assert.match(app, /tab === 'messaging' \? <MessagingMobile/);
  assert.match(app, /const currentErrorScope = system \? `system:\$\{system\.slug\}` : `tab:\$\{tab\}`/);
  assert.match(app, /useEffect\(\(\) => \{\s*currentErrorScopeRef\.current = currentErrorScope;\s*\}, \[currentErrorScope\]\);/);
  assert.match(app, /setErrorScope\(message \? currentErrorScopeRef\.current : ''\)/);
  assert.match(app, /errorScope === currentErrorScope/);
});

test('student Innovation & Incubation view uses the server-owned dashboard and shows returned statuses', () => {
  assert.match(app, /system\?\.slug === 'innovation-incubation' && user\.roles\.includes\('student'\)/);
  assert.ok(app.includes("'/api/innovation/ideas/dashboard'"));
  for (const label of ['studentStatus', 'nextStep', 'Register an idea', 'Idea key:']) assert.ok(app.includes(label), `expected student dashboard element: ${label}`);
  assert.match(app, /Incubation decisions and idea attachments are not available in this view/);
});

test('mobile idea submission sends a persisted idempotency key and supports revision-requested editing', () => {
  assert.match(app, /idempotencyKey/);
  assert.match(app, /revision_requested/);
  assert.match(app, /reviewCycle/);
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


test('mobile Technology Review dashboard exposes assignment-scoped Phase D assessment controls', async () => {
  const session8 = await readFile(new URL('../Session8Mobile.tsx', import.meta.url), 'utf8');
  for (const label of ['/technology/reviews', 'feasibilityAssessment', 'decisionReason', 'requiredMaterials', 'requiredLaboratories', 'technicalSupport', 'Recommendation: approval, rejection, or revision']) {
    assert.ok(session8.includes(label), `expected Phase D review control: ${label}`);
  }
  assert.match(session8, /technically_rejected/);
  assert.match(session8, /Reject Technically/);
});


test('mobile Mentorship workspace exposes discovery, request, inbox, assignment and escalation contracts', () => {
  for (const label of ['/api/mentorship/teachers', '/api/mentorship/requests', '/api/mentorship/assignments', 'Available teachers', 'Send mentorship request', 'Your mentorship requests', 'Teacher Mentorship Inbox', 'Status:', 'Active assignments', '[INSTITUTIONAL CONFIRMATION REQUIRED]']) assert.ok(app.includes(label), `expected mentorship control: ${label}`);
  assert.match(app, /row\.payload\.status === 'pending'/, 'teacher decisions must be limited to pending requests');
  assert.ok(app.includes("translate('Rejected')"), 'declined requests must be translated as Rejected');
});


test('mobile UX hides unavailable systems and exposes instant EN / Amharic switching', () => {
  assert.match(app, /visible\.map/);
  assert.match(app, /LanguageSwitcher/);
  assert.doesNotMatch(app, /Role access required/);
  assert.match(i18n, /EN \/ አማ/);
});

test('mobile exposes the language switcher on login and authenticated headers', () => {
  assert.match(app, /<LanguageSwitcher \/>/);
  assert.ok(app.includes("translate('Available teachers')"), 'mentorship labels must use translations');
  assert.ok(app.includes("translate('Send mentorship request')"), 'mentorship actions must use translations');
  assert.ok(i18n.includes("'Messages'"), 'chat translation key must be present');
  assert.ok(i18n.includes("'Mentorship'"), 'mentorship translation key must be present');
});

test('mobile messaging uses the approved chat package and has no obsolete polling copy', () => {
	assert.match(messaging, /@kesha-antonov\/react-native-chat/);
	assert.match(messaging, /<Chat/);
	assert.doesNotMatch(messaging, /react-native-gifted-chat|GiftedChat/);
	assert.doesNotMatch(messaging, /Polling every five seconds/);
});

test('mobile messaging subscribes to the configured gw_messages Supabase Realtime channel', () => {
  for (const label of ['createClient', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', "table: 'gw_messages'", "event: 'INSERT'", 'setMessages']) {
    assert.ok(messaging.includes(label), `expected Android realtime detail: ${label}`);
  }
});


test('Android messaging renders an inbox, empty state, FAB, and selected thread with the approved chat package', () => {
	for (const value of ['No conversations yet', 'Start a project or mentorship conversation.', 'accessibilityLabel={translate(\'New conversation\')}', 'items.map', '<Chat', 'active.payload.title', 'Search conversation history', 'onSend={send}', 'Idempotency-Key']) {
    assert.ok(messaging.includes(value), `expected Android inbox/thread render contract: ${value}`);
  }
  assert.match(messaging, /if \(active\) return <View style=\{styles\.root\}>/);
  assert.doesNotMatch(messaging, /translate\('Start a conversation'\)/);
  assert.doesNotMatch(messaging, /\['direct',\s*'project',\s*'department',\s*'mentorship'\]/);
});

test('student navigation keeps Systems and role-allowed Projects visible and shortens Announcements', () => {
  assert.match(app, /key !== 'projects' \|\| systems\.some\(\(entry\) => entry\.slug === 'project-accountability' && entry\.available\)/);
  assert.match(app, /announcements: 'NEWS'/);
  assert.match(app, /flexWrap: 'wrap'/);
});
