import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { Person, TestRepository } from '../src/repository.js';

let repo: TestRepository;
let app: ReturnType<typeof createApp>;
const people: Person[] = [
  { id: 'p-first', email: 'first@gw.test', name: 'First Dean', passwordHash: '', roles: ['first_dean'], approvalLevel: 3, active: true, department: 'Institution' },
  { id: 'p-second', email: 'second@gw.test', name: 'Second Leader', passwordHash: '', roles: ['second_leader'], approvalLevel: 2, active: true, department: 'Finance' },
  { id: 'p-third', email: 'third@gw.test', name: 'Third Dean', passwordHash: '', roles: ['third_dean'], approvalLevel: 1, active: true, department: 'Technology' },
  { id: 'p-student', email: 'student@gw.test', name: 'Student', passwordHash: '', roles: ['student'], approvalLevel: 0, active: true }
];
async function token(email: string) { return (await request(app).post('/auth/login').send({ email, password: 'password-123' })).body.accessToken as string; }

beforeEach(async () => { repo = new TestRepository(); for (const person of people) repo.people.set(person.id, { ...person, passwordHash: await hashPassword('password-123') }); app = createApp(repo); });

describe('Phase 2 institutional workflows', () => {
  it('enforces leadership access and marks 1999-2007 ISO records for confirmation', async () => {
    const first = `Bearer ${await token('first@gw.test')}`;
    const student = `Bearer ${await token('student@gw.test')}`;
    expect((await request(app).get('/api/leadership/dashboard').set('authorization', student)).status).toBe(403);
    const created = await request(app).post('/api/iso/records').set('authorization', first).send({ key: 'iso-historical-2001', kind: 'audit', title: 'Historical audit record', description: 'Institution supplied historical record awaiting confirmation.', department: 'Institution', referenceDate: '2001-05-20' });
    expect(created.status).toBe(201); expect(created.body.record.payload.confirmationRequired).toBe(true); expect(created.body.record.payload.confirmationLabel).toContain('INSTITUTIONAL CONFIRMATION REQUIRED');
    expect(repo.audits.some(audit => audit.action === 'iso-record-created')).toBe(true);
  });

  it('requires sequential construction stages and writes audit evidence', async () => {
    const third = `Bearer ${await token('third@gw.test')}`;
    const created = await request(app).post('/api/construction/projects').set('authorization', third).send({ key: 'repair-001', title: 'Science block repair', type: 'building-repair', department: 'Technology', budgetAmount: 25000, currency: 'ETB', materials: ['Roofing sheets'], contractor: 'Institution-confirmed contractor' });
    expect(created.status).toBe(201); expect(created.body.project.payload.stage).toBe('planned');
    const skipped = await request(app).patch('/api/construction/projects/repair-001/stage').set('authorization', third).send({ stage: 'inspection', expectedVersion: 1 });
    expect(skipped.status).toBe(409);
    const procurement = await request(app).patch('/api/construction/projects/repair-001/stage').set('authorization', third).send({ stage: 'procurement', expectedVersion: 1 });
    expect(procurement.status).toBe(200); expect(procurement.body.project.payload.stage).toBe('procurement');
    expect(repo.audits.some(audit => audit.action === 'construction-stage-planned-to-procurement')).toBe(true);
  });

  it('supports paginated role-scoped team search', async () => {
    const first = `Bearer ${await token('first@gw.test')}`;
    const response = await request(app).get('/api/leadership/team?role=third_dean&page=1&pageSize=1').set('authorization', first);
    expect(response.status).toBe(200); expect(response.body.total).toBe(1); expect(response.body.members[0].name).toBe('Third Dean'); expect(response.body.members[0].passwordHash).toBeUndefined();
  });
});
