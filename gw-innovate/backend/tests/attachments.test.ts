import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { Person, TestRepository } from '../src/repository.js';

let repo: TestRepository;
let app: ReturnType<typeof createApp>;
const people: Person[] = [
  { id: 'p-teacher', email: 'teacher@gw.test', name: 'Teacher', passwordHash: '', roles: ['teacher'], approvalLevel: 0, active: true },
  { id: 'p-student', email: 'student@gw.test', name: 'Student', passwordHash: '', roles: ['student'], approvalLevel: 0, active: true },
  { id: 'p-student-other', email: 'student-other@gw.test', name: 'Other Student', passwordHash: '', roles: ['student'], approvalLevel: 0, active: true },
  { id: 'p-finance', email: 'finance@gw.test', name: 'Finance', passwordHash: '', roles: ['finance'], approvalLevel: 0, active: true },
  { id: 'p-dean', email: 'dean@gw.test', name: 'Dean', passwordHash: '', roles: ['first_dean'], approvalLevel: 0, active: true },
  { id: 'p-teacher-other', email: 'teacher-other@gw.test', name: 'Other Teacher', passwordHash: '', roles: ['teacher'], approvalLevel: 0, active: true }
];
const retryKey = '22222222-2222-4222-8222-222222222222';
async function bearer(email: string) { return `Bearer ${(await request(app).post('/auth/login').send({ email, password: 'password-123' })).body.accessToken}`; }
const upload = (path: string, auth: string, body: Buffer, filename: string, contentType: string, key = retryKey) => request(app).post(path).set('authorization', auth).set('Idempotency-Key', key).attach('file', body, { filename, contentType });

beforeEach(async () => {
  repo = new TestRepository();
  for (const person of people) repo.people.set(person.id, { ...person, passwordHash: await hashPassword('password-123') });
  await repo.putRecord('project-accountability-project', 'upload-project', { title: 'Fixture project', ownerId: 'p-teacher' }, 'p-teacher');
  app = createApp(repo);
});

