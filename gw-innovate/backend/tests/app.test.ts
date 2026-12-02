import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { Person, TestRepository } from '../src/repository.js';

let repo: TestRepository;
let app: ReturnType<typeof createApp>;
const people: Person[] = [
  { id: 'p-first', email: 'first@gw.test', name: 'First Dean', passwordHash: '', roles: ['first_dean'], approvalLevel: 3, active: true },
  { id: 'p-second', email: 'second@gw.test', name: 'Second Leader', passwordHash: '', roles: ['second_leader'], approvalLevel: 2, active: true },
  { id: 'p-third', email: 'third@gw.test', name: 'Third Dean', passwordHash: '', roles: ['third_dean'], approvalLevel: 1, active: true },
  { id: 'p-teacher', email: 'teacher@gw.test', name: 'Teacher', passwordHash: '', roles: ['teacher'], approvalLevel: 0, active: true }
];
async function token(email: string) { const login = await request(app).post('/auth/login').send({ email, password: 'password-123' }); return login.body.accessToken as string; }

beforeEach(async () => { repo = new TestRepository(); for (const person of people) repo.people.set(person.id, { ...person, passwordHash: await hashPassword('password-123') }); app = createApp(repo); });

describe('GW INNOVATE persistent institutional API', () => {
  it('rejects the development header and requires a signed bearer token', async () => { expect((await request(app).get('/api/systems').set('x-gw-user', 'p-first')).status).toBe(401); expect((await request(app).get('/api/systems')).status).toBe(401); });
  it('authenticates users and persists records through the repository', async () => { const accessToken = await token('teacher@gw.test'); const create = await request(app).post('/api/modules/student-and-teacher-network/records').set('authorization', `Bearer ${accessToken}`).send({ key: 'teacher-001', payload: { subject: 'Mentoring', status: 'open' } }); expect(create.status).toBe(201); expect((await request(app).get('/api/modules/student-and-teacher-network/records').set('authorization', `Bearer ${accessToken}`)).body.records).toHaveLength(1); });
  it('enforces dean boundaries in the 12-stage procurement workflow', async () => { const third = await token('third@gw.test'); const second = await token('second@gw.test'); const first = await token('first@gw.test'); const created = await request(app).post('/api/procurement/requisitions').set('authorization', `Bearer ${third}`).send({ key: 'req-001', title: 'Lab equipment', amount: 1200 }); expect(created.status).toBe(201); const denied = await request(app).patch('/api/procurement/requisitions/req-001/stage').set('authorization', `Bearer ${first}`).send({ stage: 'specification', expectedVersion: 1 }); expect(denied.status).toBe(403); const spec = await request(app).patch('/api/procurement/requisitions/req-001/stage').set('authorization', `Bearer ${third}`).send({ stage: 'specification', expectedVersion: 1 }); expect(spec.status).toBe(200); const budget = await request(app).patch('/api/procurement/requisitions/req-001/stage').set('authorization', `Bearer ${third}`).send({ stage: 'budget-check', expectedVersion: 2 }); expect(budget.status).toBe(200); const approval3 = await request(app).patch('/api/procurement/requisitions/req-001/stage').set('authorization', `Bearer ${third}`).send({ stage: 'approval-3', expectedVersion: 3 }); expect(approval3.status).toBe(200); const approval2 = await request(app).patch('/api/procurement/requisitions/req-001/stage').set('authorization', `Bearer ${second}`).send({ stage: 'approval-2', expectedVersion: 4 }); expect(approval2.status).toBe(200); const approval1 = await request(app).patch('/api/procurement/requisitions/req-001/stage').set('authorization', `Bearer ${first}`).send({ stage: 'approval-1', expectedVersion: 5 }); expect(approval1.status).toBe(200); });
  it('creates immutable audit evidence for workflow changes', async () => { const third = await token('third@gw.test'); await request(app).post('/api/procurement/requisitions').set('authorization', `Bearer ${third}`).send({ key: 'req-002', title: 'Research materials', amount: 80 }); const audits = await request(app).get('/api/audit').set('authorization', `Bearer ${third}`); expect(audits.status).toBe(200); expect(audits.body.audits[0].evidenceHash).toBeTruthy(); });
});
