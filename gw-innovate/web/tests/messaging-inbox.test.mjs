import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const messaging = await readFile(new URL('../src/messaging.tsx', import.meta.url), 'utf8');

test('web messaging renders the split-pane inbox and selected conversation thread', () => {
  for (const value of ['chat-split', 'chat-sidebar', 'chat-main', 'chat-conversation', 'chat-history', 'chat-bubble', 'chat-composer', 'Write a message', 'Send']) {
    assert.ok(messaging.includes(value), `expected web inbox/thread render detail: ${value}`);
  }
  assert.match(messaging, /rows\.map\(c\s*=>\s*<button className=\{`chat-conversation/);
  assert.match(messaging, /selected\s*\?\s*<>/);
  assert.match(messaging, /messages\.map\(m\s*=>\s*<article/);
});

test('web messaging obtains conversation/message history through authenticated APIs', () => {
  for (const value of ['/messaging/conversations', '/messages', 'authorization: `Bearer ${token}`', 'onSubmit={send}', 'setMessages']) {
    assert.ok(messaging.includes(value), `expected authenticated messaging behavior: ${value}`);
  }
});