describe('authenticated persistent attachments', () => {
  it('stores metadata and bytes against an existing project record, lists after reopening, and downloads only for an authorized role', async () => {
    const teacher = await bearer('teacher@gw.test');
    const pdf = Buffer.from('%PDF-1.7\nproject evidence\n%%EOF');
    const created = await upload('/api/attachments/records/project-accountability-project/upload-project', teacher, pdf, 'progress-evidence.pdf', 'application/pdf');
    expect(created.status, created.body.error).toBe(201);
    expect(created.body.attachment).toMatchObject({ fileName: 'progress-evidence.pdf', contentType: 'application/pdf', byteSize: pdf.length, uploadedBy: 'p-teacher' });
    expect(repo.attachments.size).toBe(1);
    const reopened = await request(app).get('/api/attachments/records/project-accountability-project/upload-project').set('authorization', teacher);
    expect(reopened.status).toBe(200);
    expect(reopened.body.attachments).toHaveLength(1);
    const downloaded = await request(app).get(reopened.body.attachments[0].downloadUrl).set('authorization', teacher);
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers['content-type']).toContain('application/pdf');
    expect(downloaded.body).toEqual(pdf);
    const student = await bearer('student@gw.test');
    expect((await request(app).get('/api/attachments/records/project-accountability-project/upload-project').set('authorization', student)).status).toBe(404);
    expect((await request(app).get(reopened.body.attachments[0].downloadUrl).set('authorization', student)).status).toBe(404);
  });

  it('allows the student owner to upload project files but conceals them from another student', async () => {
    await repo.putRecord('project-accountability-project', 'student-owned-project', { title: 'Student project', ownerId: 'p-student' }, 'p-student');
    const student = await bearer('student@gw.test');
    const otherStudent = await bearer('student-other@gw.test');
    const response = await upload('/api/attachments/records/project-accountability-project/student-owned-project', student, Buffer.from('%PDF-1.7\nowned project'), 'project.pdf', 'application/pdf', '77777777-7777-4777-8777-777777777777');
    expect(response.status).toBe(201);
    expect(response.body.attachment.uploadedBy).toBe('p-student');
    expect((await request(app).get('/api/attachments/records/project-accountability-project/student-owned-project').set('authorization', otherStudent)).status).toBe(404);
  });

  it('limits material-request attachments to the requester and authorized approvers', async () => {
    await repo.putRecord('material-request', 'owned-material-request', { requesterId: 'p-student', status: 'pending' }, 'p-student');
    const student = await bearer('student@gw.test');
    const otherStudent = await bearer('student-other@gw.test');
    const response = await upload('/api/attachments/records/material-request/owned-material-request', student, Buffer.from('%PDF-1.7\nmaterial specs'), 'specification.pdf', 'application/pdf', '88888888-8888-4888-8888-888888888888');
    expect(response.status).toBe(201);
    expect((await request(app).get('/api/attachments/records/material-request/owned-material-request').set('authorization', otherStudent)).status).toBe(404);
  });

  it('applies existing leadership and owner rules to ISO and construction record attachments', async () => {
    await repo.putRecord('iso-quality', 'iso-controlled-doc', { title: 'Quality policy' }, 'p-dean');
    await repo.putRecord('construction-project', 'owned-construction', { title: 'Workshop repair', ownerId: 'p-teacher' }, 'p-teacher');
    const dean = await bearer('dean@gw.test');
    const teacher = await bearer('teacher@gw.test');
    const otherTeacher = await bearer('teacher-other@gw.test');
    const student = await bearer('student@gw.test');
    expect((await upload('/api/attachments/records/iso-quality/iso-controlled-doc', dean, Buffer.from('%PDF-1.7\npolicy'), 'policy.pdf', 'application/pdf', '99999999-9999-4999-8999-999999999999')).status).toBe(201);
    expect((await request(app).get('/api/attachments/records/iso-quality/iso-controlled-doc').set('authorization', student)).status).toBe(403);
    expect((await upload('/api/attachments/records/construction-project/owned-construction', teacher, Buffer.from('%PDF-1.7\nplans'), 'plans.pdf', 'application/pdf', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).status).toBe(201);
    expect((await request(app).get('/api/attachments/records/construction-project/owned-construction').set('authorization', otherTeacher)).status).toBe(404);
  });

  it('requires bearer authentication before parsing and accepting an upload', async () => {
    const response = await upload('/api/attachments/records/project-accountability-project/upload-project', '', Buffer.from('%PDF-1.7\n'), 'evidence.pdf', 'application/pdf');
    expect(response.status).toBe(401);
    expect(repo.attachments.size).toBe(0);
  });

  it('blocks listing and upload for idea attachments until malware scanning is approved', async () => {
    const student = await bearer('student@gw.test');
    await repo.createDomainCase({ systemSlug: 'innovation-incubation', caseKey: 'idea-scan-gated', title: 'Scan-gated idea', data: {}, ownerId: 'p-student' });
    const path = '/api/attachments/cases/innovation-incubation/idea-scan-gated';
    const listed = await request(app).get(path).set('authorization', student);
    expect(listed.status).toBe(409); expect(listed.body.error).toMatch(/malware scanning/i);
    const uploaded = await upload(path, student, Buffer.from('%PDF-1.7\nidea'), 'idea.pdf', 'application/pdf', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    expect(uploaded.status).toBe(409); expect(repo.attachments.size).toBe(0);
    const seeded = await repo.createAttachment({ resourceType: 'case', resourceKey: 'idea-scan-gated', resourceQualifier: 'innovation-incubation', fileName: 'held.pdf', contentType: 'application/pdf', byteSize: 12, contentHash: 'held-content-hash', uploadedBy: 'p-student', idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', content: Buffer.from('%PDF-1.7 held') });
    const downloaded = await request(app).get(`/api/attachments/${seeded.id}/download`).set('authorization', student);
    expect(downloaded.status).toBe(409); expect(downloaded.body.error).toMatch(/malware scanning/i);
  });

  it('retries idempotently without duplicate bytes and rejects using that retry key for a different payload', async () => {
    const teacher = await bearer('teacher@gw.test');
    const pdf = Buffer.from('%PDF-1.7\nretry-safe');
    const first = await upload('/api/attachments/records/project-accountability-project/upload-project', teacher, pdf, 'evidence.pdf', 'application/pdf');
    const retry = await upload('/api/attachments/records/project-accountability-project/upload-project', teacher, pdf, 'evidence.pdf', 'application/pdf');
    expect(retry.status).toBe(201);
    expect(retry.body.attachment.id).toBe(first.body.attachment.id);
    expect(repo.attachments.size).toBe(1);
    const different = await upload('/api/attachments/records/project-accountability-project/upload-project', teacher, Buffer.from('%PDF-1.7\ndifferent'), 'evidence.pdf', 'application/pdf');
    expect(different.status).toBe(409);
    expect(repo.attachments.size).toBe(1);
  });

  it('validates the allowlisted extension, content signature, and 10 MiB maximum', async () => {
    const teacher = await bearer('teacher@gw.test');
    expect((await upload('/api/attachments/records/project-accountability-project/upload-project', teacher, Buffer.from('%PDF-1.7'), 'script.exe', 'application/pdf', '33333333-3333-4333-8333-333333333333')).status).toBe(400);
    expect((await upload('/api/attachments/records/project-accountability-project/upload-project', teacher, Buffer.from('not a pdf'), 'broken.pdf', 'application/pdf', '44444444-4444-4444-8444-444444444444')).status).toBe(400);
    expect((await upload('/api/attachments/records/project-accountability-project/upload-project', teacher, Buffer.alloc(10 * 1024 * 1024 + 1, 65), 'oversize.txt', 'text/plain', '55555555-5555-4555-8555-555555555555')).status).toBe(413);
    expect(repo.attachments.size).toBe(0);
  });

  it('enforces owner visibility for protected case attachments even when a route is guessed', async () => {
    const finance = await bearer('finance@gw.test');
    const student = await bearer('student@gw.test');
    const created = await repo.createDomainCase({ systemSlug: 'finance-administration', caseKey: 'private-budget-case', title: 'Private budget evidence', data: {}, ownerId: 'p-finance' });
    const response = await upload('/api/attachments/cases/finance-administration/private-budget-case', finance, Buffer.from('%PDF-1.7\nfinance'), 'budget.pdf', 'application/pdf', '66666666-6666-4666-8666-666666666666');
    expect(response.status).toBe(201);
    const denied = await request(app).get(`/api/attachments/${response.body.attachment.id}/download`).set('authorization', student);
    expect(denied.status).toBe(403);
    expect(created.ownerId).toBe('p-finance');
  });
});
