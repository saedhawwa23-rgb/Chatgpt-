import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Express, Response } from 'express';
import type { Repository, RecordRow } from './repository.js';
import type { AuthUser } from './types.js';

declare global { namespace Express { interface Request { user?: AuthUser } } }
const POLICY_MODULE = 'escalation-policy';
const POLICY_KEY = 'institutional-procurement-finance';
const officeRoles = ['first_dean', 'second_leader', 'third_dean', 'finance', 'procurement'] as const;
const leaderRoles = ['first_dean', 'second_leader', 'third_dean'];
const policySchema = z.object({
  financeInitialDeadlineHours: z.number().positive().max(87600),
  levels: z.array(z.object({ level: z.number().int().positive().max(10), afterHours: z.number().nonnegative().max(87600), notifyRoles: z.array(z.enum(officeRoles)).min(1) }).strict()).min(1).max(10),
}).strict().superRefine((value, ctx) => {
  const levels = value.levels;
  const ids = new Set(levels.map(level => level.level));
  if (ids.size !== levels.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['levels'], message: 'Escalation levels must be unique' });
  for (let i = 1; i < levels.length; i++) if (levels[i].level <= levels[i - 1].level || levels[i].afterHours < levels[i - 1].afterHours) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['levels', i], message: 'Levels must be ordered by level and nondecreasing elapsed hours' });
  if (!levels.some(level => level.notifyRoles.some(role => leaderRoles.includes(role)))) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['levels'], message: 'At least one configured escalation level must notify an institutional leader' });
});
const resolutionSchema = z.object({ resolution: z.string().trim().min(8).max(1200), expectedVersion: z.number().int().positive() }).strict();
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const deny = (res: Response) => res.status(403).json({ error: 'Escalation permission denied' });
const allowedLeader = (user: AuthUser) => user.roles.some(role => leaderRoles.includes(role));

