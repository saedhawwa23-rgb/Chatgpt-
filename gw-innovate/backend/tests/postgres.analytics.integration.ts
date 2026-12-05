import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { issueToken } from '../src/auth.js';
import { PgRepository, type Person, type StartupStatus } from '../src/repository.js';

process.env.GW_JWT_SECRET = 'ci-session7-analytics-integration-secret';

const pool = new Pool({
  host: process.env.PGHOST ?? '127.0.0.1',
  port: Number(process.env.PGPORT ?? 5432),
  user: process.env.PGUSER ?? 'postgres',
  password: process.env.PGPASSWORD ?? 'postgres',
  database: process.env.PGDATABASE ?? 'gw_innovate'
});
const repo = new PgRepository(pool);
const suffix = randomUUID().replaceAll('-', '');
const email = `session7-analytics-${suffix}@ci.test`;
let actor: Person | undefined;
let ideaId: string | undefined;
const recordKeys: string[] = [];
const startupKeys: string[] = [];
const opportunityKey = `ci-opportunity-${suffix}`;
const applicationKey = `ci-application-${suffix}`;
const announcementKey = `ci-announcement-${suffix}`;

async function main() {
  try {
    await pool.query("INSERT INTO public.gw_role(code,name) VALUES ('first_dean','First Dean') ON CONFLICT (code) DO NOTHING");
    actor = await repo.createPerson({ email, name: 'CI Analytics Reviewer', passwordHash: 'not-used-in-this-test', roles: ['first_dean'], approvalLevel: 3 });
    const idea = await repo.createDomainCase({ systemSlug: 'innovation-incubation', caseKey: `ci-idea-${suffix}`, title: 'Synthetic Session 7 idea', data: { lifecycleStage: 'Prototype Development' }, ownerId: actor.id });
    ideaId = idea.id;
    const now = new Date();
    const currentMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 2, 12)).toISOString();
    const previousMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 12)).toISOString();

    const fixtures: Array<{ module: string; key: string; payload: Record<string, unknown> }> = [
      { module: 'project-accountability-project', key: `ci-active-a-${suffix}`, payload: { status: 'active' } },
      { module: 'project-accountability-project', key: `ci-active-b-${suffix}`, payload: { status: 'active' } },
      { module: 'project-accountability-project', key: `ci-complete-${suffix}`, payload: { status: 'complete' } },
      { module: 'procurement-management', key: `ci-pending-a-${suffix}`, payload: { stage: 'request' } },
      { module: 'procurement-management', key: `ci-pending-b-${suffix}`, payload: { stage: 'budget-check' } },
      { module: 'procurement-management', key: `ci-closed-${suffix}`, payload: { stage: 'closure' } },
      { module: 'finance-budget-request', key: `ci-budget-a-${suffix}`, payload: { status: 'approved', amount: 120, currency: 'USD', decidedAt: currentMonth } },
      { module: 'finance-budget-request', key: `ci-budget-b-${suffix}`, payload: { status: 'approved', amount: 80, currency: 'USD', decidedAt: currentMonth } },
      { module: 'finance-budget-request', key: `ci-budget-eur-${suffix}`, payload: { status: 'approved', amount: 25, currency: 'EUR', decidedAt: currentMonth } },
      { module: 'finance-budget-request', key: `ci-budget-old-${suffix}`, payload: { status: 'approved', amount: 900, currency: 'USD', decidedAt: previousMonth } },
      { module: 'finance-budget-request', key: `ci-budget-pending-${suffix}`, payload: { status: 'pending', amount: 500, currency: 'USD', decidedAt: currentMonth } }
    ];
    for (const fixture of fixtures) {
      await repo.putRecord(fixture.module, fixture.key, fixture.payload, actor.id);
      recordKeys.push(fixture.key);
    }
    for (const [index, status] of (['idea', 'validating'] as StartupStatus[]).entries()) {
      const startupKey = `ci-startup-${index}-${suffix}`;
      const startup = await repo.createStartup({ startupKey, businessName: `CI Analytics ${index}`, founderId: actor.id, innovationIdeaKey: idea.caseKey, innovationIdeaId: idea.id });
      startupKeys.push(startupKey);
      if (status !== 'idea') await repo.transitionStartup({ startupKey, fromStatus: 'idea', toStatus: status, expectedVersion: startup.version });
    }
    const opportunity = await repo.createOpportunity({ key: opportunityKey, title: 'CI synthetic opportunity', category: 'internship', description: 'Synthetic integration fixture for System Health counting.', deadline: '2099-12-31', postedBy: actor.id });
    await repo.createApplication({ key: applicationKey, opportunityKey: opportunity.key, studentId: actor.id });
    await repo.createAnnouncement({ key: announcementKey, title: 'CI synthetic announcement', body: 'Synthetic integration fixture for System Health counting.', audience: 'institution', postedBy: actor.id });

    const identity: Person = { ...actor, roles: ['first_dean'] };
    const token = await issueToken(identity);
    const app = createApp(repo);
    const response = await request(app).get('/api/analytics/summary').set('authorization', `Bearer ${token}`);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.analytics.activeProjects, 2);
    assert.equal(response.body.analytics.pendingProcurementRequests, 2);
    assert.equal(response.body.analytics.activeStartups, 2);
    assert.deepEqual(response.body.analytics.approvedBudgetsThisMonth, [
      { currency: 'EUR', amount: 25, count: 1 },
      { currency: 'USD', amount: 200, count: 2 }
    ]);

    const health = await request(app).get('/api/analytics/system-health').set('authorization', `Bearer ${token}`);
    assert.equal(health.status, 200, JSON.stringify(health.body));
    assert.equal(health.body.systems.length, 15);
    assert.equal(new Set(health.body.systems.map((system: { systemSlug: string }) => system.systemSlug)).size, 15);
    const healthCounts = Object.fromEntries(health.body.systems.map((system: { systemSlug: string; recordCount: number }) => [system.systemSlug, system.recordCount]));
    assert.deepEqual(healthCounts, {
      'leadership-governance': 0,
      'project-accountability': 3,
      'finance-administration': 5,
      'procurement-management': 3,
      'supplier-market-intelligence': 0,
      'technology-department': 0,
      'innovation-incubation': 1,
      'student-teacher-network': 0,
      'research-laboratories': 0,
      'project-resource-management': 0,
      'contracts-partnerships': 0,
      'startup-business-hub': 2,
      'industry-opportunities': 2,
      'communication-reporting': 1,
      'analytics-transparency': 0
    });
    console.log('PostgreSQL Session 7 analytics integration passed: exact metrics and 15-system counts verified using inserted records.');
  } finally {
    if (actor) {
      await pool.query('DELETE FROM public.gw_opportunity_application WHERE student_id=$1 OR opportunity_id IN (SELECT id FROM public.gw_opportunity WHERE posted_by=$1)', [actor.id]);
      await pool.query('DELETE FROM public.gw_opportunity WHERE posted_by=$1', [actor.id]);
      await pool.query('DELETE FROM public.gw_announcement WHERE posted_by=$1', [actor.id]);
      await pool.query('DELETE FROM public.gw_record WHERE created_by=$1 OR updated_by=$1', [actor.id]);
      await pool.query('DELETE FROM public.gw_startup_business WHERE founder_id=$1', [actor.id]);
      await pool.query('DELETE FROM public.gw_domain_case WHERE owner_person_id=$1', [actor.id]);
      await pool.query('DELETE FROM public.gw_audit_event WHERE actor_person_id=$1', [actor.id]);
      await pool.query('DELETE FROM public.gw_person_role WHERE person_id=$1', [actor.id]);
      await pool.query('DELETE FROM public.gw_person WHERE id=$1', [actor.id]);
    }
    await pool.end();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
