import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { Pool } from 'pg';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { issueToken } from '../src/auth.js';
import { PgRepository, type Person } from '../src/repository.js';

process.env.GW_JWT_SECRET = process.env.GW_JWT_SECRET ?? 'ci-phase-j-e2e-integration-secret';
const pool = new Pool({
  host: process.env.PGHOST ?? '127.0.0.1',
  port: Number(process.env.PGPORT ?? 5432),
  user: process.env.PGUSER ?? 'postgres',
  password: process.env.PGPASSWORD ?? 'postgres',
  database: process.env.PGDATABASE ?? 'gw_innovate',
});
const repo = new PgRepository(pool);
const suffix = randomUUID().replaceAll('-', '');
const app = createApp(repo);
const ideaTitle = `Phase J E2E ${suffix}`;
const projectKey = `e2e-project-${suffix}`;
const requestKey = `e2e-request-${suffix}`;
const budgetKey = `procurement-department-${requestKey}`;
const startupKey = `e2e-startup-${suffix}`;
const idempotencyKey = randomUUID();
const createdPeople: Person[] = [];
let serverProcess: ChildProcess | undefined;
const authorization = new Map<string, string>();

function expectStatus(response: { status: number; body: unknown }, expected: number, label: string) {
  assert.equal(response.status, expected, `${label}: ${JSON.stringify(response.body)}`);
}

async function createActor(role: string, department?: string, authorizationKey = role) {
  await pool.query('INSERT INTO public.gw_role(code,name) VALUES($1,$2) ON CONFLICT (code) DO NOTHING', [role, role]);
  const actor = await repo.createPerson({
    email: `phase-j-${authorizationKey}-${suffix}@ci.test`,
    name: `Phase J ${role}`,
    passwordHash: 'not-used-in-integration-test',
    roles: [role],
    approvalLevel: role === 'first_dean' ? 3 : 0,
    department,
  });
  createdPeople.push(actor);
  authorization.set(authorizationKey, `Bearer ${await issueToken(actor)}`);
  return actor;
}

const auth = (role: string) => authorization.get(role)!;

async function stopServer() {
  if (!serverProcess || serverProcess.exitCode !== null) return;
  const child = serverProcess;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5000))]);
  if (child.exitCode === null) {
    const killed = once(child, 'exit');
    child.kill('SIGKILL');
    await killed;
  }
  serverProcess = undefined;
}

