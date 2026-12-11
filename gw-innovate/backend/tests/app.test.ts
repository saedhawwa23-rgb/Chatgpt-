import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { Person, TestRepository } from '../src/repository.js';
import { domainSystemDefinitions } from '../src/types.js';

let repo: TestRepository;
let app: ReturnType<typeof createApp>;
const people: Person[] = [
  { id: 'p-first', email: 'first@gw.test', name: 'First Dean', passwordHash: '', roles: ['first_dean'], approvalLevel: 3, active: true },
  { id: 'p-second', email: 'second@gw.test', name: 'Second Leader', passwordHash: '', roles: ['second_leader'], approvalLevel: 2, active: true },
  { id: 'p-third', email: 'third@gw.test', name: 'Third Dean', passwordHash: '', roles: ['third_dean'], approvalLevel: 1, active: true },
  { id: 'p-procurement', email: 'procurement@gw.test', name: 'Procurement Officer', passwordHash: '', roles: ['procurement'], approvalLevel: 0, active: true },
  { id: 'p-finance', email: 'finance@gw.test', name: 'Finance Officer', passwordHash: '', roles: ['finance'], approvalLevel: 0, active: true },
  { id: 'p-teacher', email: 'teacher@gw.test', name: 'Teacher', passwordHash: '', roles: ['teacher'], approvalLevel: 0, active: true, department: 'Engineering' },
  { id: 'p-teacher-other', email: 'teacher.other@gw.test', name: 'Other Teacher', passwordHash: '', roles: ['teacher'], approvalLevel: 0, active: true },
  { id: 'p-student', email: 'student@gw.test', name: 'Student', passwordHash: '', roles: ['student'], approvalLevel: 0, active: true },
  { id: 'p-admin', email: 'admin@gw.test', name: 'Test Administrator', passwordHash: '', roles: ['admin'], approvalLevel: 0, active: true },
  { id: 'p-hub-founder', email: 'hub-founder@gw.test', name: 'Hub Admin Founder', passwordHash: '', roles: ['student', 'second_leader'], approvalLevel: 2, active: true }
];
async function token(email: string) { const login = await request(app).post('/auth/login').send({ email, password: 'password-123' }); return login.body.accessToken as string; }
function dataFor(system: typeof domainSystemDefinitions[number]) { const data = Object.fromEntries(system.fields.filter(field => field.required).map(field => [field.key, field.kind === 'number' ? 12 : field.kind === 'choice' ? field.options![0] : field.kind === 'date' ? '2026-12-31' : `Test ${field.label}`])); return system.slug === 'innovation-incubation' ? { ...data, teamMembers: 'p-student', departments: 'Engineering' } : data; }
async function markFeasible(idea: { caseKey: string; id: string }, submittedBy = 'p-student') { await repo.createTechnologyReview({ ideaCaseId: idea.id, ideaKey: idea.caseKey, submittedBy }); await repo.assignTechnologyReview({ ideaKey: idea.caseKey, assignedReviewerId: 'p-teacher' }); await repo.decideTechnologyReview({ ideaKey: idea.caseKey, reviewerId: 'p-teacher', decision: 'technically_feasible', feasibilityAssessment: 'Synthetic feasible assessment.', comments: 'Synthetic test fixture approved for technical feasibility.', recommendation: 'approval', decisionReason: 'Meets test criteria.', requiredMaterials: [], requiredLaboratories: [], technicalSupport: [] }); }

beforeEach(async () => { repo = new TestRepository(); for (const person of people) repo.people.set(person.id, { ...person, passwordHash: await hashPassword('password-123') }); app = createApp(repo); });