type OverdueItem = { module: 'procurement-management' | 'finance-budget-request'; recordKey: string; title: string; responsibleOffice: 'Procurement' | 'Finance'; responsibleOfficerId: string | null; responsibleOfficerName: string; department?: string; reason: string; originalDeadlineAt: string; overdueSeconds: number; lastEscalationLevel: number; version: number; status: string; requestedBy?: string };
function deadlineOf(row: RecordRow, financeInitialDeadlineHours?: number): string | undefined {
  const value = row.payload.dueAt ?? row.payload.deadlineAt;
  if (typeof value === 'string' && Number.isFinite(Date.parse(value))) return new Date(value).toISOString();
  if (row.module === 'procurement-management' && typeof row.payload.requiredAt === 'string') {
    const date = new Date(`${row.payload.requiredAt}T00:00:00.000Z`);
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  if (row.module === 'finance-budget-request' && financeInitialDeadlineHours !== undefined) {
    const created = Date.parse(row.payload.createdAt as string || row.createdAt);
    if (Number.isFinite(created)) return new Date(created + financeInitialDeadlineHours * 3600000).toISOString();
  }
  return undefined;
}
async function collectOverdue(repo: Repository, policy?: RecordRow | null, now = Date.now()): Promise<OverdueItem[]> {
  const financeHours = typeof policy?.payload.financeInitialDeadlineHours === 'number' ? policy.payload.financeInitialDeadlineHours : undefined;
  const rows = [...await repo.listRecords('procurement-management'), ...await repo.listRecords('finance-budget-request')];
  const items: OverdueItem[] = [];
  for (const row of rows) {
    if (row.module === 'procurement-management' && (row.payload.stage === 'closure' || row.payload.outcome === 'cancelled' || row.payload.outcome === 'failed')) continue;
    if (row.module === 'finance-budget-request' && row.payload.status !== 'pending') continue;
    if (row.payload.escalationClosedAt) continue;
    const deadline = deadlineOf(row, financeHours);
    if (!deadline) continue;
    const overdueSeconds = Math.floor((now - Date.parse(deadline)) / 1000);
    if (overdueSeconds <= 0) continue;
    const responsibleOffice = row.module === 'procurement-management' ? 'Procurement' : 'Finance';
    const officerId = String(row.payload.responsibleOfficerId ?? row.payload.assignedOfficerId ?? '') || null;
    const person = officerId ? await repo.findPersonById(officerId) : null;
    items.push({
      module: row.module as OverdueItem['module'], recordKey: row.recordKey,
      title: String(row.payload.title ?? row.recordKey), responsibleOffice,
      responsibleOfficerId: officerId, responsibleOfficerName: person?.name ?? (officerId ? 'Officer not found' : 'Unassigned'),
      department: String(row.payload.department ?? '') || undefined,
      reason: String(row.payload.delayReason ?? row.payload.outcomeReason ?? row.payload.escalationDelayReason ?? 'No delay reason recorded'),
      originalDeadlineAt: deadline, overdueSeconds, lastEscalationLevel: Number(row.payload.lastEscalationLevel ?? 0),
      version: row.version, status: String(row.payload.status ?? row.payload.stage ?? ''),
      requestedBy: String(row.payload.requestedBy ?? row.payload.requesterId ?? '') || undefined,
    });
  }
  return items.sort((a, b) => a.originalDeadlineAt.localeCompare(b.originalDeadlineAt));
}
function canViewItem(user: AuthUser, item: OverdueItem): boolean {
  if (user.roles.some(role => ['first_dean', 'second_leader'].includes(role))) return true;
  if (user.roles.includes('procurement')) return item.module === 'procurement-management';
  if (user.roles.includes('finance')) return item.module === 'finance-budget-request';
  return (!!user.department && item.department?.toLowerCase() === user.department.toLowerCase()) || item.requestedBy === user.id;
}

export function registerEscalationRoutes(app: Express, repo: Repository) {
  app.get('/api/escalations/policy', async (req, res) => {
    if (!req.user || !allowedLeader(req.user)) return deny(res);
    try { return res.json({ policy: await repo.getRecord(POLICY_MODULE, POLICY_KEY), confirmationRequired: true, confirmationLabel: '[INSTITUTIONAL CONFIRMATION REQUIRED]' }); } catch (error) { console.error(error); return res.status(500).json({ error: 'Unable to load escalation policy' }); }
  });
  app.put('/api/escalations/policy', async (req, res) => {
    if (!req.user || !req.user.roles.includes('first_dean')) return deny(res);
    try {
      const input = policySchema.parse(req.body);
      const existing = await repo.getRecord(POLICY_MODULE, POLICY_KEY);
      const payload = { ...input, confirmationRequired: true, confirmationLabel: '[INSTITUTIONAL CONFIRMATION REQUIRED]', configuredBy: req.user.id, configuredAt: new Date().toISOString() };
      const policy = await repo.putRecord(POLICY_MODULE, POLICY_KEY, payload, req.user.id, existing?.version);
      await repo.audit(req.user.id, 'escalation-policy-configured', POLICY_MODULE, policy.id, digest(payload));
      return res.json({ policy, confirmationRequired: true });
    } catch (error) { if (error instanceof z.ZodError) return res.status(400).json({ error: 'Validation failed', details: error.flatten() }); if (error instanceof Error && error.message === 'VERSION_CONFLICT') return res.status(409).json({ error: 'Escalation policy changed; reload before retrying' }); console.error(error); return res.status(500).json({ error: 'Unable to save escalation policy' }); }
  });
  app.get('/api/escalations/overdue', async (req, res) => {
    if (!req.user || !req.user.roles.some(role => ['first_dean', 'second_leader', 'third_dean', 'procurement', 'finance', 'teacher'].includes(role))) return deny(res);
    try {
      const policy = await repo.getRecord(POLICY_MODULE, POLICY_KEY);
      const items = (await collectOverdue(repo, policy)).filter(item => canViewItem(req.user!, item));
      return res.json({ items, policyConfigured: !!policy, confirmationRequired: true, confirmationLabel: '[INSTITUTIONAL CONFIRMATION REQUIRED]' });
    } catch (error) { console.error(error); return res.status(500).json({ error: 'Unable to load overdue items' }); }
  });
  app.post('/api/escalations/procurement-finance/run', async (req, res) => {
    if (!req.user || !req.user.roles.some(role => ['first_dean', 'second_leader', 'procurement', 'finance'].includes(role))) return deny(res);
    try {
      const policy = await repo.getRecord(POLICY_MODULE, POLICY_KEY);
      if (!policy) return res.status(409).json({ error: 'Configure the escalation timers before running escalation.' });
      const levels = policy.payload.levels as { level: number; afterHours: number; notifyRoles: string[] }[];
      const due = await collectOverdue(repo, policy);
      let notified = 0;
      for (const item of due) {
        const selected = [...levels].reverse().find(level => item.overdueSeconds / 3600 >= level.afterHours);
        if (!selected || item.lastEscalationLevel >= selected.level) continue;
        const current = await repo.getRecord(item.module, item.recordKey);
        if (!current || current.version !== item.version) continue;
        const updated = await repo.withTransaction(async tx => {
          const row = await tx.putRecord(item.module, item.recordKey, { ...current.payload, lastEscalationLevel: selected.level, lastEscalatedAt: new Date().toISOString(), lastEscalationBy: req.user!.id }, req.user!.id, current.version);
          await tx.audit(req.user!.id, `procurement-finance-escalated-level-${selected.level}`, item.module, row.id, digest({ recordKey: item.recordKey, deadline: item.originalDeadlineAt, overdueSeconds: item.overdueSeconds, reason: item.reason, level: selected.level }));
          const recipients = new Set<string>();
          if (item.requestedBy) recipients.add(item.requestedBy);
          if (item.responsibleOfficerId) recipients.add(item.responsibleOfficerId);
          if (item.department) for (const person of await tx.listPeopleByDepartment(item.department)) recipients.add(person.id);
          for (const role of selected.notifyRoles) for (const person of await tx.listPeopleByRole(role)) recipients.add(person.id);
          const title = `${item.responsibleOffice} item overdue — level ${selected.level}`;
          const body = `${item.title}: ${item.reason}. Original deadline ${item.originalDeadlineAt}; overdue ${Math.floor(item.overdueSeconds / 3600)} hours.`;
          for (const recipient of recipients) await tx.notify(recipient, 'procurement-finance-escalation', title, body, item.module, item.recordKey);
          return row;
        });
        if (updated) notified += 1;
      }
      return res.json({ status: 'completed', notified, scanned: due.length, policyVersion: policy.version, confirmationRequired: true });
    } catch (error) { console.error(error); return res.status(500).json({ error: 'Unable to run procurement/finance escalations' }); }
  });
  app.patch('/api/escalations/:module/:key/resolution', async (req, res) => {
    if (!req.user || !req.user.roles.some(role => ['first_dean', 'second_leader'].includes(role))) return deny(res);
    try {
      const input = resolutionSchema.parse(req.body);
      const module = String(req.params.module); const key = String(req.params.key);
      if (!['procurement-management', 'finance-budget-request'].includes(module)) return res.status(400).json({ error: 'Unsupported escalation target' });
      const existing = await repo.getRecord(module, key);
      if (!existing) return res.status(404).json({ error: 'Escalation target not found' });
      const updated = await repo.withTransaction(async tx => {
        const record = await tx.putRecord(module, key, { ...existing.payload, escalationClosedAt: new Date().toISOString(), escalationResolution: input.resolution, escalationResolvedBy: req.user!.id }, req.user!.id, input.expectedVersion);
        await tx.audit(req.user!.id, 'procurement-finance-escalation-resolved', module, record.id, digest({ resolution: input.resolution, before: existing.payload, after: record.payload }));
        const recipients = new Set([String(existing.payload.requestedBy ?? existing.payload.requesterId ?? ''), String(existing.payload.responsibleOfficerId ?? '')].filter(Boolean));
        if (existing.payload.department) for (const person of await tx.listPeopleByDepartment(String(existing.payload.department))) recipients.add(person.id);
        for (const recipient of recipients) await tx.notify(recipient, 'procurement-finance-escalation-resolved', 'Escalated item resolved', `${String(existing.payload.title ?? key)}: ${input.resolution}`, module, key);
        return record;
      });
      return res.json({ record: updated });
    } catch (error) { if (error instanceof z.ZodError) return res.status(400).json({ error: 'Validation failed', details: error.flatten() }); if (error instanceof Error && error.message === 'VERSION_CONFLICT') return res.status(409).json({ error: 'Record changed; reload before resolving' }); console.error(error); return res.status(500).json({ error: 'Unable to record escalation resolution' }); }
  });
}
