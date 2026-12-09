import { randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import type { Express, Request, Response } from 'express';
import type { Repository } from './repository.js';
import type { AuthUser } from './types.js';

declare global { namespace Express { interface Request { user?: AuthUser } } }

const isoKinds = ['policy', 'audit', 'capa', 'risk', 'management-review', 'certificate', 'controlled-document'] as const;
const constructionStages = ['planned', 'procurement', 'in-progress', 'inspection', 'handover', 'closed'] as const;
const isoSchema = z.object({ key: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,80}$/), kind: z.enum(isoKinds), title: z.string().trim().min(3).max(200), description: z.string().trim().min(3).max(4000), department: z.string().trim().min(1).max(160), referenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), sourceDocumentName: z.string().trim().min(1).max(240).optional() }).strict();
const constructionSchema = z.object({ key: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,80}$/), title: z.string().trim().min(3).max(200), type: z.enum(['new-construction', 'building-repair']), department: z.string().trim().min(1).max(160), budgetAmount: z.number().positive(), currency: z.string().regex(/^[A-Z]{3}$/), contractor: z.string().trim().min(2).max(200).optional(), engineer: z.string().trim().min(2).max(200).optional(), materials: z.array(z.string().trim().min(1).max(160)).max(100).default([]), projectReference: z.string().trim().min(1).max(120).optional() }).strict();
const evidenceSchema = z.object({ description: z.string().trim().min(3).max(1000), url: z.string().url().optional(), kind: z.enum(['photo', 'inspection', 'handover', 'certificate']).default('photo') }).strict();
const leadershipActionSchema = z.object({ actionType: z.enum(['explanation', 'corrective_action']), module: z.enum(['procurement-management', 'finance-budget-request', 'department-request']), recordKey: z.string().trim().min(1).max(120), instruction: z.string().trim().min(8).max(1200), dueAt: z.string().datetime().optional() }).strict();

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hasRole = (user: AuthUser, roles: string[]) => user.roles.includes('admin') || user.roles.some(role => roles.includes(role));
const error = (res: Response, reason: unknown) => { if (reason instanceof z.ZodError) return res.status(400).json({ error: 'Validation failed', details: reason.flatten() }); console.error(reason); return res.status(500).json({ error: 'Internal server error' }); };

