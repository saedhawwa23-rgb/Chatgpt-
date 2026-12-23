import { randomUUID } from 'node:crypto';
import express, { Express, Request, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { Repository } from './repository.js';
import { AuthUser } from './types.js';
import { MAX_ATTACHMENT_BYTES, validateAttachment } from './attachmentValidation.js';

const createSchema = z.object({ type: z.enum(['direct','project','department','mentorship']), title: z.string().trim().min(1).max(160).optional(), participantIds: z.array(z.string().min(1)).min(1).max(100).optional(), department: z.string().trim().min(1).max(160).optional(), projectKey: z.string().trim().min(1).max(120).optional(), ideaKey: z.string().trim().min(1).max(120).optional(), mentorshipKey: z.string().trim().min(1).max(120).optional() }).strict();
const messageSchema = z.object({ text: z.string().trim().max(10000).default(''), attachmentIds: z.array(z.string().uuid()).max(8).default([]) }).strict().refine(v => v.text.length > 0 || v.attachmentIds.length > 0);
const conversationModule = 'communication-conversation';
const messageModule = 'communication-message';
const realtimeConfigured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY);
const isMember = (row: { payload: Record<string, unknown> }, id: string) => Array.isArray(row.payload.participantIds) && row.payload.participantIds.includes(id);
const hidden = (res: Response) => res.status(404).json({ error: 'Conversation not found' });