async function startServer(port: number, databaseUrl: string) {
  serverProcess = spawn('./node_modules/.bin/tsx', ['src/server.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  serverProcess.stderr?.on('data', chunk => { stderr += String(chunk).slice(-4000); });
  const origin = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (serverProcess.exitCode !== null) throw new Error(`API server exited before health check: ${stderr}`);
    try {
      const response = await fetch(`${origin}/health`);
      if (response.ok) return origin;
    } catch { /* The listener is not ready yet. */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  await stopServer();
  throw new Error(`API server did not become ready: ${stderr}`);
}

async function verifyProcessRestartPersistence() {
  const portServer = net.createServer();
  await new Promise<void>((resolve, reject) => portServer.listen(0, '127.0.0.1', resolve).once('error', reject));
  const port = (portServer.address() as net.AddressInfo).port;
  await new Promise<void>((resolve, reject) => portServer.close(error => error ? reject(error) : resolve()));
  const host = process.env.PGHOST ?? '127.0.0.1';
  const dbPort = Number(process.env.PGPORT ?? 5432);
  const user = encodeURIComponent(process.env.PGUSER ?? 'postgres');
  const password = encodeURIComponent(process.env.PGPASSWORD ?? 'postgres');
  const database = encodeURIComponent(process.env.PGDATABASE ?? 'gw_innovate');
  const databaseUrl = process.env.DATABASE_URL ?? `postgres://${user}:${password}@${host}:${dbPort}/${database}`;
  const firstOrigin = await startServer(port, databaseUrl);
  const before = await fetch(`${firstOrigin}/api/department-requests`, { headers: { authorization: auth('procurement') } });
  assert.equal(before.status, 200, `server before restart returned ${before.status}`);
  const beforeBody = await before.json() as { requests: Array<{ recordKey: string }> };
  assert(beforeBody.requests.some(row => row.recordKey === requestKey), 'department request missing before process restart');
  await stopServer();
  const secondOrigin = await startServer(port, databaseUrl);
  const after = await fetch(`${secondOrigin}/api/department-requests`, { headers: { authorization: auth('procurement') } });
  assert.equal(after.status, 200, `server after restart returned ${after.status}`);
  const afterBody = await after.json() as { requests: Array<{ recordKey: string; payload: Record<string, unknown> }> };
  assert(afterBody.requests.some(row => row.recordKey === requestKey && row.payload.procurementStage === 'closure'), 'department request state did not persist after API process restart');
  await stopServer();
}

async function main() {
  try {
    const student = await createActor('student', 'Engineering');
    const teacher = await createActor('teacher', 'Engineering', 'teacher');
    const otherTeacher = await createActor('teacher', undefined, 'teacher-other');
    const dean = await createActor('third_dean', 'Engineering');
    const second = await createActor('second_leader');
    const first = await createActor('first_dean');
    const finance = await createActor('finance');
    const procurement = await createActor('procurement', 'Engineering');
    const outsider = await createActor('student', 'Other', 'student-other');

    const idea = await request(app).post('/api/systems/innovation-incubation/cases').set('authorization', auth('student')).send({
      title: ideaTitle,
      data: { problem: 'Unreliable irrigation monitoring', proposedSolution: 'A low-cost sensor network', lifecycleStage: 'Prototype Development', teamMembers: student.id, departments: 'Engineering' },
    });
    expectStatus(idea, 201, 'student idea create');
    const ideaKey = idea.body.case.caseKey as string;

    const file = Buffer.from('%PDF-1.7\nsynthetic phase-j test evidence\n%%EOF');
    const uploadPath = `/api/attachments/cases/innovation-incubation/${ideaKey}`;
    const rejectedUpload = await request(app).post(uploadPath).set('authorization', auth('student')).set('Idempotency-Key', randomUUID()).attach('file', Buffer.from('bad extension'), { filename: 'payload.exe', contentType: 'application/pdf' });
    expectStatus(rejectedUpload, 400, 'invalid idea attachment rejection');
    const uploaded = await request(app).post(uploadPath).set('authorization', auth('student')).set('Idempotency-Key', idempotencyKey).attach('file', file, { filename: 'idea-evidence.pdf', contentType: 'application/pdf' });
    expectStatus(uploaded, 201, 'quarantined idea attachment upload');
    assert.equal(uploaded.body.attachment.scanStatus, 'quarantined');
    assert(String(uploaded.body.attachment.releaseNotice).includes('[INSTITUTIONAL CONFIRMATION REQUIRED]'));
    const uploadRetry = await request(app).post(uploadPath).set('authorization', auth('student')).set('Idempotency-Key', idempotencyKey).attach('file', file, { filename: 'idea-evidence.pdf', contentType: 'application/pdf' });
    expectStatus(uploadRetry, 201, 'idempotent attachment retry');
    assert.equal(uploadRetry.body.attachment.id, uploaded.body.attachment.id);
    const hiddenList = await request(app).get(uploadPath).set('authorization', auth('student'));
    expectStatus(hiddenList, 200, 'quarantined file listing');
    assert.equal(hiddenList.body.attachments.length, 0);
    const blockedDownload = await request(app).get(uploaded.body.attachment.downloadUrl).set('authorization', auth('student'));
    expectStatus(blockedDownload, 409, 'quarantined file download');
    const outsiderFileRead = await request(app).get(uploadPath).set('authorization', auth('student-other'));
    // The other-department student has a distinct token and must not see the owner's attachment or idea.
    const ownerIdeaRead = await request(app).get(`/api/systems/innovation-incubation/cases/${ideaKey}`).set('authorization', auth('student'));
    expectStatus(ownerIdeaRead, 200, 'owner idea read');
    const outsiderIdeaRead = await request(app).get(`/api/systems/innovation-incubation/cases/${ideaKey}`).set('authorization', auth('student-other'));
    expectStatus(outsiderIdeaRead, 404, 'non-owner idea concealment');
    assert.equal(outsiderFileRead.status, 401);

    const submitted = await request(app).post(`/api/systems/innovation-incubation/cases/${ideaKey}/submit`).set('authorization', auth('student')).send({ expectedVersion: 1 });
    expectStatus(submitted, 200, 'initial idea submission');
    const studentReviewDenied = await request(app).get('/api/technology/reviews').set('authorization', auth('student'));
    expectStatus(studentReviewDenied, 403, 'student review queue denial');
    const assigned = await request(app).patch(`/api/technology/reviews/${ideaKey}/assignment`).set('authorization', auth('third_dean')).send({ assignedReviewerId: teacher.id });
    expectStatus(assigned, 200, 'Third Dean reviewer assignment');
    const assignmentDenied = await request(app).patch(`/api/technology/reviews/${ideaKey}/assignment`).set('authorization', auth('teacher')).send({ assignedReviewerId: teacher.id });
    expectStatus(assignmentDenied, 403, 'teacher assignment denial');
    const invalidAssignee = await request(app).patch(`/api/technology/reviews/${ideaKey}/assignment`).set('authorization', auth('third_dean')).send({ assignedReviewerId: outsider.id });
    expectStatus(invalidAssignee, 400, 'non-teacher assignment rejection');

    const reviewInput = {
      decision: 'needs_revision', feasibilityAssessment: 'Clarify sensor calibration and field validation.',
      comments: 'Please add a calibration plan and explain rainproofing.', recommendation: 'revision',
      decisionReason: 'The field-readiness evidence is incomplete.', requiredMaterials: ['Waterproof enclosure'],
      requiredLaboratories: ['Engineering Lab'], technicalSupport: ['Sensor calibration'],
    };
    const wrongTeacher = await request(app).patch(`/api/technology/reviews/${ideaKey}`).set('authorization', auth('teacher-other')).send(reviewInput);
    expectStatus(wrongTeacher, 403, 'unassigned teacher review denial');
    const decision = await request(app).patch(`/api/technology/reviews/${ideaKey}`).set('authorization', auth('teacher')).send(reviewInput);
    expectStatus(decision, 200, 'revision decision');
    const revisionNotice = await request(app).get('/api/notifications').set('authorization', auth('student'));
    expectStatus(revisionNotice, 200, 'student review notification');
    const studentDecisionNotice = revisionNotice.body.notifications.find((item: { kind: string }) => item.kind === 'technology-review-decision');
    assert(studentDecisionNotice, 'student did not receive the Technology Review decision');
    assert.match(studentDecisionNotice.body, /calibration plan/i);
    assert.match(studentDecisionNotice.body, /field-readiness evidence is incomplete/i);
    const reviseData = { ...idea.body.case.data, proposedSolution: 'A calibrated, rainproof low-cost sensor network' };
    const revised = await request(app).patch(`/api/systems/innovation-incubation/cases/${ideaKey}`).set('authorization', auth('student')).send({ title: ideaTitle, data: reviseData, expectedVersion: 2 });
    expectStatus(revised, 200, 'authorized revision edit');
    assert.equal(revised.body.case.state, 'draft');
    const resubmitted = await request(app).post(`/api/systems/innovation-incubation/cases/${ideaKey}/submit`).set('authorization', auth('student')).send({ expectedVersion: 3 });
    expectStatus(resubmitted, 200, 'idea resubmission');
    const staleResubmission = await request(app).post(`/api/systems/innovation-incubation/cases/${ideaKey}/submit`).set('authorization', auth('student')).send({ expectedVersion: 3 });
    expectStatus(staleResubmission, 409, 'stale resubmission idempotency protection');
    const teacherNotice = await request(app).get('/api/notifications').set('authorization', auth('teacher'));
    expectStatus(teacherNotice, 200, 'teacher resubmission notification');
    assert(teacherNotice.body.notifications.some((item: { kind: string }) => item.kind === 'idea-resubmitted-for-review'));
    const approvedReview = await request(app).patch(`/api/technology/reviews/${ideaKey}`).set('authorization', auth('teacher')).send({
      ...reviewInput, decision: 'technically_feasible', recommendation: 'approval',
      feasibilityAssessment: 'The revised design is feasible for supervised prototype work.',
      comments: 'Calibration and weatherproofing are now addressed.', decisionReason: 'Proceed with supervised testing.',
    });
    expectStatus(approvedReview, 200, 'feasible review decision');

    const accepted = await request(app).post(`/api/innovation/ideas/${ideaKey}/accept`).set('authorization', auth('teacher')).send({
      projectKey, title: 'Irrigation sensor prototype', tasks: [{ taskKey: 'build', title: 'Build the prototype', assigneeId: student.id, supervisorId: teacher.id, dueAt: '2027-12-31T00:00:00.000Z' }],
    });
    expectStatus(accepted, 201, 'approved idea project creation');
    const material = await request(app).post('/api/material-requests').set('authorization', auth('student')).send({ key: `e2e-mat-${suffix}`, projectKey, materials: [{ name: 'Sensor kit', quantity: 2, unit: 'sets' }], justification: 'Two sensor kits are needed to build and validate the irrigation prototype.' });
    expectStatus(material, 201, 'project material requirements');
    const materialApproval = await request(app).patch(`/api/material-requests/${material.body.request.recordKey}/approve`).set('authorization', auth('second_leader')).send({});
    expectStatus(materialApproval, 200, 'leadership approval of material requirements');
    const materialProcurement = await repo.getRecord('procurement-management', `material-${material.body.request.recordKey}`);
    assert(materialProcurement, 'approved material request did not create procurement item');

    const conversation = await request(app).post('/api/messaging/conversations').set('authorization', auth('student')).send({ type: 'project', projectKey, title: 'Irrigation project team', participantIds: [teacher.id] });
    expectStatus(conversation, 201, 'project team group conversation');
    const conversationKey = conversation.body.conversation.recordKey as string;
    const studentMessage = await request(app).post(`/api/messaging/conversations/${conversationKey}/messages`).set('authorization', auth('student')).send({ text: 'Prototype wiring is ready for review.' });
    expectStatus(studentMessage, 201, 'student project message');
    const teacherMessage = await request(app).post(`/api/messaging/conversations/${conversationKey}/messages`).set('authorization', auth('teacher')).send({ text: 'I will review the calibration logs.' });
    expectStatus(teacherMessage, 201, 'teacher project message');
    const hiddenConversation = await request(app).get(`/api/messaging/conversations/${conversationKey}/messages`).set('authorization', auth('student-other'));
    expectStatus(hiddenConversation, 401, 'unauthenticated group messaging denial');

    const departmentRequest = await request(app).post('/api/department-requests').set('authorization', auth('student')).send({
      key: requestKey, requestType: 'material', title: 'Prototype sensor materials', projectKey, activityKey: 'build', activityTitle: 'Build the prototype',
      items: [{ name: 'Sensor kit', specification: 'Waterproof sensor kit for irrigation prototype', quantity: 2, unit: 'sets' }],
      justification: 'Materials support construction and testing of the approved student prototype.', requiredAt: '2020-01-01', estimatedAmount: 1200, currency: 'USD',
    });
    expectStatus(departmentRequest, 201, 'department material request');
    const duplicateRequest = await request(app).post('/api/department-requests').set('authorization', auth('student')).send({
      key: requestKey, requestType: 'material', title: 'Prototype sensor materials', projectKey, activityKey: 'build', activityTitle: 'Build the prototype',
      items: [{ name: 'Sensor kit', specification: 'Waterproof sensor kit for irrigation prototype', quantity: 2, unit: 'sets' }],
      justification: 'Materials support construction and testing of the approved student prototype.', requiredAt: '2020-01-01', estimatedAmount: 1200, currency: 'USD',
    });
    expectStatus(duplicateRequest, 409, 'department request duplicate rejection');
    const otherDeptList = await request(app).get('/api/department-requests').set('authorization', auth('student-other'));
    expectStatus(otherDeptList, 401, 'missing-token request denial');
    const visibleRequests = await request(app).get('/api/department-requests').set('authorization', auth('procurement'));
    expectStatus(visibleRequests, 200, 'Procurement department-request visibility');
    assert(visibleRequests.body.requests.some((row: { recordKey: string }) => row.recordKey === requestKey));
    const deniedAction = await request(app).post('/api/leadership/actions').set('authorization', auth('student')).send({ actionType: 'corrective_action', module: 'department-request', recordKey: requestKey, instruction: 'Provide a supplier timeline and corrective delivery plan for this overdue request.' });
    expectStatus(deniedAction, 403, 'student leadership corrective-action denial');
    const actionResponse = await request(app).post('/api/leadership/actions').set('authorization', auth('second_leader')).send({ actionType: 'corrective_action', module: 'department-request', recordKey: requestKey, instruction: 'Provide a supplier timeline and corrective delivery plan for this overdue request.' });
    expectStatus(actionResponse, 201, 'Second Leader corrective-action request');
    const actionKey = actionResponse.body.action.recordKey as string;
    const actionResolved = await request(app).patch(`/api/leadership/actions/${actionKey}/resolve`).set('authorization', auth('second_leader')).send({ resolution: 'Supplier delivery plan was recorded for this CI request.', expectedVersion: actionResponse.body.action.version });
    expectStatus(actionResolved, 200, 'Second Leader corrective-action resolution');

    let requisition = await repo.getRecord('procurement-management', budgetKey);
    assert(requisition, 'department request did not create a Procurement requisition');
    const details = await request(app).patch(`/api/procurement/requisitions/${budgetKey}/details`).set('authorization', auth('procurement')).send({
      expectedVersion: requisition.version, responsibleOfficerId: procurement.id, dueAt: '2020-01-01T00:00:00.000Z', delayReason: 'Supplier lead time is under review.',
    });
    expectStatus(details, 200, 'procurement delay details');
    requisition = await repo.getRecord('procurement-management', budgetKey);
    assert(requisition);
    const policy = await request(app).put('/api/escalations/policy').set('authorization', auth('first_dean')).send({
      financeInitialDeadlineHours: 24, levels: [{ level: 1, afterHours: 0, notifyRoles: ['procurement', 'second_leader'] }],
    });
    expectStatus(policy, 200, 'configurable escalation policy');
    const overdue = await request(app).get('/api/escalations/overdue').set('authorization', auth('second_leader'));
    expectStatus(overdue, 200, 'leadership overdue view');
    const overdueItem = overdue.body.items.find((item: { recordKey: string }) => item.recordKey === budgetKey);
    assert(overdueItem, 'overdue procurement not visible to leadership');
    assert.equal(overdueItem.responsibleOfficerId, procurement.id);
    assert.equal(overdueItem.reason, 'Supplier lead time is under review.');
    assert(overdueItem.overdueSeconds > 0);
    const escalationRun = await request(app).post('/api/escalations/procurement-finance/run').set('authorization', auth('procurement')).send({});
    expectStatus(escalationRun, 200, 'overdue escalation notification run');
    assert(escalationRun.body.notified >= 1);
    const escalationRetry = await request(app).post('/api/escalations/procurement-finance/run').set('authorization', auth('second_leader')).send({});
    expectStatus(escalationRetry, 200, 'idempotent escalation retry');
    assert.equal(escalationRetry.body.notified, 0);
    requisition = await repo.getRecord('procurement-management', budgetKey);
    assert(requisition);
    const escalationResolved = await request(app).patch(`/api/escalations/procurement-management/${budgetKey}/resolution`).set('authorization', auth('second_leader')).send({ resolution: 'CI verification recorded the responsible office action and resolution.', expectedVersion: requisition.version });
    expectStatus(escalationResolved, 200, 'audited escalation resolution');

    const financeDenied = await request(app).patch(`/api/finance/budget-requests/${budgetKey}/decision`).set('authorization', auth('student')).send({ decision: 'approved' });
    expectStatus(financeDenied, 403, 'student Finance decision denial');
    const transition = async (stage: string, role: string, expectedVersion: number, fields: Record<string, unknown> = {}) => {
      const response = await request(app).patch(`/api/procurement/requisitions/${budgetKey}/stage`).set('authorization', auth(role)).send({ stage, expectedVersion, ...fields });
      expectStatus(response, 200, `procurement stage ${stage}`);
      requisition = await repo.getRecord('procurement-management', budgetKey);
      assert(requisition);
    };
    await transition('specification', 'procurement', requisition.version, { specification: 'Waterproof sensor kit, two units.' });
    const staleStage = await request(app).patch(`/api/procurement/requisitions/${budgetKey}/stage`).set('authorization', auth('procurement')).send({ stage: 'budget-check', expectedVersion: 1, budgetReference: 'BUDGET-E2E' });
    expectStatus(staleStage, 409, 'stale procurement transition retry');
    await transition('budget-check', 'procurement', requisition.version, { budgetReference: `BUDGET-${suffix}` });
    const financeApproval = await request(app).patch(`/api/finance/budget-requests/${budgetKey}/decision`).set('authorization', auth('finance')).send({
      decision: 'approved', reason: 'Approved for synthetic CI verification.', budgetAvailableAmount: 5000, committedAmount: 1200, currency: 'USD', approvalReference: `FIN-${suffix}`, expectedVersion: 1,
    });
    expectStatus(financeApproval, 200, 'Finance budget approval');
    requisition = await repo.getRecord('procurement-management', budgetKey);
    assert(requisition);
    await transition('approval-3', 'third_dean', requisition.version);
    await transition('approval-2', 'second_leader', requisition.version);
    await transition('approval-1', 'first_dean', requisition.version);
    await transition('tender', 'procurement', requisition.version, { tenderReference: `TENDER-${suffix}` });
    await transition('evaluation', 'procurement', requisition.version, { evaluationSummary: 'Synthetic evaluation passed.' });
    await transition('award', 'procurement', requisition.version, { awardReference: `AWARD-${suffix}` });
    await transition('purchase-order', 'procurement', requisition.version, { purchaseOrderReference: `PO-${suffix}` });
    await transition('receipt', 'procurement', requisition.version, { receiptReference: `RECEIPT-${suffix}` });
    await transition('closure', 'procurement', requisition.version);
    assert.equal(requisition.payload.stage, 'closure');
    const finalDepartmentRequest = await repo.getRecord('department-request', requestKey);
    assert.equal(finalDepartmentRequest?.payload.procurementStage, 'closure');
    assert((await repo.listAudit(500)).some(row => row.action === 'department-request-finance-approved' && row.entityId === finalDepartmentRequest?.id));
    assert((await repo.listNotifications(student.id)).some(row => row.kind === 'technology-review-decision'));
    assert((await repo.listNotifications(teacher.id)).some(row => row.kind === 'idea-resubmitted-for-review'));
    assert((await repo.listNotifications(procurement.id)).some(row => row.kind === 'procurement-finance-escalation'));

    const firstBoard = await request(app).get('/api/leadership/dashboard').set('authorization', auth('first_dean'));
    expectStatus(firstBoard, 200, 'First Dean connected dashboard');
    assert.equal(firstBoard.body.dashboard.role, 'first_dean');
    assert(firstBoard.body.dashboard.data.projects.some((row: { recordKey: string }) => row.recordKey === projectKey));
    const secondBoard = await request(app).get('/api/leadership/dashboard').set('authorization', auth('second_leader'));
    expectStatus(secondBoard, 200, 'Second Leader connected dashboard');
    assert.equal(secondBoard.body.dashboard.role, 'second_leader');
    assert(secondBoard.body.dashboard.data.procurement.some((row: { recordKey: string }) => row.recordKey === budgetKey));
    const thirdBoard = await request(app).get('/api/leadership/dashboard').set('authorization', auth('third_dean'));
    expectStatus(thirdBoard, 200, 'Third Dean connected dashboard');
    assert.equal(thirdBoard.body.dashboard.role, 'third_dean');
    assert(thirdBoard.body.dashboard.data.ideas.some((row: { caseKey: string }) => row.caseKey === ideaKey));
    const studentBoardDenied = await request(app).get('/api/leadership/dashboard').set('authorization', auth('student'));
    expectStatus(studentBoardDenied, 403, 'student leadership dashboard denial');

    const mentorship = await request(app).post('/api/mentorship/requests').set('authorization', auth('student')).send({
      key: `e2e-mentor-${suffix}`, teacherId: teacher.id, innovationIdeaKey: ideaKey, message: 'Please guide the prototype field tests.',
    });
    expectStatus(mentorship, 201, 'student mentorship request');
    const mentorDenied = await request(app).patch(`/api/mentorship/requests/e2e-mentor-${suffix}/decision`).set('authorization', auth('student')).send({ decision: 'accepted' });
    expectStatus(mentorDenied, 403, 'student mentorship decision denial');
    const mentorAccepted = await request(app).patch(`/api/mentorship/requests/e2e-mentor-${suffix}/decision`).set('authorization', auth('teacher')).send({ decision: 'accepted' });
    expectStatus(mentorAccepted, 200, 'teacher mentorship acceptance');
    assert((await repo.listNotifications(teacher.id)).some(row => row.kind === 'mentorship-request-received'));
    assert((await repo.listNotifications(student.id)).some(row => row.kind === 'mentorship-request-accepted'));

    const startup = await request(app).post('/api/startups').set('authorization', auth('student')).send({ key: startupKey, businessName: `Phase J startup ${suffix}`, innovationIdeaKey: ideaKey });
    expectStatus(startup, 201, 'startup creation from feasible idea');
    const nextStatuses = ['validating', 'prototype', 'launched', 'commercialized'];
    let startupRow = startup.body.startup;
    for (const status of nextStatuses) {
      const changed = await request(app).patch(`/api/startups/${startupKey}/status`).set('authorization', auth('student')).send({ status, expectedVersion: startupRow.version });
      expectStatus(changed, 200, `startup transition to ${status}`);
      startupRow = changed.body.startup;
    }
    assert.equal(startupRow.payload.status, 'commercialized');
    const invalidLifecycleRetry = await request(app).patch(`/api/startups/${startupKey}/status`).set('authorization', auth('student')).send({ status: 'commercialized', expectedVersion: startupRow.version });
    expectStatus(invalidLifecycleRetry, 409, 'startup terminal transition guard');
    const unauthorizedLifecycle = await request(app).patch(`/api/startups/${startupKey}/status`).set('authorization', auth('teacher-other')).send({ status: 'commercialized', expectedVersion: startupRow.version });
    expectStatus(unauthorizedLifecycle, 403, 'startup lifecycle ownership denial');
    const analytics = await repo.getAnalyticsSummary();
    assert(analytics.activeStartups >= 1, 'commercialized startup missing from PostgreSQL analytics');

    const eventResponse = await request(app).get(`/api/systems/innovation-incubation/cases/${ideaKey}/events`).set('authorization', auth('student'));
    expectStatus(eventResponse, 200, 'idea audit event history');
    assert(eventResponse.body.events.some((event: { eventType: string }) => event.eventType === 'revision-addressed'));
    assert(eventResponse.body.events.some((event: { eventType: string }) => event.eventType === 'case-submitted'));
    const auditRows = await repo.listAudit(500);
    const actions = new Set(auditRows.map(row => row.action));
    for (const action of [
      'technology-review-assigned', 'technology-review-decided', 'idea-revision-updated',
      'department-request-submitted', 'department-request-finance-approved',
      'procurement-stage-request-to-specification', 'procurement-stage-specification-to-budget-check',
      'procurement-stage-budget-check-to-approval-3', 'procurement-stage-approval-3-to-approval-2',
      'procurement-stage-approval-2-to-approval-1', 'procurement-stage-approval-1-to-tender',
      'procurement-stage-tender-to-evaluation', 'procurement-stage-evaluation-to-award',
      'procurement-stage-award-to-purchase-order', 'procurement-stage-purchase-order-to-receipt',
      'procurement-stage-receipt-to-closure', 'startup-launched-to-commercialized',
      'leadership-corrective_action-required', 'leadership-action-resolved', 'procurement-finance-escalation-resolved',
    ]) {
      assert(actions.has(action), `missing audit action: ${action}`);
    }
    await verifyProcessRestartPersistence();
    console.log('PostgreSQL Phase J end-to-end integration passed: quarantined idea upload, revise/resubmit review, mentorship, team messages, material and departmental requests, Finance, all 12 procurement stages, escalation, audit/notifications, startup commercialization, and persistence after a real API process restart.');
  } finally {
    await stopServer();
    if (createdPeople.length) {
      const ids = createdPeople.map(person => person.id);
      await pool.query('DELETE FROM public.gw_startup_business WHERE founder_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM public.gw_attachment WHERE uploaded_by = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM public.gw_audit_event WHERE actor_person_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM public.gw_notification WHERE recipient_person_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM public.gw_record WHERE created_by = ANY($1::uuid[]) OR updated_by = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM public.gw_technology_review WHERE submitted_by = ANY($1::uuid[]) OR reviewer_id = ANY($1::uuid[]) OR assigned_reviewer_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM public.gw_domain_case_link WHERE source_case_id IN (SELECT id FROM public.gw_domain_case WHERE owner_person_id = ANY($1::uuid[]) AND title = $2) OR target_case_id IN (SELECT id FROM public.gw_domain_case WHERE owner_person_id = ANY($1::uuid[]) AND title = $2)', [ids, ideaTitle]);
      await pool.query('DELETE FROM public.gw_domain_event WHERE case_id IN (SELECT id FROM public.gw_domain_case WHERE owner_person_id = ANY($1::uuid[]) AND title = $2)', [ids, ideaTitle]);
      await pool.query("DELETE FROM public.gw_domain_case WHERE owner_person_id = ANY($1::uuid[]) AND title = $2", [ids, ideaTitle]);
      await pool.query('DELETE FROM public.gw_mentorship_meeting WHERE logged_by = ANY($1::uuid[]) OR assignment_id IN (SELECT id FROM public.gw_mentorship_assignment WHERE student_id = ANY($1::uuid[]) OR teacher_id = ANY($1::uuid[]))', [ids]);
      await pool.query('DELETE FROM public.gw_mentorship_objective WHERE created_by = ANY($1::uuid[]) OR assignment_id IN (SELECT id FROM public.gw_mentorship_assignment WHERE student_id = ANY($1::uuid[]) OR teacher_id = ANY($1::uuid[]))', [ids]);
      await pool.query('DELETE FROM public.gw_mentorship_assignment WHERE student_id = ANY($1::uuid[]) OR teacher_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM public.gw_mentorship_request WHERE student_id = ANY($1::uuid[]) OR teacher_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM public.gw_person_role WHERE person_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM public.gw_person WHERE id = ANY($1::uuid[])', [ids]);
    }
    await pool.end();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
