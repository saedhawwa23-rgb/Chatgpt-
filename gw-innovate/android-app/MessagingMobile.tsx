import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import { Chat, IMessage } from '@kesha-antonov/react-native-chat';
import { AttachmentPanel } from './AttachmentPanel';
import { t as translate, useI18n } from './i18n';

type ConversationType = 'project' | 'department' | 'mentorship';
type Conv = { recordKey: string; payload: { title: string; type: string; projectKey?: string } };
type Msg = { recordKey: string; readBy: string[]; payload: { text: string; senderId: string; sentAt: string } };
const color = { blue: '#246BFD', ink: '#1F2B3A', muted: '#65758B', border: '#DDE5EF', white: '#FFFFFF', bg: '#F3F6FA', red: '#B83C44' };
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

export default function MessagingMobile({ base, token, userId, userDepartment }: { base: string; token: string; userId: string; userDepartment?: string }) {
  const { language } = useI18n(); void language;
  const [items, setItems] = useState<Conv[]>([]);
  const [active, setActive] = useState<Conv | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [conversationType, setConversationType] = useState<ConversationType | null>(null);
  const [projectKey, setProjectKey] = useState('');
  const [mentorshipKey, setMentorshipKey] = useState('');
  const [ideaKey, setIdeaKey] = useState('');
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);

  const request = useCallback(async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
    const response = await fetch(`${base.replace(/\/+$/, '')}/api${path}`, { ...options, headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}`, ...options.headers } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
    return body as T;
  }, [base, token]);

  const loadConversations = useCallback(async () => {
    try {
      const result = await request<{ conversations: Conv[] }>('/messaging/conversations');
      setItems(result.conversations);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : translate('Could not load conversations'));
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => { const timer = setTimeout(() => void loadConversations(), 0); return () => clearTimeout(timer); }, [loadConversations]);

  useEffect(() => {
    if (!active) return;
    let live = true;
    const loadMessages = async () => {
      try {
        const suffix = search ? `?q=${encodeURIComponent(search)}` : '';
        const result = await request<{ messages: Msg[] }>(`/messaging/conversations/${encodeURIComponent(active.recordKey)}/messages${suffix}`);
        if (live) setMessages(result.messages);
        await request(`/messaging/conversations/${encodeURIComponent(active.recordKey)}/read`, { method: 'POST', body: '{}' });
      } catch (caught) {
        if (live) setError(caught instanceof Error ? caught.message : translate('Could not load messages'));
      }
    };
    void loadMessages();
    return () => { live = false; };
  }, [active, request, search]);

  useEffect(() => {
    if (!active || !supabase) return;
    const channel = supabase.channel(`gw-messages:${active.recordKey}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'gw_messages', filter: `conversation_key=eq.${active.recordKey}` }, event => {
      const row = event.new as { message_key: string; sender_id: string; text: string; attachment_ids?: string[]; sent_at: string };
      const incoming: Msg = { recordKey: row.message_key, readBy: [], payload: { text: row.text, senderId: row.sender_id, sentAt: row.sent_at } };
      setMessages(current => current.some(message => message.recordKey === incoming.recordKey) ? current : [...current, incoming].sort((a, b) => a.payload.sentAt.localeCompare(b.payload.sentAt)));
    }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [active]);

  const giftedMessages = useMemo<IMessage[]>(() => messages.map(message => ({ _id: message.recordKey, text: message.payload.text, createdAt: new Date(message.payload.sentAt), user: { _id: message.payload.senderId, name: message.payload.senderId === userId ? translate('You') : message.payload.senderId } })), [messages, userId]);
  const availableTypes: { key: ConversationType; title: string; detail: string }[] = [
    { key: 'project', title: translate('Project conversation'), detail: translate('For members of an authorized project roster.') },
    { key: 'mentorship', title: translate('Mentorship conversation'), detail: translate('For an accepted mentorship request.') },
    ...(userDepartment ? [{ key: 'department' as const, title: translate('Department conversation'), detail: translate('For active members of your department.') }] : []),
  ];

  const closeComposer = () => { setComposerOpen(false); setConversationType(null); setProjectKey(''); setMentorshipKey(''); setIdeaKey(''); };
  const create = async () => {
    if (!conversationType) return;
    const body = {
      type: conversationType,
      ...(conversationType === 'project' && projectKey.trim() ? { projectKey: projectKey.trim() } : {}),
      ...(conversationType === 'mentorship' && mentorshipKey.trim() ? { mentorshipKey: mentorshipKey.trim() } : {}),
      ...(conversationType === 'department' && userDepartment ? { department: userDepartment } : {}),
      ...(ideaKey.trim() ? { ideaKey: ideaKey.trim() } : {}),
    };
    try {
      const result = await request<{ conversation: Conv }>('/messaging/conversations', { method: 'POST', body: JSON.stringify(body) });
      closeComposer();
      setItems(current => [result.conversation, ...current.filter(item => item.recordKey !== result.conversation.recordKey)]);
      setActive(result.conversation);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : translate('Could not create conversation'));
    }
  };

  const send = async (messageList: IMessage[] = []) => {
    const message = messageList[0];
    if (!active || !message?.text?.trim()) return;
    try {
      await request(`/messaging/conversations/${encodeURIComponent(active.recordKey)}/messages`, {
        method: 'POST',
        headers: { 'Idempotency-Key': globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }) },
        body: JSON.stringify({ text: message.text.trim(), attachmentIds }),
      });
      setAttachmentIds([]);
      const refreshed = await request<{ messages: Msg[] }>(`/messaging/conversations/${encodeURIComponent(active.recordKey)}/messages`);
      setMessages(refreshed.messages);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : translate('Could not send message'));
    }
  };

  if (active) return <View style={styles.root}>
    <View style={styles.threadHeader}>
      <Pressable accessibilityRole="button" accessibilityLabel={translate('Back to inbox')} onPress={() => { setActive(null); setMessages([]); setSearch(''); setError(''); }} style={styles.backButton}><Text style={styles.backText}>‹  {translate('Inbox')}</Text></Pressable>
      <Text style={styles.threadTitle} numberOfLines={1}>{active.payload.title}</Text>
      <TextInput value={search} onChangeText={setSearch} placeholder={translate('Search conversation history')} accessibilityLabel={translate('Search conversation history')} style={styles.search} />
    </View>
    {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
    <Chat messages={giftedMessages} onSend={send} user={{ _id: userId }} renderAvatar={null} textInputProps={{ accessibilityLabel: translate('Write a message'), placeholder: translate('Write a message') }} attachments={false} audioRecording={false} videoRecording={false} enableKeyboardProvider={true} />
    <AttachmentPanel base={base} token={token} resourceType="conversation" resourceKey={active.recordKey} title={translate('Chat images and documents')} onUploaded={id => setAttachmentIds(current => [...current, id])} />
  </View>;

  return <View style={styles.root}>
    <View style={styles.toolbar}>
      <Text style={styles.title}>{translate('Messages')}</Text>
      <Text style={styles.subtitle}>{translate('Secure institutional conversations')}</Text>
    </View>
    {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
    {loading ? <View style={styles.emptyState}><Text style={styles.emptyTitle}>{translate('Loading conversations…')}</Text></View> : items.length ? <ScrollView contentContainerStyle={styles.inboxList}>
      {items.map(conversation => <Pressable key={conversation.recordKey} accessibilityRole="button" accessibilityLabel={conversation.payload.title} onPress={() => { setActive(conversation); setError(''); }} style={styles.conversationRow}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{conversation.payload.title.slice(0, 1).toUpperCase()}</Text></View>
        <View style={styles.conversationCopy}><Text style={styles.conversationTitle} numberOfLines={1}>{conversation.payload.title}</Text><Text style={styles.muted}>{translate(conversation.payload.type)}</Text></View>
        <Text style={styles.chevron}>›</Text>
      </Pressable>)}
    </ScrollView> : <View style={styles.emptyState}>
      <View style={styles.emptyIcon}><Text style={styles.emptyIconText}>✉</Text></View>
      <Text style={styles.emptyTitle}>{translate('No conversations yet')}</Text>
      <Text style={styles.emptyBody}>{translate('Start a project or mentorship conversation.')}</Text>
      {!!userDepartment && <Text style={styles.confirmation}>{translate('Department conversations are also available for your department.')}</Text>}
    </View>}
    <Pressable accessibilityRole="button" accessibilityLabel={translate('New conversation')} onPress={() => { setComposerOpen(true); setError(''); }} style={styles.fab}><Text style={styles.fabText}>＋</Text></Pressable>
    <Modal visible={composerOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeComposer}>
      <View style={styles.modal}>
        <View style={styles.modalHeader}>
          {conversationType ? <Pressable accessibilityRole="button" accessibilityLabel={translate('Back to conversation types')} onPress={() => setConversationType(null)}><Text style={styles.backText}>‹  {translate('Back')}</Text></Pressable> : <View style={{ width: 72 }} />}
          <Text style={styles.modalTitle}>{translate(conversationType ? 'New conversation' : 'Choose a conversation type')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={translate('Close')} onPress={closeComposer}><Text style={styles.closeText}>×</Text></Pressable>
        </View>
        {!conversationType ? <ScrollView contentContainerStyle={styles.typeList}>
          {availableTypes.map(option => <Pressable key={option.key} accessibilityRole="button" accessibilityLabel={option.title} onPress={() => setConversationType(option.key)} style={styles.typeOption}>
            <View style={styles.typeIcon}><Text style={styles.typeIconText}>{option.key === 'project' ? '▣' : option.key === 'mentorship' ? '◇' : '⌂'}</Text></View>
            <View style={styles.typeCopy}><Text style={styles.typeTitle}>{option.title}</Text><Text style={styles.typeDetail}>{option.detail}</Text></View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>)}
          <Text style={styles.confirmation}>{translate('Direct messaging is unavailable until an authorized recipient directory is confirmed.')} {'[INSTITUTIONAL CONFIRMATION REQUIRED]'}</Text>
        </ScrollView> : <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          <Text style={styles.typeTitle}>{translate(conversationType === 'project' ? 'Project conversation' : conversationType === 'mentorship' ? 'Mentorship conversation' : 'Department conversation')}</Text>
          {conversationType === 'project' && <TextInput value={projectKey} onChangeText={setProjectKey} placeholder={translate('Project record key')} accessibilityLabel={translate('Project record key')} autoCapitalize="none" style={styles.input} />}
          {conversationType === 'mentorship' && <TextInput value={mentorshipKey} onChangeText={setMentorshipKey} placeholder={translate('Accepted mentorship request key')} accessibilityLabel={translate('Accepted mentorship request key')} autoCapitalize="none" style={styles.input} />}
          {conversationType === 'department' && <Text style={styles.typeDetail}>{userDepartment}</Text>}
          <TextInput value={ideaKey} onChangeText={setIdeaKey} placeholder={translate('Linked Innovation Idea key (optional)')} accessibilityLabel={translate('Linked Innovation Idea key (optional)')} autoCapitalize="none" style={styles.input} />
          <Pressable accessibilityRole="button" onPress={() => void create()} disabled={conversationType === 'project' && !projectKey.trim() || conversationType === 'mentorship' && !mentorshipKey.trim()} style={[styles.createButton, (conversationType === 'project' && !projectKey.trim() || conversationType === 'mentorship' && !mentorshipKey.trim()) && styles.disabledButton]}>
            <Text style={styles.createButtonText}>{translate('Create conversation')}</Text>
          </Pressable>
        </ScrollView>}
      </View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, backgroundColor: color.bg },
  toolbar: { padding: 16, backgroundColor: color.white, borderBottomWidth: 1, borderBottomColor: color.border },
  title: { fontSize: 24, fontWeight: '800', color: color.ink },
  subtitle: { marginTop: 4, color: color.muted },
  error: { margin: 12, color: color.red },
  inboxList: { padding: 12, paddingBottom: 92, gap: 8 },
  conversationRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: color.white, borderRadius: 14, borderWidth: 1, borderColor: color.border },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF1FF' },
  avatarText: { color: color.blue, fontSize: 18, fontWeight: '900' },
  conversationCopy: { flex: 1, gap: 3 },
  conversationTitle: { color: color.ink, fontSize: 15, fontWeight: '800' },
  muted: { color: color.muted, fontSize: 12 },
  chevron: { color: color.muted, fontSize: 24 },
  emptyState: { flex: 1, minHeight: 210, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 9 },
  emptyIcon: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF1FF', marginBottom: 5 },
  emptyIconText: { color: color.blue, fontSize: 30 },
  emptyTitle: { color: color.ink, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  emptyBody: { color: color.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  confirmation: { color: '#806015', fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 8 },
  fab: { position: 'absolute', right: 18, bottom: 18, width: 58, height: 58, borderRadius: 29, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#10294C', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.22, shadowRadius: 8 },
  fabText: { color: color.white, fontSize: 32, lineHeight: 36, fontWeight: '400' },
  threadHeader: { backgroundColor: color.white, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 11, borderBottomWidth: 1, borderBottomColor: color.border, gap: 7 },
  backButton: { alignSelf: 'flex-start', paddingVertical: 3 },
  backText: { color: color.blue, fontSize: 13, fontWeight: '700' },
  threadTitle: { color: color.ink, fontSize: 18, fontWeight: '800' },
  search: { height: 38, borderWidth: 1, borderColor: color.border, borderRadius: 10, paddingHorizontal: 11, color: color.ink, backgroundColor: color.bg, fontSize: 12 },
  modal: { flex: 1, backgroundColor: color.bg },
  modalHeader: { minHeight: 58, paddingHorizontal: 14, backgroundColor: color.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: color.border },
  modalTitle: { color: color.ink, fontSize: 16, fontWeight: '800', textAlign: 'center', flex: 1 },
  closeText: { color: color.muted, fontSize: 27, width: 32, textAlign: 'right' },
  typeList: { padding: 14, gap: 10 },
  typeOption: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.white, borderRadius: 14, borderWidth: 1, borderColor: color.border, padding: 12 },
  typeIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF1FF' },
  typeIconText: { color: color.blue, fontSize: 21 },
  typeCopy: { flex: 1, gap: 3 },
  typeTitle: { color: color.ink, fontSize: 15, fontWeight: '800' },
  typeDetail: { color: color.muted, fontSize: 12, lineHeight: 17 },
  form: { padding: 16, gap: 12 },
  input: { minHeight: 46, borderWidth: 1, borderColor: color.border, borderRadius: 10, paddingHorizontal: 12, color: color.ink, backgroundColor: color.white, fontSize: 14 },
  createButton: { minHeight: 48, borderRadius: 12, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  createButtonText: { color: color.white, fontWeight: '800', fontSize: 14 },
  disabledButton: { opacity: 0.45 },
});
