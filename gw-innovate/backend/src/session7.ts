import { createHash, randomUUID } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import type { ApplicationStatus, Repository } from './repository.js';
import type { AuthUser } from './types.js';

declare global {
  namespace Express {
    interface Request { user?: AuthUser }
  }
}

const opportunitySchema = z.object({
  key: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,80}$/).optional(),
  title: z.string().trim().min(3).max(200),
  category: z.enum(['internship', 'scholarship', 'competition', 'grant']),
  description: z.string().trim().min(3).max(5000),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Deadline must be a real calendar date')
}).strict();

const applicationStatusSchema = z.object({ status: z.enum(['under_review', 'accepted', 'rejected']) }).strict();
const announcementSchema = z.object({
  title: z.string().trim().min(3).max(200),
  body: z.string().trim().min(3).max(10000),
  audience: z.enum(['institution', 'department']),
  department: z.string().trim().min(1).max(160).optional()
}).strict().superRefine((value, ctx) => {
  if (value.audience === 'department' && !value.department) ctx.addIssue({ code: 'custom', path: ['department'], message: 'A department is required for a department announcement' });
  if (value.audience === 'institution' && value.department) ctx.addIssue({ code: 'custom', path: ['department'], message: 'Institution-wide announcements must not specify a department' });
});

const reportTypes = ['project', 'procurement-request', 'startup'] as const;
const exactRole = (user: AuthUser, roles: string[]) => roles.some(role => user.roles.includes(role));
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const param = (req: Request, name: string) => Array.isArray(req.params[name]) ? req.params[name][0] : req.params[name];

function respond(res: Response, error: unknown) {
  if (error instanceof z.ZodError) return res.status(400).json({ error: 'Validation failed', details: error.flatten() });
  if (error instanceof Error && error.message === 'VERSION_CONFLICT') return res.status(409).json({ error: 'Record changed while being reviewed; reload before retrying' });
  if (error instanceof Error && error.message === 'OPPORTUNITY_NOT_FOUND') return res.status(404).json({ error: 'Opportunity not found' });
  if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505') return res.status(409).json({ error: 'A record with these identifiers already exists' });
  console.error(error);
  return res.status(500).json({ error: 'Internal server error' });
}

function strictRole(req: Request, res: Response, roles: string[]) {
  if (!req.user || !exactRole(req.user, roles)) {
    res.status(403).json({ error: `This action requires one of: ${roles.join(', ')}` });
    return false;
  }
  return true;
}

