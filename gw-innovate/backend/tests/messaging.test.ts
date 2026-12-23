import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { Person, TestRepository } from '../src/repository.js';

let repo: TestRepository; let app: ReturnType<typeof createApp>;
const people: Person[] = [
 {id:'m-student',email:'m-student@gw.test',name:'Student',passwordHash:'',roles:['student'],approvalLevel:0,active:true,department:'Technology'},
 {id:'m-teacher',email:'m-teacher@gw.test',name:'Teacher',passwordHash:'',roles:['teacher'],approvalLevel:0,active:true,department:'Technology'},
 {id:'m-outsider',email:'m-outsider@gw.test',name:'Outsider',passwordHash:'',roles:['student'],approvalLevel:0,active:true,department:'Registrar'}
];
async function auth(email:string){return `Bearer ${(await request(app).post('/auth/login').send({email,password:'password-123'})).body.accessToken}`;}
beforeEach(async()=>{repo=new TestRepository();for(const p of people)repo.people.set(p.id,{...p,passwordHash:await hashPassword('password-123')});app=createApp(repo);});
describe('persistent messaging',()=>{
 it('fails closed for arbitrary direct recipients and lists only participating conversations',async()=>{
  const student=await auth('m-student@gw.test'),outsider=await auth('m-outsider@gw.test');
  const studentConversation=await request(app).post('/api/messaging/conversations').set('authorization',student).send({type:'direct',participantIds:['m-teacher']});
  const outsiderConversation=await request(app).post('/api/messaging/conversations').set('authorization',outsider).send({type:'direct',participantIds:['m-teacher']});
  expect(studentConversation.status).toBe(403);expect(studentConversation.body.error).toContain('[INSTITUTIONAL CONFIRMATION REQUIRED]');expect(outsiderConversation.status).toBe(403);expect(outsiderConversation.body.error).toContain('[INSTITUTIONAL CONFIRMATION REQUIRED]');
  const systems=await request(app).get('/api/systems').set('authorization',student);
  expect(systems.body.systems.map((system:{slug:string})=>system.slug)).not.toContain('project-accountability');
  const listed=await request(app).get('/api/messaging/conversations').set('authorization',student);
  expect(listed.status).toBe(200);expect(listed.body.conversations).toEqual([]);expect(listed.body.directMessagingRule).toContain('[INSTITUTIONAL CONFIRMATION REQUIRED]');
 });
 it('denies and audits a student nonparticipant, then persists text messages for participants',async()=>{
  const student=await auth('m-student@gw.test'), teacher=await auth('m-teacher@gw.test'), outsider=await auth('m-outsider@gw.test');
  const made=await request(app).post('/api/messaging/conversations').set('authorization',student).send({type:'department',department:'Technology'});expect(made.status).toBe(201);const key=made.body.conversation.recordKey;
  expect((await request(app).get(`/api/messaging/conversations/${key}/messages`).set('authorization',outsider)).status).toBe(404);
  expect(repo.audits.some(audit=>audit.actorId==='m-outsider'&&audit.action==='conversation-access-denied'&&audit.entityId===key)).toBe(true);
  const sent=await request(app).post(`/api/messaging/conversations/${key}/messages`).set('authorization',student).send({text:'Persisted chat message'});expect(sent.status).toBe(201);expect(sent.body.deliveryStatus).toBe('sent');
  const history=await request(app).get(`/api/messaging/conversations/${key}/messages?q=persisted`).set('authorization',teacher);expect(history.status).toBe(200);expect(history.body.messages).toHaveLength(1);expect(history.body.messages[0].payload.text).toBe('Persisted chat message');
  expect((await request(app).post(`/api/messaging/conversations/${key}/read`).set('authorization',teacher).send({})).status).toBe(200);const receipt=await request(app).get(`/api/messaging/conversations/${key}/messages`).set('authorization',student);expect(receipt.body.messages[0].readBy).toContain('m-teacher');
 });
 it('persists an idempotent message once and enforces participant-only access',async()=>{
  const student=await auth('m-student@gw.test'),teacher=await auth('m-teacher@gw.test');
  const made=await request(app).post('/api/messaging/conversations').set('authorization',student).send({type:'department',department:'Technology'});const key=made.body.conversation.recordKey;
  const idem='a1234567-1234-4234-8234-123456789abc';
  const first=await request(app).post(`/api/messaging/conversations/${key}/messages`).set('authorization',student).set('Idempotency-Key',idem).send({text:'one durable row'});
  const replay=await request(app).post(`/api/messaging/conversations/${key}/messages`).set('authorization',student).set('Idempotency-Key',idem).send({text:'one durable row'});
  expect(first.status).toBe(201);expect(replay.status).toBe(200);expect(replay.body.idempotentReplay).toBe(true);
  const persisted=[...repo.records.values()].filter(row=>row.module==='communication-message'&&row.payload.conversationKey===key);
  expect(persisted).toHaveLength(1);expect(persisted[0].payload.idempotencyKey).toBe(idem);
  expect((await request(app).get(`/api/messaging/conversations/${key}/messages`).set('authorization',teacher)).body.messages).toHaveLength(1);
 });
 it('validates attachment content and protects an uploaded attachment from outsiders',async()=>{
  const student=await auth('m-student@gw.test'),teacher=await auth('m-teacher@gw.test'),outsider=await auth('m-outsider@gw.test');
  const made=await request(app).post('/api/messaging/conversations').set('authorization',student).send({type:'department',department:'Technology'});const key=made.body.conversation.recordKey;
  const invalid=await request(app).post(`/api/messaging/conversations/${key}/attachments`).set('authorization',student).set('Idempotency-Key','11111111-1111-4111-8111-111111111111').attach('file',Buffer.from('not pdf'),'bad.pdf');expect(invalid.status).toBe(400);
  const good=await request(app).post(`/api/messaging/conversations/${key}/attachments`).set('authorization',student).set('Idempotency-Key','22222222-2222-4222-8222-222222222222').attach('file',Buffer.from('%PDF-1.4\nGW chat fixture'),{filename:'chat.pdf',contentType:'application/pdf'});expect(good.status).toBe(201);
  const attachedMessage=await request(app).post(`/api/messaging/conversations/${key}/messages`).set('authorization',student).send({text:'See attached file',attachmentIds:[good.body.attachment.id]});expect(attachedMessage.status).toBe(201);expect(attachedMessage.body.message.payload.attachmentIds).toEqual([good.body.attachment.id]);
  expect((await request(app).get(`/api/attachments/${good.body.attachment.id}/download`).set('authorization',outsider)).status).toBe(404);
  expect((await request(app).get(`/api/attachments/${good.body.attachment.id}/download`).set('authorization',teacher)).status).toBe(200);
 });
 it('returns unread Inbox metadata, notifies participants, and records read receipts per message',async()=>{
  const student=await auth('m-student@gw.test'),teacher=await auth('m-teacher@gw.test'),outsider=await auth('m-outsider@gw.test');
  const made=await request(app).post('/api/messaging/conversations').set('authorization',student).send({type:'department',department:'Technology'});expect(made.status).toBe(201);const key=made.body.conversation.recordKey;
  const sent=await request(app).post(`/api/messaging/conversations/${key}/messages`).set('authorization',student).send({text:'Unread department update'});expect(sent.status).toBe(201);
  const inbox=await request(app).get('/api/messaging/conversations').set('authorization',teacher);expect(inbox.status).toBe(200);expect(inbox.body.conversations[0].unreadCount).toBe(1);expect(inbox.body.conversations[0].lastMessagePreview).toBe('Unread department update');
  expect(repo.notifications.some(notification=>notification.recipientId==='m-teacher'&&notification.kind==='message-received'&&notification.entityId===key)).toBe(true);
  const denied=await request(app).get(`/api/messaging/conversations/${key}/messages`).set('authorization',outsider);expect(denied.status).toBe(404);
  expect((await request(app).post(`/api/messaging/conversations/${key}/read`).set('authorization',teacher).send({})).status).toBe(200);
  const read=await request(app).get('/api/messaging/conversations').set('authorization',teacher);expect(read.body.conversations[0].unreadCount).toBe(0);
  const history=await request(app).get(`/api/messaging/conversations/${key}/messages`).set('authorization',student);expect(history.body.messages[0].readBy).toContain('m-teacher');
 });
});