export function registerMessagingRoutes(app: Express, repo: Repository) {
  const parser = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 0, parts: 1 } }).single('file');
  const getConversation = async (key: string, userId: string) => {
    const conversation = await repo.getRecord(conversationModule, key);
    if (!conversation || !isMember(conversation, userId)) {
      await repo.audit(userId, 'conversation-access-denied', conversationModule, key);
      return null;
    }
    return conversation;
  };
  app.get('/api/messaging/conversations', async (req, res) => {
    const rows = await repo.listRecords(conversationModule);
    const messageRows = await repo.listRecords(messageModule);
    const memberRows = rows.filter(row => isMember(row, req.user!.id));
    // [INSTITUTIONAL CONFIRMATION REQUIRED] No recipient-discovery endpoint exists; keep direct threads undiscoverable for now.
    const conversations = memberRows.filter(row => row.payload.type !== 'direct').map(row => {
      const readAt = String((row.payload.readAt as Record<string, string> | undefined)?.[req.user!.id] ?? '1970-01-01T00:00:00.000Z');
      const messages = messageRows.filter(message => message.payload.conversationKey === row.recordKey).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const lastMessage = messages.at(-1);
      return {
        ...row,
        unreadCount: messages.filter(message => message.payload.senderId !== req.user!.id && String(message.payload.sentAt ?? message.createdAt) > readAt).length,
        lastMessagePreview: lastMessage ? String(lastMessage.payload.text ?? '') : '',
        lastMessageAt: lastMessage?.payload.sentAt ?? lastMessage?.createdAt,
      };
    }).sort((a,b) => String(b.lastMessageAt ?? b.updatedAt).localeCompare(String(a.lastMessageAt ?? a.updatedAt)));
    return res.json({ conversations, directMessaging: 'disabled-pending-institutional-confirmation', directMessagingRule: '[INSTITUTIONAL CONFIRMATION REQUIRED] Direct messaging returns an empty list until an authorized recipient endpoint exists.', realtime: realtimeConfigured ? 'supabase' : 'polling', realtimeConfigured });
  });
  app.post('/api/messaging/conversations', async (req, res) => {
    try {
      const input = createSchema.parse(req.body); const actor = req.user!; let ids = [...new Set([actor.id, ...(input.participantIds ?? [])])];
      if (input.type === 'direct' && !actor.roles.includes('admin')) return res.status(403).json({ error: '[INSTITUTIONAL CONFIRMATION REQUIRED] Direct conversation creation is disabled until an authorized recipient endpoint exists.' });
      if (input.type === 'department') {
        const department = input.department ?? actor.department;
        if (!department || department !== actor.department && !actor.roles.some(role => ['admin','first_dean','second_leader','third_dean'].includes(role))) return res.status(403).json({ error: 'Department channel scope is not authorized' });
        ids = [...new Set([actor.id, ...(await repo.listPeopleByDepartment(department)).filter(p => p.department === department).map(p => p.id)])];
      }
      if (input.type === 'direct' && ids.length !== 2) return res.status(400).json({ error: 'A private conversation must have exactly two participants' });
      const people = await Promise.all(ids.map(id => repo.findPersonById(id)));
      if (people.some(person => !person?.active)) return res.status(400).json({ error: 'All conversation participants must be active accounts' });
      if (input.ideaKey && !await repo.getDomainCase('innovation-incubation', input.ideaKey)) return res.status(404).json({ error: 'Innovation Idea not found' });
      if (input.type === 'project') {
        if (!input.projectKey) return res.status(400).json({ error: 'projectKey is required for a project conversation' });
        const project = await repo.getRecord('project-accountability-project', input.projectKey);
        if (!project || (project.payload.ownerId !== actor.id && !actor.roles.some(role => ['admin','teacher','third_dean','second_leader','first_dean'].includes(role)))) return res.status(404).json({ error: 'Project not found' });
        const tasks = await repo.listRecords('project-accountability-task'); const roster = new Set([String(project.payload.ownerId), ...tasks.filter(task => task.payload.projectKey === input.projectKey).flatMap(task => [String(task.payload.assigneeId ?? ''), String(task.payload.supervisorId ?? '')])]);
        if (ids.some(id => !roster.has(id)) && !actor.roles.some(role => ['admin','teacher','third_dean','second_leader','first_dean'].includes(role))) return res.status(403).json({ error: 'Project conversations are limited to project participants' });
      }
      if (input.type === 'mentorship') {
        if (!input.mentorshipKey) return res.status(400).json({ error: 'mentorshipKey is required for a mentorship conversation' });
        const mentorship = await repo.getRecord('mentorship-request', input.mentorshipKey);
        if (!mentorship || mentorship.payload.status !== 'accepted' || ![mentorship.payload.studentId, mentorship.payload.teacherId].includes(actor.id)) return res.status(404).json({ error: 'Accepted mentorship not found' });
        ids = [...new Set([String(mentorship.payload.studentId), String(mentorship.payload.teacherId)])];
      }
      const key = randomUUID(); const now = new Date().toISOString();
      const conversation = await repo.putRecord(conversationModule, key, { key, type: input.type, title: input.title ?? (input.type === 'department' ? `${input.department ?? actor.department} department` : input.type === 'direct' ? people.find(p => p?.id !== actor.id)?.name ?? 'Private chat' : input.type === 'project' ? `Project ${input.projectKey}` : `Mentorship ${input.mentorshipKey}`), participantIds: ids, createdBy: actor.id, createdAt: now, updatedAt: now, projectKey: input.projectKey, ideaKey: input.ideaKey, mentorshipKey: input.mentorshipKey, department: input.department ?? (input.type === 'department' ? actor.department : undefined), readAt: { [actor.id]: now } }, actor.id);
      await repo.audit(actor.id, 'conversation-created', 'communication-conversation', key);
      return res.status(201).json({ conversation });
    } catch (error) { if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid conversation request' }); throw error; }
  });
  app.get('/api/messaging/conversations/:key/messages', async (req, res) => {
    const conversation = await getConversation(String(req.params.key), req.user!.id); if (!conversation) return hidden(res);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0,160) : '';
    const rows = (await repo.listRecords(messageModule)).filter(row => row.payload.conversationKey === conversation.recordKey && (!q || String(row.payload.text ?? '').toLowerCase().includes(q))).sort((a,b) => a.createdAt.localeCompare(b.createdAt)).slice(-500);
    const readAt = (conversation.payload.readAt as Record<string, string> | undefined) ?? {};
    return res.json({ messages: rows.map(row => ({ ...row, deliveryStatus: 'delivered', readBy: Object.entries(readAt).filter(([id, at]) => id !== row.payload.senderId && new Date(at).getTime() >= new Date(String(row.payload.sentAt ?? row.createdAt)).getTime()).map(([id]) => id) })), realtime: realtimeConfigured ? 'supabase' : 'polling', realtimeConfigured });
  });
  app.post('/api/messaging/conversations/:key/messages', async (req, res) => {
    try {
      const conversation = await getConversation(String(req.params.key), req.user!.id); if (!conversation) return hidden(res);
      const input = messageSchema.parse(req.body);
      for (const id of input.attachmentIds) { const attachment = await repo.getAttachment(id); if (!attachment || attachment.resourceType !== 'conversation' || attachment.resourceQualifier !== 'communication-conversation' || attachment.resourceKey !== conversation.recordKey) return res.status(400).json({ error: 'Attachment is not valid for this conversation' }); }
      const idem = z.string().uuid().safeParse(req.header('Idempotency-Key'));
      if (req.header('Idempotency-Key') && !idem.success) return res.status(400).json({ error: 'Idempotency-Key must be a UUID' });
      const idempotencyKey = idem.success ? idem.data : randomUUID();
      const prior = (await repo.listRecords(messageModule)).find(row => row.payload.idempotencyKey === idempotencyKey && row.payload.senderId === req.user!.id);
      if (prior) return res.status(200).json({ message: prior, deliveryStatus: 'sent', idempotentReplay: true });
      const key = randomUUID(); const now = new Date().toISOString();
      const message = await repo.putRecord(messageModule, key, { key, conversationKey: conversation.recordKey, senderId: req.user!.id, text: input.text, attachmentIds: input.attachmentIds, idempotencyKey, sentAt: now, deliveryStatus: 'sent' }, req.user!.id);
      await repo.putRecord(conversationModule, conversation.recordKey, { ...conversation.payload, updatedAt: now }, req.user!.id, conversation.version);
      await repo.audit(req.user!.id, 'message-sent', 'communication-message', key);
      const recipients = (Array.isArray(conversation.payload.participantIds) ? conversation.payload.participantIds : []).filter(id => id !== req.user!.id);
      await Promise.all(recipients.map(recipientId => repo.notify(recipientId, 'message-received', 'New message', input.text.trim() || 'A secure attachment was shared with you.', 'communication-conversation', conversation.recordKey)));
      return res.status(201).json({ message, deliveryStatus: 'sent' });
    } catch (error) { if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid message' }); throw error; }
  });
  app.post('/api/messaging/conversations/:key/read', async (req, res) => {
    const conversation = await getConversation(String(req.params.key), req.user!.id); if (!conversation) return hidden(res);
    const readAt = new Date().toISOString(); const next = { ...(conversation.payload.readAt as Record<string,string> ?? {}), [req.user!.id]: readAt };
    await repo.putRecord(conversationModule, conversation.recordKey, { ...conversation.payload, readAt: next }, req.user!.id, conversation.version);
    return res.json({ readAt });
  });
  app.get('/api/messaging/conversations/:key/attachments', async (req, res) => {
    const conversation = await getConversation(String(req.params.key), req.user!.id); if (!conversation) return hidden(res);
    const files = await repo.listAttachments('conversation', conversation.recordKey, 'communication-conversation');
    return res.json({ attachments: files.map(({ id, fileName, contentType, byteSize, contentHash, uploadedBy, createdAt }) => ({ id, fileName, contentType, byteSize, contentHash, uploadedBy, createdAt, downloadUrl: `/api/attachments/${id}/download` })) });
  });
  app.post('/api/messaging/conversations/:key/attachments', async (req: Request, res: Response, next) => {
    try { const conversation = await getConversation(String(req.params.key), req.user!.id); if (!conversation) return hidden(res); next(); } catch (e) { next(e); }
  }, parser, async (req, res) => {
    const conversation = await getConversation(String(req.params.key), req.user!.id); if (!conversation) return hidden(res);
    try {
      if (!req.file) return res.status(400).json({ error: 'A single file field named file is required' });
      const idem = z.string().uuid().safeParse(req.header('Idempotency-Key')); if (!idem.success) return res.status(400).json({ error: 'A valid UUID Idempotency-Key header is required' });
      const checked = validateAttachment(req.file);
      const file = await repo.createAttachment({ resourceType: 'conversation', resourceKey: conversation.recordKey, resourceQualifier: 'communication-conversation', ...checked, content: req.file.buffer, uploadedBy: req.user!.id, idempotencyKey: idem.data });
      await repo.audit(req.user!.id, 'conversation-attachment-uploaded', 'conversation-attachment', file.id, file.contentHash);
      return res.status(201).json({ attachment: { id: file.id, fileName: file.fileName, contentType: file.contentType, byteSize: file.byteSize, contentHash: file.contentHash, downloadUrl: `/api/attachments/${file.id}/download` } });
    } catch (e) { if (e instanceof Error && ['INVALID_ATTACHMENT_SIZE','INVALID_ATTACHMENT_TYPE','INVALID_ATTACHMENT_CONTENT'].includes(e.message)) return res.status(400).json({ error: e.message }); if (typeof e === 'object' && e && 'code' in e && (e as {code:string}).code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Attachment exceeds 10 MiB' }); return res.status(400).json({ error: 'Attachment upload failed' }); }
  });
}
