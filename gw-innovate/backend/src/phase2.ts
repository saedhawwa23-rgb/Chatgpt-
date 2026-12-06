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
      const roleScope = role === 'first_dean' ? 'institution-wide' : role === 'second_leader' ? 'finance, administration, and procurement' : 'technology, innovation, and project performance';
      const records = role === 'second_leader'
        ? [...await repo.listRecords('finance-budget-request'), ...await repo.listRecords('procurement-management')]
        : role === 'third_dean'
          ? [...await repo.listRecords('technology-review'), ...await repo.listRecords('project-accountability-project'), ...await repo.listRecords('innovation-incubation')]
          : [...await repo.listRecords('project-accountability-project'), ...await repo.listRecords('finance-budget-request'), ...await repo.listRecords('procurement-management')];
      return res.json({ dashboard: { ...overview, role, roleScope, visibleRecords: records.length, confirmationNotes: ['Leadership assignment rules are provisionally role-based until the institution confirms department ownership.', 'Overdue items are surfaced from persisted dueAt fields and require configured escalation ownership.'] } });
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
