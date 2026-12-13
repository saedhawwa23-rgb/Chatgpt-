import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const messaging = await readFile(new URL('../src/messaging.tsx', import.meta.url), 'utf8');
const migration = await readFile(new URL('../../db/021_messages_realtime.sql', import.meta.url), 'utf8');
const securityMigration = await readFile(new URL('../../db/022_secure_gw_messages_realtime.sql', import.meta.url), 'utf8');

test('Web chat subscribes to gw_messages and merges realtime inserts', () => {
  for (const value of ['createClient', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', "table: 'gw_messages'", "event: 'INSERT'", 'setMessages']) {
    assert.ok(messaging.includes(value), `expected realtime implementation detail: ${value}`);
  }
});

test('gw_messages is published for Supabase Realtime and mirrors persisted messages', () => {
  for (const value of ['CREATE TABLE IF NOT EXISTS public.gw_messages', 'REPLICA IDENTITY FULL', 'supabase_realtime', 'sync_communication_message_to_realtime', 'communication-message']) {
    assert.ok(migration.includes(value), `expected realtime migration detail: ${value}`);
  }
});

test('gw_messages security migration revokes client access and removes the table from Realtime publication', () => {
  assert.ok(securityMigration.includes('ALTER TABLE public.gw_messages ENABLE ROW LEVEL SECURITY'));
  assert.ok(securityMigration.includes('REVOKE ALL PRIVILEGES ON TABLE public.gw_messages'));
  assert.ok(securityMigration.includes('FROM PUBLIC, anon, authenticated, service_role'));
  assert.ok(securityMigration.includes('ALTER PUBLICATION supabase_realtime DROP TABLE public.gw_messages'));
});