export function registerPhase2Routes(app: Express, repo: Repository) {
  const leaders = ['first_dean', 'second_leader', 'third_dean'];
  const leaderOnly = (req: Request, res: Response, next: () => void) => { if (!req.user || !hasRole(req.user, leaders)) return res.status(403).json({ error: 'Institutional leadership permission denied' }); next(); };

  app.get('/api/leadership/dashboard', leaderOnly, async (req, res) => {
    try {
      const overview = await repo.getOversightDashboard();
      const role = req.user!.roles.find(item => leaders.includes(item)) ?? 'first_dean';
      const roleScope = role === 'first_dean' ? 'institution-wide' : role === 'second_leader' ? 'finance, administration, and procurement' : 'technology, innovation, mentorship, and project requirements';
      const projects = await repo.listRecords('project-accountability-project');
      const departmentRequests = await repo.listRecords('department-request');
      const procurement = await repo.listRecords('procurement-management');
      const budgets = await repo.listRecords('finance-budget-request');
      const payments = await repo.listRecords('finance-payment');
      const expenditures = await repo.listRecords('finance-expenditure');
      let data: Record<string, unknown>;
      if (role === 'first_dean') {
        const people = await repo.listPeopleByDepartment();
        const departments = [...new Set(people.map(person => person.department).filter((name): name is string => !!name))].sort().map(name => ({ name, staffCount: people.filter(person => person.department === name).length }));
        const unresolvedIssues = [...departmentRequests.filter(row => !['complete', 'cancelled', 'failed'].includes(String(row.payload.status))), ...procurement.filter(row => String(row.payload.stage) !== 'closure' || ['cancelled', 'failed'].includes(String(row.payload.outcome)))];
        data = { projects, departments, departmentRequests, procurement, budgets, payments, expenditures, unresolvedIssues };
      } else if (role === 'second_leader') {
        data = { budgets, payments, expenditures, procurement, departmentRequests, actions: await repo.listRecords('leadership-action') };
      } else {
        const [ideas, reviews, mentorshipRequests, mentorshipAssignments, projectRequirements, materials] = await Promise.all([
          repo.listDomainCases('innovation-incubation'), repo.listTechnologyReviews(), repo.listRecords('mentorship-request'), repo.listRecords('mentorship-assignment'), repo.listRecords('project-accountability-task'), repo.listRecords('material-request'),
        ]);
        data = { ideas, reviews, mentorshipRequests, mentorshipAssignments, projects, projectRequirements, materials, departmentRequests: departmentRequests.filter(row => row.payload.department === req.user!.department) };
      }
      return res.json({ dashboard: { ...overview, role, roleScope, data, confirmationNotes: ['[INSTITUTIONAL CONFIRMATION REQUIRED] Leadership role assignments and department ownership are provisional.', '[INSTITUTIONAL CONFIRMATION REQUIRED] Escalation ownership and timers require institutional configuration.'] } });
    } catch (reason) { return error(res, reason); }
  });

  app.get('/api/leadership/actions', async (req, res) => {
    if (!req.user || !hasRole(req.user, ['first_dean', 'second_leader'])) return res.status(403).json({ error: 'Leadership action access denied' });
    try { return res.json({ actions: await repo.listRecords('leadership-action') }); } catch (reason) { return error(res, reason); }
  });

  app.post('/api/leadership/actions', async (req, res) => {
    if (!req.user || !req.user.roles.includes('second_leader')) return res.status(403).json({ error: 'Only the Second Leader may require an explanation or corrective action' });
    try {
      const input = leadershipActionSchema.parse(req.body);
      const target = await repo.getRecord(input.module, input.recordKey);
      if (!target) return res.status(404).json({ error: 'Target record not found' });
      const key = `leadership-action-${randomUUID()}`;
      const action = await repo.withTransaction(async tx => {
        const record = await tx.putRecord('leadership-action', key, { actionType: input.actionType, module: input.module, recordKey: input.recordKey, targetTitle: String(target.payload.title ?? input.recordKey), instruction: input.instruction, dueAt: input.dueAt, requestedBy: req.user!.id, status: 'open', createdAt: new Date().toISOString() }, req.user!.id);
        await tx.audit(req.user!.id, `leadership-${input.actionType}-required`, input.module, input.recordKey, hash({ actionKey: key, instruction: input.instruction, dueAt: input.dueAt }));
        const recipients = new Set([String(target.payload.responsibleOfficerId ?? ''), String(target.payload.requestedBy ?? ''), String(target.payload.requesterId ?? '')].filter(Boolean));
        const targetRole = input.module === 'finance-budget-request' ? 'finance' : 'procurement';
        for (const person of await tx.listPeopleByRole(targetRole)) recipients.add(person.id);
        if (target.payload.department) for (const person of await tx.listPeopleByDepartment(String(target.payload.department))) recipients.add(person.id);
        for (const recipient of recipients) await tx.notify(recipient, `leadership-${input.actionType}-required`, input.actionType === 'explanation' ? 'Leadership explanation requested' : 'Corrective action required', input.instruction, 'leadership-action', key);
        return record;
      });
      return res.status(201).json({ action });
    } catch (reason) { return error(res, reason); }
  });

  app.patch('/api/leadership/actions/:key/resolve', async (req, res) => {
    if (!req.user || !req.user.roles.includes('second_leader')) return res.status(403).json({ error: 'Only the Second Leader may resolve leadership actions' });
    try {
      const input = z.object({ resolution: z.string().trim().min(8).max(1200), expectedVersion: z.number().int().positive() }).strict().parse(req.body);
      const key = Array.isArray(req.params.key) ? req.params.key[0] : req.params.key;
      const existing = await repo.getRecord('leadership-action', key);
      if (!existing) return res.status(404).json({ error: 'Leadership action not found' });
      if (existing.payload.status !== 'open') return res.status(409).json({ error: 'Leadership action is already resolved' });
      const target = await repo.getRecord(String(existing.payload.module), String(existing.payload.recordKey));
      const action = await repo.withTransaction(async tx => {
        const resolved = await tx.putRecord('leadership-action', key, { ...existing.payload, status: 'resolved', resolution: input.resolution, resolvedBy: req.user!.id, resolvedAt: new Date().toISOString() }, req.user!.id, input.expectedVersion);
        await tx.audit(req.user!.id, 'leadership-action-resolved', String(existing.payload.module), String(existing.payload.recordKey), hash({ actionKey: key, resolution: input.resolution }));
        if (target) {
          const recipients = new Set([String(target.payload.responsibleOfficerId ?? ''), String(target.payload.requestedBy ?? ''), String(target.payload.requesterId ?? '')].filter(Boolean));
          for (const recipient of recipients) await tx.notify(recipient, 'leadership-action-resolved', 'Leadership action resolved', input.resolution, 'leadership-action', key);
        }
        return resolved;
      });
      return res.json({ action });
    } catch (reason) { return error(res, reason); }
  });

  app.get('/api/leadership/team', leaderOnly, async (req, res) => {
    try {
      const query = String(req.query.query ?? '').trim().toLowerCase();
      const role = String(req.query.role ?? '').trim();
      const department = String(req.query.department ?? '').trim();
      const page = Math.max(1, Number(req.query.page ?? 1) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 25) || 25));
      const rolePool = role ? await repo.listPeopleByRole(role) : (await Promise.all(leaders.map(item => repo.listPeopleByRole(item)))).flat();
      const unique = new Map(rolePool.map(person => [person.id, person]));
      const filtered = [...unique.values()].filter(person => (!query || `${person.name} ${person.email}`.toLowerCase().includes(query)) && (!department || person.department?.toLowerCase() === department.toLowerCase()));
      const start = (page - 1) * pageSize;
      return res.json({ page, pageSize, total: filtered.length, members: filtered.slice(start, start + pageSize).map(({ passwordHash: _passwordHash, ...person }) => person) });
    } catch (reason) { return error(res, reason); }
  });

  app.get('/api/iso/records', leaderOnly, async (_req, res) => { try { return res.json({ records: await repo.listRecords('iso-quality') }); } catch (reason) { return error(res, reason); } });
  app.post('/api/iso/records', leaderOnly, async (req, res) => {
    try {
      const input = isoSchema.parse(req.body);
      const year = input.referenceDate ? Number(input.referenceDate.slice(0, 4)) : undefined;
      const historical = year !== undefined && year >= 1999 && year <= 2007;
      const record = await repo.putRecord('iso-quality', input.key, { ...input, status: 'open', historical, confirmationRequired: historical, confirmationLabel: historical ? '[INSTITUTIONAL CONFIRMATION REQUIRED]' : undefined, createdBy: req.user!.id }, req.user!.id);
      await repo.audit(req.user!.id, 'iso-record-created', 'iso-quality', record.id, hash(record.payload));
      return res.status(201).json({ record });
    } catch (reason) { return error(res, reason); }
  });

  app.get('/api/construction/projects', async (req, res) => {
    if (!req.user || !hasRole(req.user, ['first_dean', 'second_leader', 'third_dean', 'teacher', 'procurement'])) return res.status(403).json({ error: 'Construction workflow permission denied' });
    try { return res.json({ projects: await repo.listRecords('construction-project') }); } catch (reason) { return error(res, reason); }
  });
  app.post('/api/construction/projects', async (req, res) => {
    if (!req.user || !hasRole(req.user, ['first_dean', 'second_leader', 'third_dean', 'teacher'])) return res.status(403).json({ error: 'Construction creation permission denied' });
    try {
      const input = constructionSchema.parse(req.body);
      const record = await repo.putRecord('construction-project', input.key, { ...input, stage: 'planned', status: 'open', ownerId: req.user!.id, financeBudgetKey: `construction-budget-${input.key}`, procurementKey: `construction-procurement-${input.key}` }, req.user!.id);
      await repo.audit(req.user!.id, 'construction-project-created', 'construction-project', record.id, hash(record.payload));
      return res.status(201).json({ project: record });
    } catch (reason) { return error(res, reason); }
  });
  app.patch('/api/construction/projects/:key/stage', async (req, res) => {
    if (!req.user || !hasRole(req.user, ['first_dean', 'second_leader', 'third_dean', 'teacher', 'procurement'])) return res.status(403).json({ error: 'Construction transition permission denied' });
    try {
      const input = z.object({ stage: z.enum(constructionStages), expectedVersion: z.number().int().positive() }).strict().parse(req.body);
      const existing = await repo.getRecord('construction-project', req.params.key);
      if (!existing) return res.status(404).json({ error: 'Construction project not found' });
      if (existing.version !== input.expectedVersion) return res.status(409).json({ error: 'Record changed; reload before retrying' });
      if (existing.payload.ownerId !== req.user!.id && !hasRole(req.user, leaders)) return res.status(403).json({ error: 'Only the owner or a leader can transition this project' });
      const currentIndex = constructionStages.indexOf(String(existing.payload.stage) as typeof constructionStages[number]);
      const nextIndex = constructionStages.indexOf(input.stage);
      if (nextIndex !== currentIndex + 1) return res.status(409).json({ error: `Construction workflow must advance sequentially from ${existing.payload.stage}` });
      const updated = await repo.putRecord('construction-project', existing.recordKey, { ...existing.payload, stage: input.stage, lastTransitionBy: req.user!.id, lastTransitionAt: new Date().toISOString() }, req.user!.id, existing.version);
      await repo.audit(req.user!.id, `construction-stage-${existing.payload.stage}-to-${input.stage}`, 'construction-project', updated.id, hash({ before: existing.payload, after: updated.payload }));
      return res.json({ project: updated });
    } catch (reason) { return error(res, reason); }
  });
  app.post('/api/construction/projects/:key/evidence', async (req, res) => {
    if (!req.user || !hasRole(req.user, ['first_dean', 'second_leader', 'third_dean', 'teacher', 'procurement'])) return res.status(403).json({ error: 'Construction evidence permission denied' });
    try {
      const input = evidenceSchema.parse(req.body); const existing = await repo.getRecord('construction-project', req.params.key); if (!existing) return res.status(404).json({ error: 'Construction project not found' });
      const evidenceRecord = await repo.putRecord('construction-evidence', `${req.params.key}-${randomUUID()}`, { projectKey: req.params.key, ...input, submittedBy: req.user!.id, submittedAt: new Date().toISOString() }, req.user!.id);
      await repo.audit(req.user!.id, 'construction-evidence-added', 'construction-project', existing.id, hash(evidenceRecord.payload));
      return res.status(201).json({ evidence: evidenceRecord });
    } catch (reason) { return error(res, reason); }
  });
}