export function registerSession7Routes(app: Express, repo: Repository) {
  app.get('/api/opportunities', async (_req, res) => {
    try {
      return res.json({
        opportunities: await repo.listOpportunities(),
        eligibilityNote: '[INSTITUTIONAL CONFIRMATION REQUIRED] No opportunity eligibility criteria or application closing policy are configured; deadlines are displayed but do not create an unapproved eligibility rule.'
      });
    } catch (error) { return respond(res, error); }
  });

  app.post('/api/opportunities', async (req, res) => {
    if (!strictRole(req, res, ['first_dean', 'second_leader', 'teacher'])) return;
    try {
      const input = opportunitySchema.parse(req.body);
      const key = input.key ?? `opp-${randomUUID()}`;
      const result = await repo.withTransaction(async tx => {
        const opportunity = await tx.createOpportunity({ ...input, key, postedBy: req.user!.id });
        await tx.audit(req.user!.id, 'opportunity-created', 'opportunity', opportunity.id, digest(opportunity));
        return opportunity;
      });
      return res.status(201).json({ opportunity: result });
    } catch (error) { return respond(res, error); }
  });

  app.get('/api/opportunities/applications', async (req, res) => {
    if (!req.user || !exactRole(req.user, ['student', 'teacher', 'second_leader', 'first_dean'])) return res.status(403).json({ error: 'Institutional permission denied' });
    try {
      const opportunityKey = typeof req.query.opportunityKey === 'string' ? req.query.opportunityKey : undefined;
      const rows = req.user.roles.includes('student')
        ? await repo.listApplications({ studentId: req.user.id, opportunityKey })
        : await repo.listApplications({ opportunityKey });
      if (req.user.roles.includes('student')) return res.json({ applications: rows });
      if (req.user.roles.includes('first_dean')) return res.json({ applications: rows });
      const visible = [];
      for (const row of rows) {
        const opportunity = await repo.getOpportunity(row.opportunityKey);
        if (opportunity?.postedBy === req.user.id) visible.push(row);
      }
      return res.json({ applications: visible });
    } catch (error) { return respond(res, error); }
  });

  app.post('/api/opportunities/:key/applications', async (req, res) => {
    if (!strictRole(req, res, ['student'])) return;
    try {
      z.object({}).strict().parse(req.body ?? {});
      const opportunityKey = param(req, 'key');
      const opportunity = await repo.getOpportunity(opportunityKey);
      if (!opportunity) return res.status(404).json({ error: 'Opportunity not found' });
      const result = await repo.withTransaction(async tx => {
        const application = await tx.createApplication({ key: `app-${randomUUID()}`, opportunityKey, studentId: req.user!.id });
        await tx.audit(req.user!.id, 'opportunity-application-created', 'opportunity-application', application.id, digest(application));
        await tx.notify(opportunity.postedBy, 'opportunity-application-received', 'New opportunity application', `A student applied for “${opportunity.title}”.`, 'opportunity-application', application.key);
        return application;
      });
      return res.status(201).json({ application: result });
    } catch (error) { return respond(res, error); }
  });

  app.patch('/api/opportunities/applications/:key/status', async (req, res) => {
    if (!req.user || !exactRole(req.user, ['teacher', 'second_leader', 'first_dean'])) return res.status(403).json({ error: 'Institutional permission denied' });
    try {
      const input = applicationStatusSchema.parse(req.body);
      const existing = await repo.getApplication(param(req, 'key'));
      if (!existing) return res.status(404).json({ error: 'Application not found' });
      const opportunity = await repo.getOpportunity(existing.opportunityKey);
      if (!opportunity) return res.status(404).json({ error: 'Opportunity not found' });
      if (opportunity.postedBy !== req.user.id && !req.user.roles.includes('first_dean')) return res.status(403).json({ error: 'Only the opportunity poster or first_dean may review its applications' });
      const allowed: Record<ApplicationStatus, ApplicationStatus[]> = {
        applied: ['under_review'],
        under_review: ['accepted', 'rejected'],
        accepted: [],
        rejected: []
      };
      if (!allowed[existing.status].includes(input.status)) return res.status(409).json({ error: `Invalid application transition from ${existing.status} to ${input.status}` });
      const updated = await repo.withTransaction(async tx => {
        const row = await tx.transitionApplication({ key: existing.key, fromStatus: existing.status, toStatus: input.status, actorId: req.user!.id, expectedVersion: existing.version });
        await tx.audit(req.user!.id, `opportunity-application-${input.status}`, 'opportunity-application', row.id, digest({ before: existing, after: row }));
        await tx.notify(row.studentId, 'opportunity-application-status', 'Application status updated', `Your application for “${opportunity.title}” is now ${input.status.replaceAll('_', ' ')}.`, 'opportunity-application', row.key);
        return row;
      });
      return res.json({ application: updated });
    } catch (error) { return respond(res, error); }
  });

  app.get('/api/announcements', async (req, res) => {
    try { return res.json({ announcements: await repo.listAnnouncements(req.user?.department) }); }
    catch (error) { return respond(res, error); }
  });

  app.post('/api/announcements', async (req, res) => {
    if (!strictRole(req, res, ['first_dean', 'second_leader'])) return;
    try {
      const input = announcementSchema.parse(req.body);
      const result = await repo.withTransaction(async tx => {
        const announcement = await tx.createAnnouncement({ key: `announcement-${randomUUID()}`, ...input, postedBy: req.user!.id });
        await tx.audit(req.user!.id, 'announcement-created', 'announcement', announcement.id, digest(announcement));
        const recipients = await tx.listPeopleByDepartment(input.audience === 'department' ? input.department : undefined);
        for (const recipient of recipients) {
          if (recipient.id === req.user!.id) continue;
          await tx.notify(recipient.id, 'announcement-posted', announcement.title, announcement.body, 'announcement', announcement.key);
        }
        return announcement;
      });
      return res.status(201).json({ announcement: result });
    } catch (error) { return respond(res, error); }
  });

  app.get('/api/reports/:type/:key', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    try {
      const type = param(req, 'type');
      const key = param(req, 'key');
      if (!(reportTypes as readonly string[]).includes(type)) return res.status(404).json({ error: 'Report type not found' });
      let source: Record<string, unknown> | null = null;
      let allowed = false;
      if (type === 'project') {
        const row = await repo.getRecord('project-accountability-project', key);
        if (row) {
          source = { key: row.recordKey, title: row.payload.title, status: row.payload.status, ownerId: row.payload.ownerId, taskCount: row.payload.taskCount, createdAt: row.createdAt, updatedAt: row.updatedAt };
          allowed = req.user.id === row.payload.ownerId || req.user.roles.includes('admin') || exactRole(req.user, ['teacher', 'third_dean', 'second_leader', 'first_dean']);
        }
      } else if (type === 'procurement-request') {
        const row = await repo.getRecord('procurement-management', key);
        if (row) {
          source = { key: row.recordKey, title: row.payload.title, stage: row.payload.stage, amount: row.payload.amount, currency: row.payload.currency, requestedBy: row.payload.requestedBy, createdAt: row.createdAt, updatedAt: row.updatedAt };
          allowed = req.user.id === row.payload.requestedBy || req.user.roles.includes('admin') || exactRole(req.user, ['first_dean', 'second_leader', 'third_dean', 'procurement', 'finance', 'teacher']);
        }
      } else {
        const row = await repo.getStartup(key);
        if (row) {
          source = { key: row.recordKey, businessName: row.payload.businessName, status: row.payload.status, founderId: row.payload.founderId, innovationIdeaKey: row.payload.innovationIdeaKey, createdAt: row.createdAt, updatedAt: row.updatedAt };
          allowed = req.user.id === row.payload.founderId || req.user.roles.includes('admin') || exactRole(req.user, ['first_dean', 'second_leader']);
        }
      }
      if (!source) return res.status(404).json({ error: 'Report source not found' });
      if (!allowed) return res.status(403).json({ error: 'Institutional permission denied' });
      return res.json({ report: { type, key, generatedAt: new Date().toISOString(), summary: source } });
    } catch (error) { return respond(res, error); }
  });

  app.get('/api/analytics/summary', async (req, res) => {
    if (!req.user || !(req.user.roles.includes('admin') || exactRole(req.user, ['first_dean', 'second_leader', 'third_dean']))) return res.status(403).json({ error: 'Institutional permission denied' });
    try { return res.json({ analytics: await repo.getAnalyticsSummary() }); }
    catch (error) { return respond(res, error); }
  });

  app.get('/api/analytics/system-health', async (req, res) => {
    if (!req.user || !(req.user.roles.includes('admin') || exactRole(req.user, ['first_dean', 'second_leader', 'third_dean']))) return res.status(403).json({ error: 'Institutional permission denied' });
    try {
      return res.json({
        generatedAt: new Date().toISOString(),
        systems: await repo.getSystemHealth(),
        metricNote: '[INSTITUTIONAL CONFIRMATION REQUIRED] System counts sum the persisted record sources currently mapped to each system; confirm ownership, deduplication, and whether history/notifications should be included.'
      });
    } catch (error) { return respond(res, error); }
  });
}