describe('GW INNOVATE authenticated institutional API', () => {
  it('allows public student self-registration, hashes the password, and assigns only student', async () => {
    const created = await request(app).post('/auth/register/student').send({ name: 'New Student', email: 'new.student@gw.test', password: 'long-test-password-123' });
    expect(created.status, created.body.error).toBe(201); expect(created.body.user.roles).toEqual(['student']); expect(created.body.accessToken).toBeTruthy();
    const person = await repo.findPersonByEmail('new.student@gw.test'); expect(person?.passwordHash).not.toBe('long-test-password-123'); expect(person?.roles).toEqual(['student']);
    expect((await request(app).get('/api/me').set('authorization', `Bearer ${created.body.accessToken}`)).status).toBe(200);
  });
  it('validates student signup and rejects duplicate email', async () => {
    expect((await request(app).post('/auth/register/student').send({ name: 'A', email: 'bad', password: 'password-12345' })).status).toBe(400);
    expect((await request(app).post('/auth/register/student').send({ name: 'Student', email: 'student@gw.test', password: 'password-12345' })).status).toBe(409);
  });
  it('restricts staff creation to first_dean and validates the staff role catalog', async () => {
    const student = await token('student@gw.test'); const admin = await token('admin@gw.test'); const first = await token('first@gw.test');
    const data = { name: 'New Teacher', email: 'new.teacher@gw.test', password: 'temporary-password-123', roles: ['teacher'], department: 'Research' };
    expect((await request(app).post('/api/admin/users').set('authorization', `Bearer ${student}`).send(data)).status).toBe(403);
    expect((await request(app).post('/api/admin/users').set('authorization', `Bearer ${admin}`).send(data)).status).toBe(403);
    const created = await request(app).post('/api/admin/users').set('authorization', `Bearer ${first}`).send(data);
    expect(created.status, created.body.error).toBe(201); expect(created.body.roles).toEqual(['teacher']);
    expect((await repo.findPersonByEmail(data.email))?.passwordHash).not.toBe(data.password);
    const invalid = await request(app).post('/api/admin/users').set('authorization', `Bearer ${first}`).send({ ...data, email: 'bad-role@gw.test', roles: ['admin'] });
    expect(invalid.status).toBe(400);
  });
  it('rejects the development header and requires a signed bearer token', async () => { expect((await request(app).get('/api/systems').set('x-gw-user', 'p-first')).status).toBe(401); expect((await request(app).get('/api/systems')).status).toBe(401); });
  it('reads one legacy record by key with module permission checks', async () => { const accessToken = await token('teacher@gw.test'); const authorization = `Bearer ${accessToken}`; const created = await request(app).post('/api/modules/project-accountability/records').set('authorization', authorization).send({ key: 'bounded-read', payload: { synthetic: true } }); expect(created.status).toBe(201); const read = await request(app).get('/api/modules/project-accountability/records/bounded-read').set('authorization', authorization); expect(read.status).toBe(200); expect(read.body.recordKey).toBe('bounded-read'); expect((await request(app).get('/api/modules/project-accountability/records/missing').set('authorization', authorization)).status).toBe(404); expect((await request(app).get('/api/modules/finance-administration/records/bounded-read').set('authorization', authorization)).status).toBe(403); });
  it('authenticates users and preserves generic legacy record operations', async () => { const accessToken = await token('teacher@gw.test'); const create = await request(app).post('/api/modules/student-and-teacher-network/records').set('authorization', `Bearer ${accessToken}`).send({ key: 'teacher-001', payload: { subject: 'Mentoring', status: 'open' } }); expect(create.status).toBe(201); expect((await request(app).get('/api/modules/student-and-teacher-network/records').set('authorization', `Bearer ${accessToken}`)).body.records).toHaveLength(1); });
  it('uses current database roles instead of stale or downgraded JWT role claims', async () => {
    const adminToken = await token('admin@gw.test');
    repo.people.set('p-admin', { ...repo.people.get('p-admin')!, roles: ['teacher'] });
    expect((await request(app).get('/api/modules/finance-administration/records').set('authorization', `Bearer ${adminToken}`)).status).toBe(403);

    const teacherToken = await token('teacher@gw.test');
    repo.people.set('p-teacher', { ...repo.people.get('p-teacher')!, roles: [] });
    expect((await request(app).post('/api/modules/project-accountability/records').set('authorization', `Bearer ${teacherToken}`).send({ key: 'role-revoked', payload: { synthetic: true } })).status).toBe(403);
  });
  it('keeps existing project and idea CRUD permission checks operational', async () => { const accessToken = await token('teacher@gw.test'); const project = await request(app).post('/api/modules/project-accountability/records').set('authorization', `Bearer ${accessToken}`).send({ key: 'project-test-only', payload: { title: 'Synthetic project', status: 'test' } }); const idea = await request(app).post('/api/modules/innovation-and-incubation/records').set('authorization', `Bearer ${accessToken}`).send({ key: 'idea-test-only', payload: { title: 'Synthetic idea', status: 'test' } }); expect(project.status).toBe(201); expect(idea.status).toBe(201); expect((await request(app).get('/api/modules/finance-administration/records').set('authorization', `Bearer ${accessToken}`)).status).toBe(403); });
  it('requires team and department data for idea submission and exposes only owned technical-review status to students', async () => {
    const student = `Bearer ${await token('student@gw.test')}`; const otherStudent = `Bearer ${await token('hub-founder@gw.test')}`;
    const incomplete = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', student).send({ title: 'Incomplete idea', data: { problem: 'Broken irrigation', proposedSolution: 'Sensor-controlled watering', lifecycleStage: 'Idea Submission' } });
    expect(incomplete.status).toBe(201);
    const rejected = await request(app).post(`/api/systems/innovation-incubation/cases/${incomplete.body.case.caseKey}/submit`).set('authorization', student).send({ expectedVersion: 1 });
    expect(rejected.status).toBe(400); expect(rejected.body.error).toMatch(/teamMembers/);
    const complete = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', student).send({ title: 'Complete idea', data: { problem: 'Water waste', proposedSolution: 'Moisture sensor control', lifecycleStage: 'Idea Submission', teamMembers: 'p-student', departments: 'Engineering' } });
    expect(complete.status).toBe(201);
    const submitted = await request(app).post(`/api/systems/innovation-incubation/cases/${complete.body.case.caseKey}/submit`).set('authorization', student).send({ expectedVersion: 1 });
    expect(submitted.status).toBe(200);
    const dashboard = await request(app).get('/api/innovation/ideas/dashboard').set('authorization', student);
    expect(dashboard.status).toBe(200); expect(dashboard.body.ideas).toHaveLength(2); expect(dashboard.body.ideas.find((idea: { caseKey: string }) => idea.caseKey === complete.body.case.caseKey)).toMatchObject({ studentStatus: 'Under review' }); expect(dashboard.body.ideas.find((idea: { caseKey: string }) => idea.caseKey === incomplete.body.case.caseKey)).toMatchObject({ studentStatus: 'Draft' });
    expect((await request(app).get('/api/innovation/ideas/dashboard').set('authorization', otherStudent)).body.ideas).toHaveLength(0);
    expect((await request(app).get('/api/innovation/ideas/dashboard').set('authorization', `Bearer ${await token('teacher@gw.test')}`)).status).toBe(403);
    await repo.assignTechnologyReview({ ideaKey: complete.body.case.caseKey, assignedReviewerId: 'p-teacher' }); await repo.decideTechnologyReview({ ideaKey: complete.body.case.caseKey, reviewerId: 'p-teacher', decision: 'needs_revision', feasibilityAssessment: 'Needs clarification.', comments: 'Clarify the test context.', recommendation: 'revision', decisionReason: 'Test context is incomplete.', requiredMaterials: [], requiredLaboratories: [], technicalSupport: [] });
    const revised = await request(app).get('/api/innovation/ideas/dashboard').set('authorization', student);
    expect(revised.body.ideas[0].studentStatus).toBe('Revision requested');
  });
  it('rejects duplicate idea submission keys and creates one persistent submission', async () => {
    const student = `Bearer ${await token('student@gw.test')}`;
    const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', student).send({ title: 'Idempotent idea', data: { problem: 'Waste', proposedSolution: 'Sensors', lifecycleStage: 'Idea Submission', teamMembers: 'p-student', departments: 'Engineering' } });
    const payload = { expectedVersion: 1, idempotencyKey: '0f9f0d6d-8b13-4d7c-a25b-0efc2d1f8f01' };
    const first = await request(app).post(`/api/systems/innovation-incubation/cases/${idea.body.case.caseKey}/submit`).set('authorization', student).send(payload);
    const duplicate = await request(app).post(`/api/systems/innovation-incubation/cases/${idea.body.case.caseKey}/submit`).set('authorization', student).send(payload);
    expect(first.status).toBe(200); expect(duplicate.status).toBe(409); expect((await repo.listDomainCases('innovation-incubation', 'p-student')).filter(row => row.caseKey === idea.body.case.caseKey)).toHaveLength(1);
  });
  it('returns a revision to the student and increments review cycle on resubmission', async () => {
    const student = `Bearer ${await token('student@gw.test')}`; const teacher = `Bearer ${await token('teacher@gw.test')}`; const dean = `Bearer ${await token('third@gw.test')}`;
    const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', student).send({ title: 'Revision cycle idea', data: { problem: 'Waste', proposedSolution: 'Sensors', lifecycleStage: 'Idea Submission', teamMembers: 'p-student', departments: 'Engineering' } });
    const submit = await request(app).post(`/api/systems/innovation-incubation/cases/${idea.body.case.caseKey}/submit`).set('authorization', student).send({ expectedVersion: 1, idempotencyKey: 'd2c9d65f-b3d3-4486-b7f5-4c0db10d58c8' });
    await request(app).patch(`/api/technology/reviews/${idea.body.case.caseKey}/assignment`).set('authorization', dean).send({ assignedReviewerId: 'p-teacher' });
    const revision = await request(app).patch(`/api/technology/reviews/${idea.body.case.caseKey}`).set('authorization', teacher).send({ decision: 'needs_revision', feasibilityAssessment: 'Needs more evidence.', comments: 'Add test evidence.', recommendation: 'revision', decisionReason: 'The test context is incomplete.', requiredMaterials: [], requiredLaboratories: [], technicalSupport: [] });
    expect(submit.status).toBe(200); expect(revision.status).toBe(200);
    const returned = await repo.getDomainCase('innovation-incubation', idea.body.case.caseKey); expect(returned?.state).toBe('revision_requested');
    const edited = await request(app).patch(`/api/systems/innovation-incubation/cases/${idea.body.case.caseKey}`).set('authorization', student).send({ title: 'Revised idea', data: { problem: 'Waste', proposedSolution: 'Sensors v2', lifecycleStage: 'Idea Submission', teamMembers: 'p-student', departments: 'Engineering' }, expectedVersion: returned!.version });
    const resubmitted = await request(app).post(`/api/systems/innovation-incubation/cases/${idea.body.case.caseKey}/submit`).set('authorization', student).send({ expectedVersion: edited.body.case.version, idempotencyKey: '89e0b1ec-d1fd-49e5-8abc-3e6a18ff0b7b' });
    expect(edited.status).toBe(200); expect(resubmitted.status).toBe(200); expect(resubmitted.body.case.reviewCycle).toBe(1); expect(resubmitted.body.case.state).toBe('submitted');
  });
  it('audits an explicit technical rejection and denies student technical decisions', async () => {
    const student = `Bearer ${await token('student@gw.test')}`; const teacher = `Bearer ${await token('teacher@gw.test')}`; const dean = `Bearer ${await token('third@gw.test')}`;
    const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', student).send({ title: 'Rejected idea', data: { problem: 'Waste', proposedSolution: 'Sensors', lifecycleStage: 'Idea Submission', teamMembers: 'p-student', departments: 'Engineering' } });
    await request(app).post(`/api/systems/innovation-incubation/cases/${idea.body.case.caseKey}/submit`).set('authorization', student).send({ expectedVersion: 1, idempotencyKey: 'e3e1dc92-76bf-4254-aa00-d7fbf77f857e' });
    await request(app).patch(`/api/technology/reviews/${idea.body.case.caseKey}/assignment`).set('authorization', dean).send({ assignedReviewerId: 'p-teacher' });
    const denied = await request(app).patch(`/api/technology/reviews/${idea.body.case.caseKey}`).set('authorization', student).send({ decision: 'technically_rejected', feasibilityAssessment: 'No.', comments: 'No.', recommendation: 'rejection', decisionReason: 'Insufficient technical basis.', requiredMaterials: [], requiredLaboratories: [], technicalSupport: [] });
    expect(denied.status).toBe(403);
    const reviewed = await request(app).patch(`/api/technology/reviews/${idea.body.case.caseKey}`).set('authorization', teacher).send({ decision: 'technically_rejected', feasibilityAssessment: 'Not feasible.', comments: 'The proposed design cannot be supported by available controls.', recommendation: 'rejection', decisionReason: 'The design lacks a viable safety and test path.', requiredMaterials: [], requiredLaboratories: [], technicalSupport: [] });
    expect(reviewed.status).toBe(200); expect((await repo.getDomainCase('innovation-incubation', idea.body.case.caseKey))?.state).toBe('technically_rejected'); expect(repo.audits.filter(audit => audit.action === 'technology-review-decided' && audit.entityId === reviewed.body.review.id)).toHaveLength(1);
    const invalid = await request(app).patch(`/api/technology/reviews/${idea.body.case.caseKey}`).set('authorization', teacher).send({ decision: 'technically_rejected', feasibilityAssessment: 'Repeat.', comments: 'Repeat.', recommendation: 'rejection', decisionReason: 'Repeat decision.', requiredMaterials: [], requiredLaboratories: [], technicalSupport: [] });
    expect(invalid.status).toBe(409);
  });
  it('submits a department request linked to a project activity and places it in the Procurement queue', async () => {
    await repo.putRecord('project-accountability-project', 'phase-g-project', { projectKey: 'phase-g-project', title: 'Campus sensor pilot', ownerId: 'p-teacher', department: 'Engineering', activities: [{ key: 'sensor-install', title: 'Install sensors' }] }, 'p-teacher');
    const teacher = `Bearer ${await token('teacher@gw.test')}`;
    const submitted = await request(app).post('/api/department-requests').set('authorization', teacher).send({
      key: 'department-request-g1', requestType: 'equipment', title: 'Environmental sensor kits', projectKey: 'phase-g-project', activityKey: 'sensor-install', activityTitle: 'Install sensors',
      items: [{ name: 'Sensor kit', specification: 'Outdoor-rated temperature and humidity sensor with data logging', quantity: 3, unit: 'kits' }],
      justification: 'Three sensor kits are needed to complete the approved outdoor monitoring activity.', requiredAt: '2027-02-15', estimatedAmount: 750, currency: 'USD',
    });
    expect(submitted.status, submitted.body.error).toBe(201);
    const queue = await request(app).get('/api/procurement/requisitions').set('authorization', teacher);
    expect(queue.status).toBe(200);
    expect(queue.body.records.some((row: { recordKey: string; departmentRequestKey?: string }) => row.recordKey === 'department-department-request-g1' && row.departmentRequestKey === 'department-request-g1')).toBe(true);
    expect((await request(app).get('/api/department-requests').set('authorization', teacher)).body.requests[0].payload.activityKey).toBe('sensor-install');
    expect(repo.notifications.some(note => note.kind === 'department-request-submitted' && note.recipientId === 'p-procurement')).toBe(true);
    const duplicate = await request(app).post('/api/department-requests').set('authorization', teacher).send({ key: 'department-request-g1', requestType: 'equipment', title: 'Overwrite attempt', projectKey: 'phase-g-project', activityKey: 'sensor-install', activityTitle: 'Install sensors', items: [{ name: 'Sensor kit', specification: 'Outdoor-rated temperature and humidity sensor with data logging', quantity: 3, unit: 'kits' }], justification: 'This duplicate submission must not replace the original request.', requiredAt: '2027-02-15' });
    expect(duplicate.status).toBe(409);
    const invalidDate = await request(app).post('/api/department-requests').set('authorization', teacher).send({ key: 'department-request-g-invalid', requestType: 'equipment', title: 'Invalid date request', projectKey: 'phase-g-project', activityKey: 'sensor-install', activityTitle: 'Install sensors', items: [{ name: 'Sensor kit', specification: 'Outdoor-rated temperature and humidity sensor with data logging', quantity: 3, unit: 'kits' }], justification: 'This request contains an impossible calendar date.', requiredAt: '2027-02-30' });
    expect(invalidDate.status).toBe(400);
  });
  it('records verified-supplier quotations, deadlines, delay and cancellation reasons with department updates', async () => {
    await repo.putRecord('project-accountability-project', 'phase-g-procurement-project', { projectKey: 'phase-g-procurement-project', title: 'Prototype build', ownerId: 'p-teacher', department: 'Engineering' }, 'p-teacher');
    await repo.putRecord('supplier-intelligence', 'phase-g-supplier', { key: 'phase-g-supplier', name: 'Verified Systems Ltd', verificationStatus: 'verified' }, 'p-procurement');
    const teacher = `Bearer ${await token('teacher@gw.test')}`; const procurement = `Bearer ${await token('procurement@gw.test')}`;
    const submitted = await request(app).post('/api/department-requests').set('authorization', teacher).send({ key: 'department-request-g3', requestType: 'service', title: 'Sensor installation service', projectKey: 'phase-g-procurement-project', activityKey: 'install', activityTitle: 'Install sensors', items: [{ name: 'Installation', specification: 'Install and calibrate three outdoor sensor units', quantity: 1, unit: 'service' }], justification: 'A qualified technician is needed to install and validate the field equipment.', requiredAt: '2027-03-01' });
    expect(submitted.status).toBe(201);
    const denied = await request(app).patch('/api/procurement/requisitions/department-department-request-g3/details').set('authorization', teacher).send({ expectedVersion: 1, delayReason: 'Supplier delivery delayed' });
    expect(denied.status).toBe(403);
    const details = await request(app).patch('/api/procurement/requisitions/department-department-request-g3/details').set('authorization', procurement).send({ expectedVersion: 1, responsibleOfficerId: 'p-procurement', dueAt: '2027-02-20T10:00:00.000Z', quote: { supplierId: 'phase-g-supplier', quoteReference: 'Q-G3-1', amount: 325, currency: 'USD' }, delayReason: 'Supplier delivery was rescheduled pending site access.' });
    expect(details.status).toBe(200);
    expect(details.body.record.payload).toMatchObject({ responsibleOfficerId: 'p-procurement', dueAt: '2027-02-20T10:00:00.000Z', quotes: [{ quoteReference: 'Q-G3-1', supplierName: 'Verified Systems Ltd' }] });
    expect((await request(app).get('/api/department-requests').set('authorization', teacher)).body.requests[0].payload.delayReason).toMatch(/site access/);
    expect(repo.notifications.some(note => note.kind === 'procurement-delay-recorded' && note.recipientId === 'p-teacher')).toBe(true);
    const cancelled = await request(app).patch('/api/procurement/requisitions/department-department-request-g3/details').set('authorization', procurement).send({ expectedVersion: details.body.record.version, outcome: 'cancelled', outcomeReason: 'Department cancelled the activity after its scope changed.' });
    expect(cancelled.status).toBe(200);
    expect((await request(app).get('/api/department-requests').set('authorization', teacher)).body.requests[0].payload).toMatchObject({ status: 'cancelled', outcomeReason: 'Department cancelled the activity after its scope changed.' });
  });
  it('communicates approved Phase G budgets to Procurement and departments and rejects unauthorized approvals or stage transitions', async () => {
    await repo.putRecord('project-accountability-project', 'phase-g-finance-project', { projectKey: 'phase-g-finance-project', title: 'Prototype work', ownerId: 'p-teacher', department: 'Engineering' }, 'p-teacher');
    const teacher = `Bearer ${await token('teacher@gw.test')}`; const procurement = `Bearer ${await token('procurement@gw.test')}`; const finance = `Bearer ${await token('finance@gw.test')}`; const student = `Bearer ${await token('student@gw.test')}`;
    const submitted = await request(app).post('/api/department-requests').set('authorization', teacher).send({ key: 'department-request-g2', requestType: 'material', title: 'Prototype components', projectKey: 'phase-g-finance-project', activityKey: 'build-prototype', activityTitle: 'Build prototype', items: [{ name: 'Microcontroller', specification: 'Development board with USB-C and wireless connectivity', quantity: 2, unit: 'boards' }], justification: 'Two boards are required for the paired prototype and validation workflow.', requiredAt: '2027-02-20', estimatedAmount: 400, currency: 'USD' });
    expect(submitted.status).toBe(201);
    const stageDenied = await request(app).patch('/api/procurement/requisitions/department-department-request-g2/stage').set('authorization', student).send({ stage: 'specification', specification: 'Unauthorized change', expectedVersion: 1 });
    expect(stageDenied.status).toBe(403);
    const specified = await request(app).patch('/api/procurement/requisitions/department-department-request-g2/stage').set('authorization', procurement).send({ stage: 'specification', specification: 'Microcontroller board with approved data interfaces', expectedVersion: 1 });
    expect(specified.status).toBe(200);
    expect((await request(app).get('/api/department-requests').set('authorization', teacher)).body.requests[0].payload).toMatchObject({ status: 'in-procurement', procurementStage: 'specification' });
    const budgetStage = await request(app).patch('/api/procurement/requisitions/department-department-request-g2/stage').set('authorization', finance).send({ stage: 'budget-check', budgetReference: 'PHASE-G-G2', expectedVersion: specified.body.record.version });
    expect(budgetStage.status).toBe(200);
    const budgetKey = 'procurement-department-department-request-g2';
    const budget = await request(app).get('/api/finance/budget-requests').set('authorization', finance);
    const pending = budget.body.records.find((row: { recordKey: string }) => row.recordKey === budgetKey);
    const deniedApproval = await request(app).patch(`/api/finance/budget-requests/${budgetKey}/decision`).set('authorization', student).send({ decision: 'approved', budgetAvailableAmount: 5000, committedAmount: 400, currency: 'USD', expectedVersion: pending.version });
    expect(deniedApproval.status).toBe(403);
    const approved = await request(app).patch(`/api/finance/budget-requests/${budgetKey}/decision`).set('authorization', finance).send({ decision: 'approved', budgetAvailableAmount: 5000, committedAmount: 400, currency: 'USD', approvalReference: 'FIN-G2-001', expectedVersion: pending.version });
    expect(approved.status).toBe(200);
    const procurementQueue = await request(app).get('/api/procurement/requisitions').set('authorization', procurement);
    expect(procurementQueue.body.records.find((row: { recordKey: string }) => row.recordKey === 'department-department-request-g2').budgetStatus).toBe('approved');
    const departmentView = await request(app).get('/api/department-requests').set('authorization', teacher);
    expect(departmentView.body.requests[0].payload).toMatchObject({ financeStatus: 'approved', budgetAvailableAmount: 5000, committedAmount: 400, approvedCurrency: 'USD' });
    expect(repo.notifications.some(note => note.kind === 'finance-budget-approved' && note.recipientId === 'p-procurement')).toBe(true);
    expect(repo.notifications.some(note => note.kind === 'finance-budget-approved' && note.recipientId === 'p-teacher')).toBe(true);
  });
  it('records only Finance payments within the approved available budget and commitment', async () => {
    const finance = `Bearer ${await token('finance@gw.test')}`;
    await repo.putRecord('finance-budget-request', 'phase-g-pay-budget', { key: 'phase-g-pay-budget', title: 'Approved request', amount: 250, currency: 'USD', status: 'approved', budgetAvailableAmount: 300, committedAmount: 250, paidAmount: 0 }, 'p-finance');
    const excessive = await request(app).post('/api/finance/payments').set('authorization', finance).send({ key: 'phase-g-payment-over', budgetKey: 'phase-g-pay-budget', amount: 251, currency: 'USD', purpose: 'Pay more than the approved request', paymentReference: 'PAY-G-OVER', paidAt: '2026-12-08' });
    expect(excessive.status).toBe(409);
    const paid = await request(app).post('/api/finance/payments').set('authorization', finance).send({ key: 'phase-g-payment-ok', budgetKey: 'phase-g-pay-budget', amount: 200, currency: 'USD', purpose: 'Pay the approved prototype equipment invoice', paymentReference: 'PAY-G-OK', paidAt: '2026-12-08' });
    expect(paid.status).toBe(201);
    const duplicate = await request(app).post('/api/finance/payments').set('authorization', finance).send({ key: 'phase-g-payment-ok', budgetKey: 'phase-g-pay-budget', amount: 200, currency: 'USD', purpose: 'Duplicate payment keys must not overwrite payments', paymentReference: 'PAY-G-DUPLICATE', paidAt: '2026-12-08' });
    expect(duplicate.status).toBe(409);
    expect(repo.audits.some(audit => audit.action === 'finance-payment-recorded')).toBe(true);
  });
  it('enforces strict procurement role gates and sequential stage checks', async () => { const third = await token('third@gw.test'); const first = await token('first@gw.test'); const procurement = await token('procurement@gw.test'); const created = await request(app).post('/api/procurement/requisitions').set('authorization', `Bearer ${third}`).send({ key: 'req-001', title: 'Lab equipment', justification: 'Replace unsafe laboratory equipment for the next teaching term', amount: 1200, currency: 'USD' }); expect(created.status).toBe(201); const denied = await request(app).patch('/api/procurement/requisitions/req-001/stage').set('authorization', `Bearer ${first}`).send({ stage: 'specification', expectedVersion: 1 }); expect(denied.status).toBe(403); const skipped = await request(app).patch('/api/procurement/requisitions/req-001/stage').set('authorization', `Bearer ${procurement}`).send({ stage: 'budget-check', expectedVersion: 1 }); expect(skipped.status).toBe(400); const incomplete = await request(app).patch('/api/procurement/requisitions/req-001/stage').set('authorization', `Bearer ${procurement}`).send({ stage: 'specification', expectedVersion: 1 }); expect(incomplete.status).toBe(409); });
  it('walks a procurement request through all 12 business stages and audits every transition', async () => {
    const third = await token('third@gw.test'); const procurement = await token('procurement@gw.test'); const finance = await token('finance@gw.test'); const second = await token('second@gw.test'); const first = await token('first@gw.test');
    const created = await request(app).post('/api/procurement/requisitions').set('authorization', `Bearer ${third}`).send({ key: 'req-full-001', title: 'Prototype test rig', justification: 'Build the approved prototype test rig for student innovation work', amount: 1200, currency: 'USD' }); expect(created.status).toBe(201); let version = created.body.record.version;
    const steps: Array<[string, string, Record<string, unknown>]> = [['procurement', 'specification', { specification: 'Two-channel test rig with safety enclosure' }], ['finance', 'budget-check', { budgetReference: 'BUDGET-2026-INNOVATION' }], ['third', 'approval-3', {}], ['second', 'approval-2', {}], ['first', 'approval-1', {}], ['procurement', 'tender', { tenderReference: 'TENDER-2026-001' }], ['procurement', 'evaluation', { evaluationSummary: 'Best compliant value selected by evaluation panel' }], ['procurement', 'award', { awardReference: 'AWARD-2026-001' }], ['procurement', 'purchase-order', { purchaseOrderReference: 'PO-2026-001' }], ['procurement', 'receipt', { receiptReference: 'GRN-2026-001' }], ['procurement', 'closure', {}]];
    const tokens: Record<string, string> = { third, second, first, procurement, finance };
    for (const [actor, stage, fields] of steps) { const response = await request(app).patch('/api/procurement/requisitions/req-full-001/stage').set('authorization', `Bearer ${tokens[actor]}`).send({ stage, ...fields, expectedVersion: version }); expect(response.status, `${stage}: ${response.body.error ?? ''}`).toBe(200); version = response.body.record.version; expect(response.body.record.progress.current).toBe(stage); if (stage === 'budget-check') { const budgets = await request(app).get('/api/finance/budget-requests').set('authorization', `Bearer ${finance}`); const approved = await request(app).patch('/api/finance/budget-requests/procurement-req-full-001/decision').set('authorization', `Bearer ${finance}`).send({ decision: 'approved', expectedVersion: budgets.body.records[0].version }); expect(approved.status, JSON.stringify(approved.body)).toBe(200); version = (await repo.getRecord('procurement-management', 'req-full-001'))!.version; } }
    expect(version).toBe(13); expect(repo.audits.filter(audit => audit.entity === 'procurement-requisition')).toHaveLength(13); expect(repo.audits.filter(audit => audit.action.startsWith('procurement-stage-'))).toHaveLength(11);
  });
  it('connects an Innovation Prototype Development idea to a procurement request', async () => { const student = await token('student@gw.test'); const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', `Bearer ${student}`).send({ title: 'Solar sensor idea', data: { problem: 'Energy waste', proposedSolution: 'Solar sensor network', lifecycleStage: 'Prototype Development' } }); expect(idea.status).toBe(201); const handoff = await request(app).post(`/api/innovation/ideas/${idea.body.case.caseKey}/procurement-request`).set('authorization', `Bearer ${student}`).send({ key: 'idea-procurement-001', title: 'Solar sensor prototype materials', justification: 'Materials are required to build the approved student prototype', amount: 450, currency: 'USD' }); expect(handoff.status).toBe(201); expect(handoff.body.record.sourceIdeaCaseKey).toBe(idea.body.case.caseKey); const wrongStage = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', `Bearer ${student}`).send({ title: 'Early idea', data: { problem: 'Unknown', proposedSolution: 'Explore', lifecycleStage: 'Screening' } }); expect((await request(app).post(`/api/innovation/ideas/${wrongStage.body.case.caseKey}/procurement-request`).set('authorization', `Bearer ${student}`).send({ key: 'idea-procurement-002', title: 'Should be blocked', justification: 'This should not generate a procurement request before prototype stage', amount: 10, currency: 'USD' })).status).toBe(409); });
  it('creates audit evidence for procurement creation', async () => { const third = await token('third@gw.test'); await request(app).post('/api/procurement/requisitions').set('authorization', `Bearer ${third}`).send({ key: 'req-002', title: 'Research materials', justification: 'Materials support the approved research activity', amount: 80, currency: 'USD' }); const audits = await request(app).get('/api/audit').set('authorization', `Bearer ${third}`); expect(audits.status).toBe(200); expect(audits.body.audits[0].evidenceHash).toBeTruthy(); });
  it('prevents students from approving Finance budget requests and tracks approved expenditure', async () => { const finance = await token('finance@gw.test'); const second = await token('second@gw.test'); const student = await token('student@gw.test'); const created = await request(app).post('/api/finance/budget-requests').set('authorization', `Bearer ${finance}`).send({ key: 'budget-student-denied', title: 'Student budget request', amount: 250, currency: 'USD', purpose: 'Fund materials for a supervised student activity' }); expect(created.status).toBe(201); const denied = await request(app).patch('/api/finance/budget-requests/budget-student-denied/decision').set('authorization', `Bearer ${student}`).send({ decision: 'approved', expectedVersion: created.body.record.version }); expect(denied.status).toBe(403); const approved = await request(app).patch('/api/finance/budget-requests/budget-student-denied/decision').set('authorization', `Bearer ${second}`).send({ decision: 'approved', expectedVersion: created.body.record.version }); expect(approved.status).toBe(200); const expenditure = await request(app).post('/api/finance/expenditures').set('authorization', `Bearer ${second}`).send({ key: 'expenditure-001', amount: 100, currency: 'USD', purpose: 'Purchase approved student activity materials', budgetKey: 'budget-student-denied' }); expect(expenditure.status).toBe(201); expect(repo.audits.some(audit => audit.action === 'finance-expenditure-recorded')).toBe(true); });
  it('notifies Finance at procurement budget-check and blocks procurement after budget rejection', async () => { const third = await token('third@gw.test'); const procurement = await token('procurement@gw.test'); const finance = await token('finance@gw.test'); const created = await request(app).post('/api/procurement/requisitions').set('authorization', `Bearer ${third}`).send({ key: 'req-budget-reject', title: 'Rejected budget equipment', justification: 'Equipment is needed for the planned laboratory delivery', amount: 900, currency: 'USD' }); expect(created.status).toBe(201); let version = created.body.record.version; const specification = await request(app).patch('/api/procurement/requisitions/req-budget-reject/stage').set('authorization', `Bearer ${procurement}`).send({ stage: 'specification', specification: 'Required equipment specification', expectedVersion: version }); expect(specification.status).toBe(200); version = specification.body.record.version; const budgetStage = await request(app).patch('/api/procurement/requisitions/req-budget-reject/stage').set('authorization', `Bearer ${procurement}`).send({ stage: 'budget-check', budgetReference: 'BUDGET-REJECT-001', expectedVersion: version }); expect(budgetStage.status, JSON.stringify(budgetStage.body)).toBe(200); const notifications = await request(app).get('/api/notifications').set('authorization', `Bearer ${finance}`); expect(notifications.body.notifications.some((item: { kind: string }) => item.kind === 'budget-approval-required')).toBe(true); const budget = await request(app).get('/api/finance/budget-requests').set('authorization', `Bearer ${finance}`); expect(budget.body.records).toHaveLength(1); const rejected = await request(app).patch('/api/finance/budget-requests/procurement-req-budget-reject/decision').set('authorization', `Bearer ${finance}`).send({ decision: 'rejected', reason: 'Budget allocation is unavailable', expectedVersion: budget.body.records[0].version }); expect(rejected.status, JSON.stringify(rejected.body)).toBe(200); const blocked = await request(app).patch('/api/procurement/requisitions/req-budget-reject/stage').set('authorization', `Bearer ${third}`).send({ stage: 'approval-3', expectedVersion: budgetStage.body.record.version + 1 }); expect(blocked.status).toBe(409); expect(blocked.body.error).toMatch(/rejected/i); });
  it('requires verified student evidence before completing a project task', async () => { const student = await token('student@gw.test'); const teacher = await token('teacher@gw.test'); const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', `Bearer ${student}`).send({ title: 'Accepted project idea', data: { problem: 'Water waste', proposedSolution: 'Smart irrigation', lifecycleStage: 'Pilot' } }); expect(idea.status).toBe(201); await markFeasible(idea.body.case); const accepted = await request(app).post(`/api/innovation/ideas/${idea.body.case.caseKey}/accept`).set('authorization', `Bearer ${teacher}`).send({ projectKey: 'project-evidence-001', title: 'Smart irrigation pilot', tasks: [{ taskKey: 'task-001', title: 'Build prototype', assigneeId: 'p-student', supervisorId: 'p-teacher', dueAt: '2026-12-31T00:00:00.000Z' }] }); expect(accepted.status).toBe(201); const evidenceSubmission = await request(app).post('/api/projects/project-evidence-001/tasks/task-001/evidence').set('authorization', `Bearer ${student}`).send({ evidence: { artifactUrl: 'https://example.test/prototype.pdf', summary: 'Prototype test evidence' } }); expect(evidenceSubmission.status).toBe(200); const incomplete = await request(app).post('/api/projects/project-evidence-001/tasks/task-001/complete').set('authorization', `Bearer ${student}`).send({}); expect(incomplete.status).toBe(409); expect(incomplete.body.error).toMatch(/verification/i); const verified = await request(app).post('/api/projects/project-evidence-001/tasks/task-001/verify-evidence').set('authorization', `Bearer ${teacher}`).send({}); expect(verified.status).toBe(200); const complete = await request(app).post('/api/projects/project-evidence-001/tasks/task-001/complete').set('authorization', `Bearer ${student}`).send({}); expect(complete.status).toBe(200); expect(complete.body.record.payload.status).toBe('complete'); expect(repo.audits.some(audit => audit.action === 'project-task-evidence-verified')).toBe(true); });

  it('denies supplier verification to a student and records supplier audit evidence for authorized verification', async () => { const student = await token('student@gw.test'); const procurement = await token('procurement@gw.test'); const created = await request(app).post('/api/suppliers').set('authorization', `Bearer ${procurement}`).send({ key: 'supplier-001', name: 'Verified Lab Supply', contactInfo: { email: 'sales@example.test' }, deliveryCapacity: 'Weekly delivery to campus' }); expect(created.status).toBe(201); const denied = await request(app).patch('/api/suppliers/supplier-001/verify').set('authorization', `Bearer ${student}`).send({ status: 'verified' }); expect(denied.status).toBe(403); const verified = await request(app).patch('/api/suppliers/supplier-001/verify').set('authorization', `Bearer ${procurement}`).send({ status: 'verified' }); expect(verified.status).toBe(200); expect(repo.audits.some((audit) => audit.action === 'supplier-verified')).toBe(true); });
  it('blocks procurement award when the selected supplier is unverified', async () => { const procurement = await token('procurement@gw.test'); await repo.putRecord('supplier-intelligence', 'supplier-pending', { key: 'supplier-pending', name: 'Pending Supplier', contactInfo: {}, deliveryCapacity: 'Limited', verificationStatus: 'pending' }, 'p-procurement'); await repo.putRecord('procurement-management', 'award-check-001', { key: 'award-check-001', title: 'Award test', justification: 'Synthetic award validation for Session 4', amount: 100, currency: 'USD', stage: 'evaluation', evaluationSummary: 'Evaluation complete', supplierId: 'supplier-pending' }, 'p-procurement'); const blocked = await request(app).patch('/api/procurement/requisitions/award-check-001/stage').set('authorization', `Bearer ${procurement}`).send({ stage: 'award', awardReference: 'AWARD-TEST-001', expectedVersion: 1 }); expect(blocked.status).toBe(409); expect(blocked.body.error).toMatch(/verified supplier/i); });
  it('prevents laboratory double-booking and completes book, use, and testing-record flow', async () => { const teacher = await token('teacher@gw.test'); const student = await token('student@gw.test'); const equipment = await request(app).post('/api/laboratory/equipment').set('authorization', `Bearer ${teacher}`).send({ key: 'microscope-001', equipmentName: 'Optical Microscope', location: 'Lab A', status: 'available' }); expect(equipment.status).toBe(201); const first = await request(app).post('/api/laboratory/bookings').set('authorization', `Bearer ${student}`).send({ key: 'booking-001', equipmentId: 'microscope-001', startsAt: '2026-12-10T09:00:00.000Z', endsAt: '2026-12-10T10:00:00.000Z', purpose: 'Measure prototype samples' }); expect(first.status).toBe(201); const overlap = await request(app).post('/api/laboratory/bookings').set('authorization', `Bearer ${student}`).send({ key: 'booking-002', equipmentId: 'microscope-001', startsAt: '2026-12-10T09:30:00.000Z', endsAt: '2026-12-10T11:00:00.000Z', purpose: 'Overlapping test' }); expect(overlap.status).toBe(409); const used = await request(app).patch('/api/laboratory/bookings/booking-001/use').set('authorization', `Bearer ${student}`).send({}); expect(used.status).toBe(200); const result = await request(app).post('/api/laboratory/bookings/booking-001/testing-record').set('authorization', `Bearer ${student}`).send({ outcome: 'Calibration passed and sample readings were recorded', results: { pass: true, readings: [1.2, 1.3] } }); expect(result.status).toBe(201); expect(result.body.booking.payload.status).toBe('completed'); expect(result.body.record.payload.outcome).toMatch(/Calibration passed/); expect(repo.audits.some((audit) => audit.action === 'laboratory-testing-recorded')).toBe(true); });

  it('allows only the requested teacher to decide mentorship and links accepted mentors to the innovation idea', async () => { const student = await token('student@gw.test'); const teacher = await token('teacher@gw.test'); const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', `Bearer ${student}`).send({ title: 'Mentorship idea', data: { problem: 'Energy waste', proposedSolution: 'Solar monitor', lifecycleStage: 'Prototype Development' } }); expect(idea.status).toBe(201); const created = await request(app).post('/api/mentorship/requests').set('authorization', `Bearer ${student}`).send({ key: 'mentor-001', teacherId: 'p-teacher', innovationIdeaKey: idea.body.case.caseKey, message: 'Please mentor my prototype work.' }); expect(created.status).toBe(201); const studentDecision = await request(app).patch('/api/mentorship/requests/mentor-001/decision').set('authorization', `Bearer ${student}`).send({ decision: 'accepted' }); expect(studentDecision.status).toBe(403); const accepted = await request(app).patch('/api/mentorship/requests/mentor-001/decision').set('authorization', `Bearer ${teacher}`).send({ decision: 'accepted' }); expect(accepted.status).toBe(200); expect((await repo.getRecord('innovation-idea-mentorship', idea.body.case.caseKey))?.payload.mentorId).toBe('p-teacher'); expect(repo.audits.some((audit) => audit.action === 'mentorship-request-accepted')).toBe(true); });
  it('lets the requested teacher decline a mentorship request', async () => { const student = await token('student@gw.test'); const teacher = await token('teacher@gw.test'); const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', `Bearer ${student}`).send({ title: 'Declined mentorship idea', data: { problem: 'Waste', proposedSolution: 'Sensor', lifecycleStage: 'Validation' } }); const created = await request(app).post('/api/mentorship/requests').set('authorization', `Bearer ${student}`).send({ key: 'mentor-002', teacherId: 'p-teacher', innovationIdeaKey: idea.body.case.caseKey, message: 'Please review this idea.' }); expect(created.status).toBe(201); const declined = await request(app).patch('/api/mentorship/requests/mentor-002/decision').set('authorization', `Bearer ${teacher}`).send({ decision: 'declined' }); expect(declined.status).toBe(200); expect(declined.body.request.payload.status).toBe('declined'); expect(repo.audits.some((audit) => audit.action === 'mentorship-request-declined')).toBe(true); });
  it('filters mentorship discovery by public visibility and department', async () => { const teacher = `Bearer ${await token('teacher@gw.test')}`; const student = `Bearer ${await token('student@gw.test')}`; await request(app).put('/api/network/profiles/me').set('authorization', teacher).send({ skills: ['design'], department: 'Engineering', expertise: 'Prototype design', visibility: 'public', acceptingRequests: true }); const discovered = await request(app).get('/api/mentorship/teachers?department=Engineering').set('authorization', student); expect(discovered.status).toBe(200); expect(discovered.body.teachers).toHaveLength(1); expect(discovered.body.teachers[0].teacherId).toBe('p-teacher'); });
  it('creates one active assignment and persists meetings, objectives, and progress', async () => { const student = `Bearer ${await token('student@gw.test')}`; const teacher = `Bearer ${await token('teacher@gw.test')}`; const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', student).send({ title: 'Assignment idea', data: { problem: 'Energy waste', proposedSolution: 'Solar monitor', lifecycleStage: 'Prototype Development' } }); const created = await request(app).post('/api/mentorship/requests').set('authorization', student).send({ key: 'mentor-phase-e', teacherId: 'p-teacher', innovationIdeaKey: idea.body.case.caseKey, message: 'Please mentor this prototype.' }); expect(created.status).toBe(201); expect((await request(app).patch('/api/mentorship/requests/mentor-phase-e/decision').set('authorization', teacher).send({ decision: 'accepted' })).status).toBe(200); expect((await request(app).post('/api/mentorship/assignments/mentor-phase-e/meetings').set('authorization', teacher).send({ key: 'meeting-e-1', startsAt: new Date().toISOString(), notes: 'Reviewed prototype scope.' })).status).toBe(201); expect((await request(app).post('/api/mentorship/assignments/mentor-phase-e/objectives').set('authorization', student).send({ key: 'objective-e-1', title: 'Build first sensor test' })).status).toBe(201); const progress = await request(app).patch('/api/mentorship/assignments/mentor-phase-e/progress').set('authorization', student).send({ percent: 40, summary: 'Sensor test is in progress.' }); expect(progress.status).toBe(200); expect(progress.body.assignment.payload.progressPercent).toBe(40); expect((await request(app).get('/api/mentorship/assignments').set('authorization', student)).body.assignments).toHaveLength(1); });
  it('escalates an overdue mentorship request once to the responsible leader', async () => { const first = `Bearer ${await token('first@gw.test')}`; await repo.putRecord('mentorship-request', 'overdue-e', { key: 'overdue-e', teacherId: 'p-teacher', studentId: 'p-student', innovationIdeaKey: 'idea-e', status: 'pending', dueAt: new Date(Date.now() - 3600000).toISOString(), escalationNotifiedAt: null }, 'p-student'); const run = await request(app).post('/api/escalations/run').set('authorization', first); expect(run.status).toBe(200); expect(run.body.notified).toBe(1); expect(repo.notifications.filter(n => n.kind === 'mentorship-overdue')).toHaveLength(1); const second = await request(app).post('/api/escalations/run').set('authorization', first); expect(second.body.notified).toBe(0); expect(repo.notifications.filter(n => n.kind === 'mentorship-overdue')).toHaveLength(1); });
  it('prevents a student from approving their own material request', async () => { const student = await token('student@gw.test'); await repo.putRecord('project-accountability-project', 'project-material-001', { projectKey: 'project-material-001', title: 'Student project', ownerId: 'p-student', status: 'active' }, 'p-student'); const created = await request(app).post('/api/material-requests').set('authorization', `Bearer ${student}`).send({ key: 'material-001', projectKey: 'project-material-001', materials: [{ name: 'Copper wire', quantity: 10, unit: 'kg' }], justification: 'Build the prototype circuit' }); expect(created.status).toBe(201); const denied = await request(app).patch('/api/material-requests/material-001/approve').set('authorization', `Bearer ${student}`).send({}); expect(denied.status).toBe(403); });
  it('generates a procurement request when a supervisor approves materials', async () => { const student = await token('student@gw.test'); const supervisor = await token('second@gw.test'); await repo.putRecord('project-accountability-project', 'project-material-002', { projectKey: 'project-material-002', title: 'Approved project', ownerId: 'p-student', status: 'active' }, 'p-student'); const created = await request(app).post('/api/material-requests').set('authorization', `Bearer ${student}`).send({ key: 'material-002', projectKey: 'project-material-002', materials: [{ name: 'Arduino board', quantity: 2, unit: 'boards' }], justification: 'Prototype controller hardware is required' }); expect(created.status).toBe(201); const approved = await request(app).patch('/api/material-requests/material-002/approve').set('authorization', `Bearer ${supervisor}`).send({}); expect(approved.status).toBe(200); expect(approved.body.request.payload.status).toBe('linked-to-procurement'); expect(approved.body.procurement.recordKey).toBe('material-material-002'); expect((await repo.getRecord('procurement-management', 'material-material-002'))?.payload.sourceMaterialRequestKey).toBe('material-002'); expect(repo.audits.some((audit) => audit.action === 'material-request-procurement-linked')).toBe(true); });


  it('blocks contract completion with open milestones and completes after verification', async () => { const finance = await token('finance@gw.test'); const created = await request(app).post('/api/contracts').set('authorization', `Bearer ${finance}`).send({ key: 'contract-001', title: 'Solar Partner Agreement', partnerName: 'Solar Labs', startDate: '2026-12-01', endDate: '2027-12-01', milestones: [{ key: 'deliverable-1', title: 'Deliver prototype units', dueDate: '2027-03-01' }] }); expect(created.status).toBe(201); const activated = await request(app).patch('/api/contracts/contract-001/status').set('authorization', `Bearer ${finance}`).send({ status: 'active' }); expect(activated.status).toBe(200); const blocked = await request(app).patch('/api/contracts/contract-001/status').set('authorization', `Bearer ${finance}`).send({ status: 'completed' }); expect(blocked.status).toBe(409); expect(blocked.body.error).toMatch(/milestones/i); const verified = await request(app).patch('/api/contracts/contract-001/milestones/deliverable-1/verify').set('authorization', `Bearer ${finance}`).send({}); expect(verified.status).toBe(200); const completed = await request(app).patch('/api/contracts/contract-001/status').set('authorization', `Bearer ${finance}`).send({ status: 'completed' }); expect(completed.status).toBe(200); expect(completed.body.contract.payload.status).toBe('completed'); expect(repo.audits.some(audit => audit.action === 'contract-milestone-verified')).toBe(true); });
  it('allows only authorized roles to create contracts', async () => { const student = await token('student@gw.test'); const denied = await request(app).post('/api/contracts').set('authorization', `Bearer ${student}`).send({ key: 'contract-denied', title: 'Denied Contract', partnerName: 'Partner', startDate: '2026-12-01', endDate: '2027-01-01', milestones: [{ key: 'm01', title: 'Deliver', dueDate: '2026-12-20' }] }); expect(denied.status).toBe(403); const first = await token('first@gw.test'); const allowed = await request(app).post('/api/contracts').set('authorization', `Bearer ${first}`).send({ key: 'contract-authorized', title: 'Authorized Contract', partnerName: 'Partner', startDate: '2026-12-01', endDate: '2027-01-01', milestones: [{ key: 'm01', title: 'Deliver', dueDate: '2026-12-20' }] }); expect(allowed.status).toBe(201); });
  it('creates a startup from an eligible Innovation Idea', async () => { const student = await token('student@gw.test'); const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', `Bearer ${student}`).send({ title: 'Startup-ready idea', data: { problem: 'Water waste', proposedSolution: 'Smart irrigation', lifecycleStage: 'Prototype Development' } }); expect(idea.status).toBe(201); await markFeasible(idea.body.case); const startup = await request(app).post('/api/startups').set('authorization', `Bearer ${student}`).send({ key: 'startup-001', businessName: 'Aqua Sense', innovationIdeaKey: idea.body.case.caseKey }); expect(startup.status).toBe(201); expect(startup.body.startup.payload.founderId).toBe('p-student'); expect(startup.body.startup.payload.status).toBe('idea'); expect(repo.audits.some(audit => audit.action === 'startup-created-from-innovation-idea')).toBe(true); });
  it('restricts Startup Support decisions to Hub admins', async () => { const student = await token('student@gw.test'); const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', `Bearer ${student}`).send({ title: 'Support-ready idea', data: { problem: 'Waste', proposedSolution: 'Recycling service', lifecycleStage: 'Pilot' } }); await markFeasible(idea.body.case); const startup = await request(app).post('/api/startups').set('authorization', `Bearer ${student}`).send({ key: 'startup-002', businessName: 'Renew Loop', innovationIdeaKey: idea.body.case.caseKey }); const support = await request(app).post('/api/startups/startup-002/support-requests').set('authorization', `Bearer ${student}`).send({ key: 'support-001', supportType: 'funding', amount: 1000, description: 'Prototype materials and mentorship support' }); expect(support.status).toBe(201); const studentDecision = await request(app).patch('/api/startup-support-requests/support-001/decision').set('authorization', `Bearer ${student}`).send({ decision: 'approved' }); expect(studentDecision.status).toBe(403); const admin = await token('second@gw.test'); const approved = await request(app).patch('/api/startup-support-requests/support-001/decision').set('authorization', `Bearer ${admin}`).send({ decision: 'approved', reason: 'Hub review approved' }); expect(approved.status).toBe(200); expect(approved.body.request.payload.status).toBe('approved'); });

  it('persists startups against the Innovation Idea and permits only sequential version-safe lifecycle transitions', async () => {
    const student = `Bearer ${await token('student@gw.test')}`;
    const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', student).send({ title: 'Startup lifecycle idea', data: { problem: 'Water waste', proposedSolution: 'Smart irrigation', lifecycleStage: 'Prototype Development' } });
    await markFeasible(idea.body.case);
    const created = await request(app).post('/api/startups').set('authorization', student).send({ key: 'startup-lifecycle', businessName: 'Aqua Lifecycle', innovationIdeaKey: idea.body.case.caseKey });
    expect(created.status).toBe(201); expect(created.body.startup.payload.innovationIdeaId).toBe(idea.body.case.id);
    const skipped = await request(app).patch('/api/startups/startup-lifecycle/status').set('authorization', student).send({ status: 'prototype', expectedVersion: 1 });
    expect(skipped.status).toBe(409); expect(skipped.body.error).toMatch(/Invalid startup transition/);
    const validating = await request(app).patch('/api/startups/startup-lifecycle/status').set('authorization', student).send({ status: 'validating', expectedVersion: 1 });
    expect(validating.status).toBe(200); expect(validating.body.startup.payload.status).toBe('validating');
    const stale = await request(app).patch('/api/startups/startup-lifecycle/status').set('authorization', student).send({ status: 'prototype', expectedVersion: 1 });
    expect(stale.status).toBe(409);
    const prototype = await request(app).patch('/api/startups/startup-lifecycle/status').set('authorization', student).send({ status: 'prototype', expectedVersion: 2 });
    expect(prototype.status).toBe(200);
    const launched = await request(app).patch('/api/startups/startup-lifecycle/status').set('authorization', student).send({ status: 'launched', expectedVersion: 3 });
    expect(launched.status).toBe(200); expect(launched.body.startup.version).toBe(4);
    expect((await repo.getStartup('startup-lifecycle'))?.payload.innovationIdeaId).toBe(idea.body.case.id);
  });

  it('exposes a Hub-admin-only pending support inbox and supports approved and declined decisions', async () => {
    const student = `Bearer ${await token('student@gw.test')}`;
    const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', student).send({ title: 'Decision inbox idea', data: { problem: 'Food waste', proposedSolution: 'Reuse network', lifecycleStage: 'Pilot' } });
    await markFeasible(idea.body.case);
    const startup = await request(app).post('/api/startups').set('authorization', student).send({ key: 'startup-inbox', businessName: 'Reuse Network', innovationIdeaKey: idea.body.case.caseKey });
    expect(startup.status).toBe(201);
    for (const key of ['support-inbox-approve', 'support-inbox-decline']) {
      const created = await request(app).post('/api/startups/startup-inbox/support-requests').set('authorization', student).send({ key, supportType: 'resources', description: 'Access to a supervised prototype workspace' });
      expect(created.status).toBe(201);
    }
    expect((await request(app).get('/api/startup-support-requests').set('authorization', student)).status).toBe(403);
    const admin = `Bearer ${await token('second@gw.test')}`;
    const inbox = await request(app).get('/api/startup-support-requests').set('authorization', admin);
    expect(inbox.status).toBe(200); expect(inbox.body.requests).toHaveLength(2); expect(inbox.body.requests[0].payload.startupBusinessName).toBe('Reuse Network');
    for (const [key, decision] of [['support-inbox-approve', 'approved'], ['support-inbox-decline', 'declined']] as const) {
      const response = await request(app).patch(`/api/startup-support-requests/${key}/decision`).set('authorization', admin).send({ decision, reason: `Hub review ${decision}` });
      expect(response.status, response.body.error).toBe(200); expect(response.body.request.payload.status).toBe(decision);
    }
    expect((await request(app).get('/api/startup-support-requests').set('authorization', admin)).body.requests).toHaveLength(0);
    expect(repo.audits.some(audit => audit.action === 'startup-support-request-declined')).toBe(true);
  });

  it('reaches the Startup Hub self-decision guard for a founder who also has a Hub-admin role', async () => {
    const founder = `Bearer ${await token('hub-founder@gw.test')}`;
    const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', founder).send({ title: 'Founder admin idea', data: { problem: 'Reuse waste', proposedSolution: 'Repair exchange', lifecycleStage: 'Pilot' } });
    await markFeasible(idea.body.case, 'p-hub-founder');
    const startup = await request(app).post('/api/startups').set('authorization', founder).send({ key: 'startup-self-decision', businessName: 'Repair Exchange', innovationIdeaKey: idea.body.case.caseKey });
    expect(startup.status).toBe(201);
    const created = await request(app).post('/api/startups/startup-self-decision/support-requests').set('authorization', founder).send({ key: 'support-self-decision', supportType: 'mentorship', description: 'Request direct founder mentorship support' });
    expect(created.status).toBe(201);
    const denied = await request(app).patch('/api/startup-support-requests/support-self-decision/decision').set('authorization', founder).send({ decision: 'approved' });
    expect(denied.status).toBe(403); expect(denied.body.error).toMatch(/founder cannot decide their own/i);
  });

  it('allows second_leader contract operations and rejects completing a draft contract', async () => {
    const second = `Bearer ${await token('second@gw.test')}`;
    const created = await request(app).post('/api/contracts').set('authorization', second).send({ key: 'contract-second-leader', title: 'Second Leader Agreement', partnerName: 'Innovation Partner', startDate: '2026-12-01', endDate: '2027-12-01', milestones: [{ key: 'deliverable', title: 'Deliver prototype', dueDate: '2027-03-01' }] });
    expect(created.status).toBe(201);
    const listed = await request(app).get('/api/contracts').set('authorization', second);
    expect(listed.status).toBe(200); expect(listed.body.contracts.some((row: { recordKey: string }) => row.recordKey === 'contract-second-leader')).toBe(true);
    const invalid = await request(app).patch('/api/contracts/contract-second-leader/status').set('authorization', second).send({ status: 'completed' });
    expect(invalid.status).toBe(409); expect(invalid.body.error).toMatch(/Invalid contract transition from draft to completed/);
    const activated = await request(app).patch('/api/contracts/contract-second-leader/status').set('authorization', second).send({ status: 'active' });
    expect(activated.status).toBe(200);
  });

  it('returns exactly the 15 official system names with canonical non-duplicating slugs', async () => { const accessToken = await token('admin@gw.test'); const response = await request(app).get('/api/systems').set('authorization', `Bearer ${accessToken}`); expect(response.status).toBe(200); expect(response.body.systems.map((system: { name: string }) => system.name)).toEqual(domainSystemDefinitions.map(system => system.name)); expect(response.body.systems.map((system: { slug: string }) => system.slug)).toEqual(domainSystemDefinitions.map(system => system.slug)); expect(response.body.systems.every((system: { workflowStatus: string }) => system.workflowStatus === 'configuration-required')).toBe(true); });
  it('filters the systems directory by authenticated role without returning inaccessible cards', async () => {
    const student = await request(app).get('/api/systems').set('authorization', `Bearer ${await token('student@gw.test')}`);
    expect(student.status).toBe(200);
    expect(student.body.systems.map((system: { slug: string }) => system.slug)).toEqual(['innovation-incubation', 'student-teacher-network', 'industry-opportunities', 'communication-reporting']);
    expect(student.body.systems.every((system: { available: boolean }) => system.available)).toBe(true);
    const finance = await request(app).get('/api/systems').set('authorization', `Bearer ${await token('finance@gw.test')}`);
    expect(finance.body.systems.map((system: { slug: string }) => system.slug)).toEqual(['finance-administration', 'procurement-management']);
    const procurement = await request(app).get('/api/systems').set('authorization', `Bearer ${await token('procurement@gw.test')}`);
    expect(procurement.body.systems.map((system: { slug: string }) => system.slug)).toEqual(['procurement-management', 'supplier-market-intelligence', 'project-resource-management']);
  });

  it('denies student opportunity posting and supports audited, notified, sequential student applications', async () => {
    const student = `Bearer ${await token('student@gw.test')}`;
    const teacher = `Bearer ${await token('teacher@gw.test')}`;
    const payload = { key: 'opp-session7-001', title: 'Research internship', category: 'internship', description: 'A supervised research opportunity for interested students.', deadline: '2027-06-30' };
    expect((await request(app).post('/api/opportunities').set('authorization', student).send(payload)).status).toBe(403);
    const created = await request(app).post('/api/opportunities').set('authorization', teacher).send(payload);
    expect(created.status, created.body.error).toBe(201);
    const applied = await request(app).post('/api/opportunities/opp-session7-001/applications').set('authorization', student).send({});
    expect(applied.status, applied.body.error).toBe(201);
    const key = applied.body.application.key;
    expect(applied.body.application.status).toBe('applied');
    expect((await request(app).get('/api/opportunities/applications').set('authorization', student)).body.applications).toHaveLength(1);
    expect((await request(app).patch(`/api/opportunities/applications/${key}/status`).set('authorization', student).send({ status: 'under_review' })).status).toBe(403);
    expect((await request(app).patch(`/api/opportunities/applications/${key}/status`).set('authorization', teacher).send({ status: 'accepted' })).status).toBe(409);
    const underReview = await request(app).patch(`/api/opportunities/applications/${key}/status`).set('authorization', teacher).send({ status: 'under_review' });
    expect(underReview.status).toBe(200); expect(underReview.body.application.status).toBe('under_review');
    const accepted = await request(app).patch(`/api/opportunities/applications/${key}/status`).set('authorization', teacher).send({ status: 'accepted' });
    expect(accepted.status).toBe(200); expect(accepted.body.application.status).toBe('accepted');
    expect((await request(app).patch(`/api/opportunities/applications/${key}/status`).set('authorization', teacher).send({ status: 'rejected' })).status).toBe(409);
    expect(repo.audits.filter(item => item.entity === 'opportunity').map(item => item.action)).toContain('opportunity-created');
    expect(repo.audits.filter(item => item.entity === 'opportunity-application').map(item => item.action)).toEqual(expect.arrayContaining(['opportunity-application-created', 'opportunity-application-under_review', 'opportunity-application-accepted']));
    expect(repo.notifications.some(item => item.recipientId === 'p-student' && item.kind === 'opportunity-application-status')).toBe(true);
  });

  it('limits announcement posting to dean/second leader, targets departments, and provides authorized reports', async () => {
    repo.people.set('p-student', { ...repo.people.get('p-student')!, department: 'Technology' });
    repo.people.set('p-teacher', { ...repo.people.get('p-teacher')!, department: 'Technology' });
    repo.people.set('p-finance', { ...repo.people.get('p-finance')!, department: 'Finance' });
    const student = `Bearer ${await token('student@gw.test')}`;
    const dean = `Bearer ${await token('first@gw.test')}`;
    const leader = `Bearer ${await token('second@gw.test')}`;
    expect((await request(app).post('/api/announcements').set('authorization', student).send({ title: 'Denied notice', body: 'Students may not post this announcement.', audience: 'institution' })).status).toBe(403);
    const institution = await request(app).post('/api/announcements').set('authorization', dean).send({ title: 'Institution update', body: 'The institution-wide notice is available to all departments.', audience: 'institution' });
    expect(institution.status).toBe(201);
    const department = await request(app).post('/api/announcements').set('authorization', leader).send({ title: 'Technology update', body: 'This update is addressed to the Technology department.', audience: 'department', department: 'Technology' });
    expect(department.status).toBe(201);
    const studentFeed = await request(app).get('/api/announcements').set('authorization', student);
    expect(studentFeed.body.announcements.map((row: { key: string }) => row.key)).toEqual(expect.arrayContaining([institution.body.announcement.key, department.body.announcement.key]));
    expect(repo.notifications.some(item => item.recipientId === 'p-student' && item.kind === 'announcement-posted')).toBe(true);
    expect(repo.notifications.some(item => item.recipientId === 'p-finance' && item.entityId === department.body.announcement.key)).toBe(false);
    await repo.putRecord('project-accountability-project', 'report-project-001', { title: 'Reportable project', status: 'active', ownerId: 'p-student' }, 'p-teacher');
    const report = await request(app).get('/api/reports/project/report-project-001').set('authorization', student);
    expect(report.status).toBe(200); expect(report.body.report.summary.title).toBe('Reportable project');
  });

  it('returns accurate analytics counts from inserted repository fixtures and all 15 system rows', async () => {
    const dean = `Bearer ${await token('first@gw.test')}`;
    const student = `Bearer ${await token('student@gw.test')}`;
    const now = new Date();
    const currentMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 2, 12)).toISOString();
    const previousMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 12)).toISOString();
    await repo.putRecord('project-accountability-project', 'analytics-project-active-1', { status: 'active' }, 'p-teacher');
    await repo.putRecord('project-accountability-project', 'analytics-project-active-2', { status: 'active' }, 'p-teacher');
    await repo.putRecord('project-accountability-project', 'analytics-project-complete', { status: 'complete' }, 'p-teacher');
    await repo.putRecord('procurement-management', 'analytics-procurement-1', { stage: 'request' }, 'p-procurement');
    await repo.putRecord('procurement-management', 'analytics-procurement-2', { stage: 'budget-check' }, 'p-procurement');
    await repo.putRecord('procurement-management', 'analytics-procurement-closed', { stage: 'closure' }, 'p-procurement');
    await repo.putRecord('finance-budget-request', 'analytics-budget-1', { status: 'approved', amount: 120, currency: 'USD', decidedAt: currentMonth }, 'p-finance');
    await repo.putRecord('finance-budget-request', 'analytics-budget-2', { status: 'approved', amount: 80, currency: 'USD', decidedAt: currentMonth }, 'p-finance');
    await repo.putRecord('finance-budget-request', 'analytics-budget-old', { status: 'approved', amount: 999, currency: 'USD', decidedAt: previousMonth }, 'p-finance');
    await repo.putRecord('finance-budget-request', 'analytics-budget-pending', { status: 'pending', amount: 500, currency: 'USD', decidedAt: currentMonth }, 'p-finance');
    await repo.putRecord('supplier-intelligence', 'analytics-supplier', { name: 'Synthetic supplier' }, 'p-procurement');
    await repo.putRecord('laboratory-equipment', 'analytics-equipment', { equipmentName: 'Synthetic equipment' }, 'p-teacher');
    await repo.putRecord('contract-partnership', 'analytics-contract', { title: 'Synthetic contract' }, 'p-first');
    await repo.createStartup({ startupKey: 'analytics-startup-1', businessName: 'Analytics One', founderId: 'p-student', innovationIdeaKey: 'idea-a', innovationIdeaId: 'idea-a' });
    await repo.createStartup({ startupKey: 'analytics-startup-2', businessName: 'Analytics Two', founderId: 'p-student', innovationIdeaKey: 'idea-b', innovationIdeaId: 'idea-b' });
    const forbidden = await request(app).get('/api/analytics/summary').set('authorization', student);
    expect(forbidden.status).toBe(403);
    const response = await request(app).get('/api/analytics/summary').set('authorization', dean);
    expect(response.status, response.body.error).toBe(200);
    expect(response.body.analytics).toMatchObject({ activeProjects: 2, pendingProcurementRequests: 2, activeStartups: 2 });
    expect(response.body.analytics.approvedBudgetsThisMonth).toEqual([{ currency: 'USD', amount: 200, count: 2 }]);
    const health = await request(app).get('/api/analytics/system-health').set('authorization', dean);
    expect(health.status).toBe(200); expect(health.body.systems).toHaveLength(15);
    expect(new Set(health.body.systems.map((row: { systemSlug: string }) => row.systemSlug)).size).toBe(15);
    const counts = Object.fromEntries(health.body.systems.map((row: { systemSlug: string; recordCount: number }) => [row.systemSlug, row.recordCount]));
    expect(counts).toMatchObject({ 'project-accountability': 3, 'finance-administration': 4, 'procurement-management': 3, 'supplier-market-intelligence': 1, 'research-laboratories': 1, 'contracts-partnerships': 1, 'startup-business-hub': 2 });
  });

  it('creates, edits, submits and audits a typed persistent-case workflow for each of the 15 systems', async () => {
    const accessToken = await token('admin@gw.test'); const authorization = `Bearer ${accessToken}`;
    for (const system of domainSystemDefinitions) {
      const created = await request(app).post(`/api/systems/${system.slug}/cases`).set('authorization', authorization).send({ title: `Synthetic ${system.name} case`, data: dataFor(system) });
      expect(created.status, `${system.name} case create`).toBe(201);
      const row = created.body.case; expect(row.state).toBe('draft'); expect(row.version).toBe(1);
      const read = await request(app).get(`/api/systems/${system.slug}/cases/${row.caseKey}`).set('authorization', authorization);
      expect(read.status).toBe(200); expect(read.body.case.id).toBe(row.id);
      const edited = await request(app).patch(`/api/systems/${system.slug}/cases/${row.caseKey}`).set('authorization', authorization).send({ title: `Edited ${system.name} case`, data: dataFor(system), expectedVersion: 1 });
      expect(edited.status, `${system.name} draft edit`).toBe(200); expect(edited.body.case.version).toBe(2);
      const stale = await request(app).patch(`/api/systems/${system.slug}/cases/${row.caseKey}`).set('authorization', authorization).send({ title: `Stale ${system.name} case`, data: dataFor(system), expectedVersion: 1 });
      expect(stale.status).toBe(409);
      const submitted = await request(app).post(`/api/systems/${system.slug}/cases/${row.caseKey}/submit`).set('authorization', authorization).send({ expectedVersion: 2 });
      expect(submitted.status).toBe(200); expect(submitted.body.case.state).toBe('submitted'); expect(submitted.body.case.version).toBe(3);
      const events = await request(app).get(`/api/systems/${system.slug}/cases/${row.caseKey}/events`).set('authorization', authorization);
      expect(events.status).toBe(200); expect(events.body.events.map((event: { eventType: string }) => event.eventType)).toEqual(['case-created', 'draft-updated', 'case-submitted']);
      expect(repo.outboxEvents.filter(event => event.aggregateId === row.id)).toHaveLength(3);
      expect(repo.audits.filter(audit => audit.entityId === row.id)).toHaveLength(3);
      expect((await request(app).post(`/api/systems/${system.slug}/cases/${row.caseKey}/commands/approve`).set('authorization', authorization).send({})).status).toBe(409);
    }
  });

  it('rejects missing, unknown, malformed and out-of-range domain fields', async () => { const accessToken = await token('admin@gw.test'); const authorization = `Bearer ${accessToken}`; const system = domainSystemDefinitions.find(item => item.slug === 'finance-administration')!; expect((await request(app).post(`/api/systems/${system.slug}/cases`).set('authorization', authorization).send({ title: 'Missing required fields', data: {} })).status).toBe(400); const valid = dataFor(system); expect((await request(app).post(`/api/systems/${system.slug}/cases`).set('authorization', authorization).send({ title: 'Unknown field test', data: { ...valid, fakeAmount: 2 } })).status).toBe(400); expect((await request(app).post(`/api/systems/${system.slug}/cases`).set('authorization', authorization).send({ title: 'Invalid amount test', data: { ...valid, amount: -1 } })).status).toBe(400); });

  it('persists an authorized relationship between cases in different official systems', async () => { const authorization = `Bearer ${await token('admin@gw.test')}`; const projectSystem = domainSystemDefinitions.find(item => item.slug === 'project-accountability')!; const procurementSystem = domainSystemDefinitions.find(item => item.slug === 'procurement-management')!; const project = await request(app).post(`/api/systems/${projectSystem.slug}/cases`).set('authorization', authorization).send({ title: 'Synthetic linked project', data: dataFor(projectSystem) }); const requestCase = await request(app).post(`/api/systems/${procurementSystem.slug}/cases`).set('authorization', authorization).send({ title: 'Synthetic linked procurement request', data: dataFor(procurementSystem) }); expect(project.status).toBe(201); expect(requestCase.status).toBe(201); const linked = await request(app).post(`/api/systems/${projectSystem.slug}/cases/${project.body.case.caseKey}/links`).set('authorization', authorization).send({ targetSystem: procurementSystem.slug, targetCaseKey: requestCase.body.case.caseKey, relationship: 'supports-procurement', expectedVersion: 1 }); expect(linked.status).toBe(201); expect(linked.body.version).toBe(2); expect(linked.body.link.targetSystemSlug).toBe(procurementSystem.slug); const read = await request(app).get(`/api/systems/${projectSystem.slug}/cases/${project.body.case.caseKey}`).set('authorization', authorization); expect(read.body.links).toHaveLength(1); expect(read.body.links[0].targetCaseKey).toBe(requestCase.body.case.caseKey); expect((await request(app).get(`/api/systems/${projectSystem.slug}/cases/${project.body.case.caseKey}/events`).set('authorization', authorization)).body.events.map((event: { eventType: string }) => event.eventType)).toEqual(['case-created', 'case-linked']); });

  it('rolls back all in-memory transaction writes after an exception', async () => { const system = domainSystemDefinitions.find(item => item.slug === 'project-accountability')!; await expect(repo.withTransaction(async tx => { const row = await tx.createDomainCase({ systemSlug: system.slug, caseKey: 'rollback-only', title: 'Rollback-only case', data: {}, ownerId: 'p-admin' }); await tx.addDomainEvent({ caseId: row.id, version: 1, eventType: 'case-created', actorId: 'p-admin', toState: 'draft', snapshot: {}, idempotencyKey: `${row.id}:v1` }); await tx.audit('p-admin', 'case-created', system.slug, row.id); throw new Error('forced rollback'); })).rejects.toThrow('forced rollback'); expect(await repo.listDomainCases(system.slug)).toHaveLength(0); expect(repo.domainEvents).toHaveLength(0); expect(repo.audits).toHaveLength(0); expect(repo.outboxEvents).toHaveLength(0); });

  it('restricts student domain access to the mapped innovation/network intake and own restricted records', async () => { const student = await token('student@gw.test'); const authorization = `Bearer ${student}`; const system = domainSystemDefinitions.find(item => item.slug === 'innovation-incubation')!; const created = await request(app).post(`/api/systems/${system.slug}/cases`).set('authorization', authorization).send({ title: 'Student synthetic idea', data: dataFor(system) }); expect(created.status).toBe(201); const own = await request(app).get(`/api/systems/${system.slug}/cases/${created.body.case.caseKey}`).set('authorization', authorization); expect(own.status).toBe(200); expect((await request(app).get('/api/systems/finance-administration/cases').set('authorization', authorization)).status).toBe(403); const second = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', `Bearer ${await token('admin@gw.test')}`).send({ title: 'Admin synthetic idea', data: dataFor(system) }); expect((await request(app).get(`/api/systems/${system.slug}/cases/${second.body.case.caseKey}`).set('authorization', authorization)).status).toBe(404); });

  it('enforces governance decision authorization and activation roles', async () => {
    const student = `Bearer ${await token('student@gw.test')}`; const teacher = `Bearer ${await token('teacher@gw.test')}`; const first = `Bearer ${await token('first@gw.test')}`;
    expect((await request(app).post('/api/governance/decisions').set('authorization', student).send({ title: 'Denied governance', type: 'policy', description: 'Students cannot create governance decisions.' })).status).toBe(403);
    const created = await request(app).post('/api/governance/decisions').set('authorization', first).send({ key: 'gov-test-001', title: 'Synthetic policy', type: 'policy', description: 'A synthetic governance decision for authorization testing.' });
    expect(created.status).toBe(201); expect(created.body.decision.status).toBe('draft');
    expect((await request(app).patch('/api/governance/decisions/gov-test-001/status').set('authorization', teacher).send({ status: 'active' })).status).toBe(403);
    const active = await request(app).patch('/api/governance/decisions/gov-test-001/status').set('authorization', first).send({ status: 'active' }); expect(active.status).toBe(200); expect(active.body.decision.status).toBe('active');
  });

  it('creates an audited Technology Review queue and blocks incubation until feasible', async () => {
    const student = `Bearer ${await token('student@gw.test')}`; const teacher = `Bearer ${await token('teacher@gw.test')}`;
    const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', student).send({ title: 'Technology review idea', data: { problem: 'Water waste', proposedSolution: 'Smart irrigation', lifecycleStage: 'Validation', teamMembers: 'p-student', departments: 'Engineering' } }); expect(idea.status).toBe(201);
    const submitted = await request(app).post(`/api/systems/innovation-incubation/cases/${idea.body.case.caseKey}/submit`).set('authorization', student).send({ expectedVersion: 1 }); expect(submitted.status).toBe(200);
    expect((await request(app).get('/api/technology/reviews').set('authorization', student)).status).toBe(403);
    const assigned = await request(app).patch(`/api/technology/reviews/${idea.body.case.caseKey}/assignment`).set('authorization', `Bearer ${await token('third@gw.test')}`).send({ assignedReviewerId: 'p-teacher' }); expect(assigned.status).toBe(200); const queue = await request(app).get('/api/technology/reviews').set('authorization', teacher); expect(queue.status).toBe(200); expect(queue.body.reviews[0].decision).toBe('pending'); const otherTeacher = `Bearer ${await token('teacher.other@gw.test')}`; const isolatedQueue = await request(app).get('/api/technology/reviews').set('authorization', otherTeacher); expect(isolatedQueue.status).toBe(200); expect(isolatedQueue.body.reviews).toHaveLength(0); const unauthorizedReview = await request(app).patch(`/api/technology/reviews/${idea.body.case.caseKey}`).set('authorization', otherTeacher).send({ decision: 'needs_revision', feasibilityAssessment: 'Not assigned.', comments: 'Not assigned.', recommendation: 'revision', decisionReason: 'Not assigned.', requiredMaterials: [], requiredLaboratories: [], technicalSupport: [] }); expect(unauthorizedReview.status).toBe(403);
    const blocked = await request(app).post(`/api/innovation/ideas/${idea.body.case.caseKey}/accept`).set('authorization', teacher).send({ projectKey: 'tech-gated-project', title: 'Gated project', tasks: [{ taskKey: 'task-1', title: 'Build', assigneeId: 'p-student', supervisorId: 'p-teacher', dueAt: '2026-12-31T00:00:00.000Z' }] }); expect(blocked.status).toBe(409); expect(blocked.body.error).toMatch(/Technically Feasible/);
    const reviewed = await request(app).patch(`/api/technology/reviews/${idea.body.case.caseKey}`).set('authorization', teacher).send({ decision: 'technically_feasible', feasibilityAssessment: 'Feasible with supervised testing.', comments: 'The proposed solution is technically feasible for supervised incubation.', recommendation: 'approval', decisionReason: 'The design is testable with available controls.', requiredMaterials: ['Sensor kit'], requiredLaboratories: ['Engineering Lab'], technicalSupport: ['Safety review'] }); expect(reviewed.status).toBe(200);
    const accepted = await request(app).post(`/api/innovation/ideas/${idea.body.case.caseKey}/accept`).set('authorization', teacher).send({ projectKey: 'tech-gated-project', title: 'Gated project', tasks: [{ taskKey: 'task-1', title: 'Build', assigneeId: 'p-student', supervisorId: 'p-teacher', dueAt: '2026-12-31T00:00:00.000Z' }] }); expect(accepted.status).toBe(201); expect(repo.audits.some(audit => audit.action === 'technology-review-decided' && audit.entity === 'technology-review' && audit.entityId === reviewed.body.review.id && audit.actorId === 'p-teacher' && !!audit.evidenceHash)).toBe(true);
  });

  it('returns first-dean oversight aggregates and overdue escalations', async () => {
    const first = `Bearer ${await token('first@gw.test')}`; const teacher = `Bearer ${await token('teacher@gw.test')}`;
    await repo.putRecord('project-accountability-project', 'oversight-project', { title: 'Oversight project' }, 'p-teacher'); await repo.putRecord('finance-budget-request', 'oversight-budget', { status: 'approved' }, 'p-finance'); await repo.putRecord('procurement-management', 'oversight-procurement', { stage: 'request', title: 'Late procurement', dueAt: '2020-01-01T00:00:00.000Z' }, 'p-procurement'); await repo.putRecord('project-accountability-project', 'oversight-late-task', { title: 'Late task', dueAt: '2020-01-01T00:00:00.000Z', status: 'open' }, 'p-teacher');
    expect((await request(app).get('/api/governance/oversight').set('authorization', teacher)).status).toBe(403); const response = await request(app).get('/api/governance/oversight').set('authorization', first); expect(response.status).toBe(200); expect(response.body.dashboard).toMatchObject({ totalProjects: 2, totalBudgetsApproved: 1, totalProcurementStagesPending: 1 }); expect(response.body.dashboard.escalations.length).toBeGreaterThanOrEqual(2);
  });

  it('serves role-scoped leadership dashboards and audits Second Leader corrective requests', async () => {
    const first = `Bearer ${await token('first@gw.test')}`; const second = `Bearer ${await token('second@gw.test')}`; const third = `Bearer ${await token('third@gw.test')}`; const student = `Bearer ${await token('student@gw.test')}`;
    await repo.putRecord('project-accountability-project', 'phase-h-project', { title: 'Scoped project', status: 'active' }, 'p-teacher');
    await repo.putRecord('finance-budget-request', 'phase-h-budget', { title: 'Scoped budget', status: 'pending', department: 'Engineering' }, 'p-finance');
    await repo.putRecord('procurement-management', 'phase-h-proc', { title: 'Late supplies', stage: 'tender', dueAt: '2020-01-01T00:00:00.000Z', delayReason: 'Supplier response pending', responsibleOfficerId: 'p-procurement', department: 'Engineering' }, 'p-procurement');
    expect((await request(app).get('/api/leadership/dashboard').set('authorization', student)).status).toBe(403);
    const firstBoard = await request(app).get('/api/leadership/dashboard').set('authorization', first);
    expect(firstBoard.status).toBe(200); expect(firstBoard.body.dashboard.data.projects.some((row: { recordKey: string }) => row.recordKey === 'phase-h-project')).toBe(true); expect(firstBoard.body.dashboard.data.budgets.some((row: { recordKey: string }) => row.recordKey === 'phase-h-budget')).toBe(true); expect(firstBoard.body.dashboard.data.procurement.some((row: { recordKey: string }) => row.recordKey === 'phase-h-proc')).toBe(true); expect(firstBoard.body.dashboard.confirmationNotes.join(' ')).toContain('[INSTITUTIONAL CONFIRMATION REQUIRED]');
    const secondBoard = await request(app).get('/api/leadership/dashboard').set('authorization', second); expect(secondBoard.body.dashboard.role).toBe('second_leader'); expect(secondBoard.body.dashboard.data.projects).toBeUndefined(); expect(secondBoard.body.dashboard.data.budgets.some((row: { recordKey: string }) => row.recordKey === 'phase-h-budget')).toBe(true);
    const thirdBoard = await request(app).get('/api/leadership/dashboard').set('authorization', third); expect(thirdBoard.body.dashboard.role).toBe('third_dean'); expect(thirdBoard.body.dashboard.data.budgets).toBeUndefined();
    expect((await request(app).post('/api/leadership/actions').set('authorization', first).send({ actionType: 'explanation', module: 'procurement-management', recordKey: 'phase-h-proc', instruction: 'Please explain this procurement delay.' })).status).toBe(403);
    const action = await request(app).post('/api/leadership/actions').set('authorization', second).send({ actionType: 'corrective_action', module: 'procurement-management', recordKey: 'phase-h-proc', instruction: 'Submit a supplier recovery plan and revised delivery date.' });
    expect(action.status).toBe(201); expect(action.body.action.payload).toMatchObject({ actionType: 'corrective_action', status: 'open', recordKey: 'phase-h-proc' });
    expect(repo.audits.some(row => row.action === 'leadership-corrective_action-required' && row.entityId === 'phase-h-proc' && row.actorId === 'p-second')).toBe(true);
    expect((await repo.listNotifications('p-procurement')).some(row => row.kind === 'leadership-corrective_action-required' && row.entityId === action.body.action.recordKey)).toBe(true);
    expect((await request(app).get('/api/leadership/actions').set('authorization', student)).status).toBe(403);
  });

  it('lists delayed procurement and finance with deadlines, runs configured levels once, and audits resolution', async () => {
    const first = `Bearer ${await token('first@gw.test')}`; const second = `Bearer ${await token('second@gw.test')}`; const procurement = `Bearer ${await token('procurement@gw.test')}`; const finance = `Bearer ${await token('finance@gw.test')}`; const student = `Bearer ${await token('student@gw.test')}`;
    await repo.putRecord('procurement-management', 'phase-i-proc', { title: 'Overdue equipment', stage: 'tender', dueAt: '2020-01-01T00:00:00.000Z', delayReason: 'Supplier has not submitted a revised quote.', responsibleOfficerId: 'p-procurement', requestedBy: 'p-teacher', department: 'Engineering' }, 'p-procurement');
    await repo.putRecord('finance-budget-request', 'phase-i-budget', { title: 'Overdue budget', status: 'pending', dueAt: '2020-01-02T00:00:00.000Z', delayReason: 'Supporting estimate is under review.', requestedBy: 'p-teacher', department: 'Engineering' }, 'p-finance');
    expect((await request(app).get('/api/escalations/overdue').set('authorization', student)).status).toBe(403);
    expect((await request(app).post('/api/escalations/procurement-finance/run').set('authorization', first).send({})).status).toBe(409);
    expect((await request(app).put('/api/escalations/policy').set('authorization', second).send({ financeInitialDeadlineHours: 24, levels: [{ level: 1, afterHours: 0, notifyRoles: ['procurement', 'second_leader'] }] })).status).toBe(403);
    const configured = await request(app).put('/api/escalations/policy').set('authorization', first).send({ financeInitialDeadlineHours: 24, levels: [{ level: 1, afterHours: 0, notifyRoles: ['procurement', 'second_leader'] }, { level: 2, afterHours: 24, notifyRoles: ['finance', 'first_dean', 'second_leader'] }] });
    expect(configured.status).toBe(200); expect(configured.body.confirmationRequired).toBe(true);
    const secondQueue = await request(app).get('/api/escalations/overdue').set('authorization', second);
    expect(secondQueue.body.items).toHaveLength(2);
    expect(secondQueue.body.items.find((item: { recordKey: string }) => item.recordKey === 'phase-i-proc')).toMatchObject({ responsibleOffice: 'Procurement', responsibleOfficerId: 'p-procurement', responsibleOfficerName: 'Procurement Officer', reason: 'Supplier has not submitted a revised quote.', originalDeadlineAt: '2020-01-01T00:00:00.000Z' });
    expect(secondQueue.body.items[0].overdueSeconds).toBeGreaterThan(0);
    const procurementQueue = await request(app).get('/api/escalations/overdue').set('authorization', procurement);
    expect(procurementQueue.body.items.map((item: { recordKey: string }) => item.recordKey)).toEqual(['phase-i-proc']);
    expect((await request(app).get('/api/escalations/overdue').set('authorization', finance)).body.items.map((item: { recordKey: string }) => item.recordKey)).toEqual(['phase-i-budget']);
    expect((await request(app).post('/api/escalations/procurement-finance/run').set('authorization', student).send({})).status).toBe(403);
    const run = await request(app).post('/api/escalations/procurement-finance/run').set('authorization', procurement).send({});
    expect(run.status).toBe(200); expect(run.body.notified).toBe(2);
    expect((await request(app).post('/api/escalations/procurement-finance/run').set('authorization', second).send({})).body.notified).toBe(0);
    expect(repo.audits.filter(row => row.action.startsWith('procurement-finance-escalated-level-')).length).toBe(2);
    expect((await repo.listNotifications('p-teacher')).some(row => row.kind === 'procurement-finance-escalation')).toBe(true);
    expect((await repo.listNotifications('p-second')).some(row => row.kind === 'procurement-finance-escalation')).toBe(true);
    const updatedTarget = await repo.getRecord('procurement-management', 'phase-i-proc');
    expect(updatedTarget?.payload.lastEscalationLevel).toBe(2);
    expect((await request(app).patch('/api/escalations/procurement-management/phase-i-proc/resolution').set('authorization', procurement).send({ resolution: 'Supplier quote received and reviewed.', expectedVersion: updatedTarget!.version })).status).toBe(403);
    const resolved = await request(app).patch('/api/escalations/procurement-management/phase-i-proc/resolution').set('authorization', second).send({ resolution: 'Supplier quote received and reviewed.', expectedVersion: updatedTarget!.version });
    expect(resolved.status).toBe(200); expect(resolved.body.record.payload.escalationResolution).toBe('Supplier quote received and reviewed.');
    expect((await request(app).get('/api/escalations/overdue').set('authorization', second)).body.items.map((item: { recordKey: string }) => item.recordKey)).toEqual(['phase-i-budget']);
    expect(repo.audits.some(row => row.action === 'procurement-finance-escalation-resolved' && row.entityId === resolved.body.record.id)).toBe(true);
    const reopened = await request(app).patch('/api/procurement/requisitions/phase-i-proc/details').set('authorization', procurement).send({ expectedVersion: resolved.body.record.version, delayReason: 'Supplier missed the replacement delivery commitment.' });
    expect(reopened.status).toBe(200); expect(reopened.body.record.payload.lastEscalationLevel).toBe(0); expect(reopened.body.record.payload.escalationClosedAt).toBeNull();
    expect((await request(app).get('/api/escalations/overdue').set('authorization', second)).body.items.map((item: { recordKey: string }) => item.recordKey)).toEqual(['phase-i-proc', 'phase-i-budget']);
    expect(repo.audits.some(row => row.action === 'procurement-escalation-reopened' && row.entityId === reopened.body.record.id)).toBe(true);
  });

  it('creates and updates shared records with server-side system authorization and owner checks', async () => {
    const admin = `Bearer ${await token('admin@gw.test')}`; const student = `Bearer ${await token('student@gw.test')}`; const teacher = `Bearer ${await token('teacher@gw.test')}`;
    expect((await request(app).post('/api/shared-records').send({})).status).toBe(401);
    expect((await request(app).get('/api/shared-records?systemSlug=innovation-incubation')).status).toBe(401);
    const created = await request(app).post('/api/shared-records').set('authorization', admin).send({ systemSlug: 'innovation-incubation', recordKind: 'idea', entityKey: 'idea-shared-001', title: 'Shared student idea', status: 'submitted', nextAction: 'Technology review', deadlineAt: '2026-12-30T00:00:00.000Z', evidenceRefs: ['attachment:demo-file'] });
    expect(created.status, JSON.stringify(created.body)).toBe(201); expect(created.body.record.ownerId).toBe('p-admin'); expect(created.body.record.version).toBe(1);
    const listed = await request(app).get('/api/shared-records?systemSlug=innovation-incubation').set('authorization', admin); expect(listed.status).toBe(200); expect(listed.body.records).toHaveLength(1);
    expect((await request(app).get('/api/shared-records?systemSlug=finance-administration').set('authorization', student)).status).toBe(403);
    const departmentSpoof = await request(app).post('/api/shared-records').set('authorization', student).send({ systemSlug: 'innovation-incubation', recordKind: 'idea', entityKey: 'idea-shared-spoof', title: 'Department spoof attempt', status: 'submitted', nextAction: 'Review', responsibleDepartment: 'Finance' }); expect(departmentSpoof.status).toBe(403);
    const updated = await request(app).patch(`/api/shared-records/${created.body.record.id}`).set('authorization', admin).send({ title: 'Updated shared student idea', status: 'under-review', nextAction: 'Await technical review', expectedVersion: 1, evidenceRefs: ['attachment:demo-file', 'record:case-123'] });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200); expect(updated.body.record.version).toBe(2); expect(repo.audits.filter(audit => audit.entity === 'shared-record' && audit.entityId === created.body.record.id)).toHaveLength(2);
    const stale = await request(app).patch(`/api/shared-records/${created.body.record.id}`).set('authorization', admin).send({ title: 'Stale update attempt', status: 'submitted', nextAction: 'Review', expectedVersion: 1, evidenceRefs: [] }); expect(stale.status).toBe(409);
    const teacherRecord = await request(app).post('/api/shared-records').set('authorization', teacher).send({ systemSlug: 'innovation-incubation', recordKind: 'idea', entityKey: 'idea-teacher-owned', title: 'Teacher-owned shared idea', status: 'open', nextAction: 'Review' });
    expect(teacherRecord.status).toBe(201);
    const adminUpdate = await request(app).patch(`/api/shared-records/${teacherRecord.body.record.id}`).set('authorization', admin).send({ title: 'Administrator updated idea', status: 'in-review', nextAction: 'Continue review', expectedVersion: 1, evidenceRefs: [] });
    expect(adminUpdate.status, JSON.stringify(adminUpdate.body)).toBe(200); expect(adminUpdate.body.record.version).toBe(2); expect(adminUpdate.body.record.ownerId).toBe('p-teacher');
  });

  it('records an audited, idempotent cross-system handoff and notifies the target owner only when action is required', async () => {
    const admin = `Bearer ${await token('admin@gw.test')}`;
    const create = async (systemSlug: string, recordKind: string, entityKey: string, title: string) => {
      const response = await request(app).post('/api/shared-records').set('authorization', admin).send({ systemSlug, recordKind, entityKey, title, status: 'open', nextAction: 'Review handoff' });
      expect(response.status, JSON.stringify(response.body)).toBe(201); return response.body.record;
    };
    const source = await create('innovation-incubation', 'idea', 'handoff-idea-1', 'Handoff source idea');
    const target = await create('procurement-management', 'procurement', 'handoff-procurement-1', 'Handoff procurement record');
    const sameSystem = await create('innovation-incubation', 'request', 'handoff-idea-2', 'Same system record');
    const otherSource = await create('project-accountability', 'project', 'handoff-project-1', 'Second handoff source');
    const otherTarget = await create('finance-administration', 'request', 'handoff-finance-1', 'Finance handoff target');
    const auth = { authorization: admin, 'Idempotency-Key': 'transfer-key-0001' };
    expect((await request(app).post(`/api/shared-records/${source.id}/handoffs`).set(auth).send({ targetSharedRecordId: sameSystem.id, relationship: 'same-system-link' })).status).toBe(400);
    const created = await request(app).post(`/api/shared-records/${source.id}/handoffs`).set(auth).send({ targetSharedRecordId: target.id, relationship: 'requests-procurement', actionRequired: true });
    expect(created.status, JSON.stringify(created.body)).toBe(201); expect(created.body.handoff.status).toBe('action-required'); expect(created.body.handoff.recipientId).toBe('p-admin');
    expect(repo.notifications.filter(note => note.entityType === 'shared-record-handoff' && note.entityId === created.body.handoff.id)).toHaveLength(1);
    expect(repo.audits.filter(audit => audit.entity === 'shared-record-handoff' && audit.entityId === created.body.handoff.id)).toHaveLength(1);
    const duplicatePair = await request(app).post(`/api/shared-records/${source.id}/handoffs`).set('authorization', admin).set('Idempotency-Key', 'transfer-key-0002').send({ targetSharedRecordId: target.id, relationship: 'requests-procurement' }); expect(duplicatePair.status).toBe(409);
    const duplicateKey = await request(app).post(`/api/shared-records/${otherSource.id}/handoffs`).set('authorization', admin).set('Idempotency-Key', 'transfer-key-0001').send({ targetSharedRecordId: otherTarget.id, relationship: 'sends-finance-request' }); expect(duplicateKey.status).toBe(409);
    const noAction = await request(app).post(`/api/shared-records/${otherSource.id}/handoffs`).set('authorization', admin).set('Idempotency-Key', 'transfer-key-0003').send({ targetSharedRecordId: otherTarget.id, relationship: 'sends-finance-request', actionRequired: false }); expect(noAction.status).toBe(201); expect(noAction.body.handoff.status).toBe('transferred');
    expect(repo.notifications.filter(note => note.entityType === 'shared-record-handoff')).toHaveLength(1);
  });

  it('rolls back shared records and handoffs when audit or required notification persistence fails', async () => {
    const admin = `Bearer ${await token('admin@gw.test')}`;
    const originalAudit = repo.audit.bind(repo);
    repo.audit = async () => { throw new Error('simulated audit failure'); };
    const failedCreate = await request(app).post('/api/shared-records').set('authorization', admin).send({ systemSlug: 'innovation-incubation', recordKind: 'idea', entityKey: 'rollback-audit-001', title: 'Audit rollback test', status: 'open', nextAction: 'Review' });
    expect(failedCreate.status).toBe(500); expect(repo.sharedRecords.size).toBe(0); expect(repo.audits).toHaveLength(0);
    repo.audit = originalAudit;

    const create = async (systemSlug: string, recordKind: string, entityKey: string, title: string) => {
      const response = await request(app).post('/api/shared-records').set('authorization', admin).send({ systemSlug, recordKind, entityKey, title, status: 'open', nextAction: 'Review' });
      expect(response.status, JSON.stringify(response.body)).toBe(201); return response.body.record;
    };
    const source = await create('innovation-incubation', 'idea', 'rollback-handoff-source', 'Rollback handoff source');
    const target = await create('procurement-management', 'procurement', 'rollback-handoff-target', 'Rollback handoff target');
    const auditCount = repo.audits.length;
    repo.notify = async () => { throw new Error('simulated notification failure'); };
    const failedHandoff = await request(app).post(`/api/shared-records/${source.id}/handoffs`).set('authorization', admin).set('Idempotency-Key', 'rollback-key-0001').send({ targetSharedRecordId: target.id, relationship: 'requires-procurement', actionRequired: true });
    expect(failedHandoff.status).toBe(500); expect(repo.sharedHandoffs).toHaveLength(0); expect(repo.audits).toHaveLength(auditCount); expect(repo.notifications).toHaveLength(0);
  });

});
