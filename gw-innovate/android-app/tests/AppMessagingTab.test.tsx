import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import App from '../App';

// The approved chat package's native keyboard/reanimated internals need a compiled Android/iOS module.
// Keep the real App and MessagingMobile mounted, and render its actual TextInput props here.
jest.mock('@kesha-antonov/react-native-chat', () => ({
  Chat: (props: any) => {
    const ReactNative = jest.requireActual('react-native');
    const ReactRuntime = jest.requireActual('react');
    return ReactRuntime.createElement(
      ReactNative.View,
      { testID: 'approved-chat-test-double' },
      ...props.messages.map((message: { _id: string; text: string }) => ReactRuntime.createElement(ReactNative.Text, { key: String(message._id) }, message.text)),
      ReactRuntime.createElement(ReactNative.TextInput, props.textInputProps),
    );
  },
}));
jest.mock('../AttachmentPanel', () => {
  const ReactRuntime = jest.requireActual('react');
  return { AttachmentPanel: ReactRuntime.forwardRef(() => null) };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => key === 'gw_innovate_access_token' ? 'render-test-token' : key === 'gw_innovate_api_base_url' ? 'https://gw-innovate-backend.onrender.com' : null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: async () => undefined,
  })),
}));

const student = { id: 'student-usman', email: 'student@example.test', name: 'Usman Roba', roles: ['student'], approvalLevel: 0, department: 'Technology' };
const availableProjectSystem = { id: 'project-accountability', name: 'Project Accountability', slug: 'project-accountability', fields: [], available: true, workflowStatus: 'active', status: 'active' };
const syntheticConversation = { recordKey: 'test-project-thread-01', payload: { title: 'Seeded Project Discussion', type: 'project', projectKey: 'project-test-01' } };
let conversations: typeof syntheticConversation[] = [];
let systemsErrorStatus: 404 | 500 | 502 | null = null;

beforeEach(() => {
  conversations = [];
  systemsErrorStatus = null;
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    let data: unknown = {};
    if (url.pathname === '/api/me') data = { user: student };
    else if (url.pathname === '/api/systems' && systemsErrorStatus) return { ok: false, status: systemsErrorStatus, json: async () => { throw new Error('HTML response'); }, text: async () => '<html><body>raw backend error</body></html>' } as unknown as Response;
    else if (url.pathname === '/api/systems') data = { systems: [availableProjectSystem] };
    else if (url.pathname === '/api/systems/project-accountability/cases') data = { cases: [] };
    else if (url.pathname === '/api/notifications') data = { notifications: [] };
    else if (url.pathname === '/api/messaging/conversations' && method === 'GET') data = { conversations };
    else if (url.pathname === `/api/messaging/conversations/${syntheticConversation.recordKey}/messages`) data = { messages: [{ recordKey: 'test-message-01', readBy: [], payload: { text: 'Seeded project discussion message', senderId: 'student-usman', sentAt: '2026-12-20T10:00:00.000Z' } }] };
    else if (url.pathname.endsWith('/attachments')) data = { attachments: [] };
    else if (url.pathname.endsWith('/read')) data = { readAt: '2026-12-20T10:01:00.000Z' };
    return {
      ok: true,
      status: 200,
      json: async () => data,
      text: async () => JSON.stringify(data),
    } as Response;
  }) as typeof fetch;
});

afterEach(() => { jest.restoreAllMocks(); });

async function openStudentMessaging() {
  const screen = await render(<App />);
  await waitFor(() => expect(screen.getByText('SYSTEMS')).toBeTruthy());
  fireEvent.press(screen.getByText('MESSAGES'));
  return screen;
}

test('the actual App renders the student messaging inbox empty state, FAB, and role-allowed tabs without the legacy composer', async () => {
  const screen = await openStudentMessaging();
  await waitFor(() => expect(screen.getByText('No conversations yet')).toBeTruthy());
  expect(screen.getByText('Start a project or mentorship conversation.')).toBeTruthy();
  expect(screen.getByLabelText('New conversation')).toBeTruthy();
  expect(screen.queryByText('Start a conversation')).toBeNull();
  expect(screen.queryByText('direct')).toBeNull();
  expect(screen.getByText('SYSTEMS')).toBeTruthy();
  expect(screen.getByText('PROJECTS')).toBeTruthy();
  expect(screen.getByText('NEWS')).toBeTruthy();
});

test('the actual App opens a seeded synthetic project conversation as a full-screen thread with message input', async () => {
  conversations = [syntheticConversation];
  const screen = await openStudentMessaging();
  const row = await screen.findByRole('button', { name: 'Seeded Project Discussion' });
  fireEvent.press(row);
  expect(await screen.findByText('Seeded project discussion message')).toBeTruthy();
  expect(screen.getByLabelText('Back to inbox')).toBeTruthy();
  expect(screen.getByPlaceholderText('Write a message')).toBeTruthy();
  expect(screen.queryByText('No conversations yet')).toBeNull();
});

test.each([404, 500, 502] as const)('renders a friendly Android error for HTTP %s without raw HTML in the view hierarchy', async (status) => {
  systemsErrorStatus = status;
  const screen = await render(<App />);
  const friendly = status === 404 ? 'The requested resource was not found.' : 'The service is temporarily unavailable. Please try again.';
  expect(await screen.findByText(new RegExp(friendly.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy();
  expect(screen.queryByText('<html><body>raw backend error</body></html>')).toBeNull();
  expect(screen.queryByText(/raw backend error/)).toBeNull();
});
