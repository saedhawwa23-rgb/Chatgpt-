import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Express, Request, Response } from 'express';
import type { Repository } from './repository.js';
import type { AuthUser } from './types.js';

declare global { namespace Express { interface Request { user?: AuthUser } } }

const keySchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,80}$/);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Must be a valid calendar date');
const requestItemSchema = z.object({
  name: z.string().trim().min(2).max(200),
  specification: z.string().trim().min(3).max(1200),
  quantity: z.number().positive().max(1_000_000),
  unit: z.string().trim().min(1).max(40),
}).strict();
const departmentRequestSchema = z.object({
  key: keySchema,
  requestType: z.enum(['material', 'equipment', 'service']),
  title: z.string().trim().min(3).max(200),
  projectKey: z.string().trim().min(1).max(120),
  activityKey: z.string().trim().min(1).max(120),
  activityTitle: z.string().trim().min(3).max(200),
  items: z.array(requestItemSchema).min(1).max(30),
  justification: z.string().trim().min(10).max(2000),
  requiredAt: dateSchema,
  estimatedAmount: z.number().positive().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
}).strict().refine(value => value.estimatedAmount === undefined || value.currency !== undefined, { message: 'Currency is required when an estimated amount is supplied', path: ['currency'] });

const quoteSchema = z.object({
  supplierId: z.string().trim().min(1).max(120),
  quoteReference: z.string().trim().min(2).max(120),
  amount: z.number().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  validUntil: dateSchema.optional(),
  notes: z.string().trim().max(1000).optional(),
}).strict();
const procurementDetailsSchema = z.object({
  expectedVersion: z.number().int().positive(),
  responsibleOfficerId: z.string().trim().min(1).max(120).optional(),
  dueAt: z.string().datetime().optional(),
  delayReason: z.string().trim().min(3).max(1200).optional(),
  quote: quoteSchema.optional(),
  supplierId: z.string().trim().min(1).max(120).optional(),
  outcome: z.enum(['cancelled', 'failed']).optional(),
  outcomeReason: z.string().trim().min(3).max(1200).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.outcome && !value.outcomeReason) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['outcomeReason'], message: 'A reason is required for cancellation or failure' });
});
const paymentSchema = z.object({
  key: keySchema,
  budgetKey: keySchema,
  amount: z.number().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  purpose: z.string().trim().min(5).max(1000),
  paymentReference: z.string().trim().min(2).max(120),
  paidAt: dateSchema,
}).strict();

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hasRole = (user: AuthUser, roles: string[]) => user.roles.includes('admin') || user.roles.some(role => roles.includes(role));
const routeParam = (req: Request, key: string) => { const value = req.params[key]; return Array.isArray(value) ? value[0] : value; };
const errorResponse = (res: Response, error: unknown) => {
  if (error instanceof z.ZodError) return res.status(400).json({ error: 'Validation failed', details: error.flatten() });
  if (error instanceof Error && error.message === 'VERSION_CONFLICT') return res.status(409).json({ error: 'Record changed; reload before retrying' });
  if (error instanceof Error && error.message === 'RECORD_EXISTS') return res.status(409).json({ error: 'A record with this key already exists' });
  console.error(error);
  return res.status(500).json({ error: 'Internal server error' });
};

async function notifyUsers(repo: Repository, ids: string[], kind: string, title: string, body: string, entityType: string, entityId: string) {
  for (const id of [...new Set(ids.filter(Boolean))]) await repo.notify(id, kind, title, body, entityType, entityId);
}

async function notifyDepartmentAndProcurement(repo: Repository, input: {
  requesterId?: string;
  department?: string;
  kind: string;
  title: string;
  body: string;
  entityType: string;
  entityId: string;
}) {
  const [departmentPeople, procurementPeople] = await Promise.all([
    input.department ? repo.listPeopleByDepartment(input.department) : Promise.resolve([]),
    repo.listPeopleByRole('procurement'),
  ]);
  await notifyUsers(repo, [input.requesterId ?? '', ...departmentPeople.map(person => person.id), ...procurementPeople.map(person => person.id)], input.kind, input.title, input.body, input.entityType, input.entityId);
}

export function registerProcurementPhaseGRoutes(app: Express, repo: Repository) {
  const departmentReaders = ['student', 'teacher', 'procurement', 'finance', 'lab_manager', 'second_leader', 'third_dean', 'first_dean'];
  const financeReaders = ['finance', 'procurement', 'second_leader', 'first_dean'];

  app.get('/api/department-requests', async (req, res) => {
    if (!req.user || !hasRole(req.user, departmentReaders)) return res.status(403).json({ error: 'Department request access denied' });
    try {
      const rows = await repo.listRecords('department-request');
      const broadRead = hasRole(req.user, ['procurement', 'finance', 'second_leader', 'third_dean', 'first_dean']);
      return res.json({ requests: broadRead ? rows : rows.filter(row => row.payload.requesterId === req.user!.id || (req.user!.department && row.payload.department === req.user!.department)) });
    } catch (error) { return errorResponse(res, error); }
  });

  app.post('/api/department-requests', async (req, res) => {
    if (!req.user || !hasRole(req.user, ['teacher', 'student', 'lab_manager', 'procurement', 'second_leader', 'third_dean'])) return res.status(403).json({ error: 'Department request submission denied' });
    if (!req.user.department?.trim()) return res.status(400).json({ error: 'Your account must have a department before submitting a department request' });
    try {
      const input = departmentRequestSchema.parse(req.body);
      const project = await repo.getRecord('project-accountability-project', input.projectKey);
      if (!project) return res.status(404).json({ error: 'Linked project not found' });
      const sameDepartment = String(project.payload.department ?? '').toLowerCase() === req.user.department.toLowerCase();
      if (project.payload.ownerId !== req.user.id && !sameDepartment && !hasRole(req.user, ['second_leader', 'third_dean'])) return res.status(403).json({ error: 'Request must be linked to a project you own or to a project in your department' });
      const projectActivities = Array.isArray(project.payload.activities) ? project.payload.activities : undefined;
      if (projectActivities && !projectActivities.some(activity => activity && typeof activity === 'object' && String((activity as Record<string, unknown>).key ?? (activity as Record<string, unknown>).activityKey ?? '') === input.activityKey)) {
        return res.status(400).json({ error: 'Activity key is not part of the linked project' });
      }
      const procurementKey = `department-${input.key}`;
      const now = new Date().toISOString();
      const estimate = input.estimatedAmount ?? 0;
      const currency = input.currency ?? 'UNSPECIFIED';
      const result = await repo.withTransaction(async tx => {
        if (await tx.getRecord('department-request', input.key) || await tx.getRecord('procurement-management', procurementKey)) throw new Error('RECORD_EXISTS');
        const request = await tx.putRecord('department-request', input.key, {
          ...input,
          department: req.user!.department,
          requesterId: req.user!.id,
          projectTitle: String(project.payload.title ?? input.projectKey),
          procurementKey,
          status: 'submitted',
          procurementStage: 'request',
          financeStatus: 'not-requested',
          paidAmount: 0,
          createdAt: now,
          updatedAt: now,
        }, req.user!.id);
        const requisition = await tx.putRecord('procurement-management', procurementKey, {
          key: procurementKey,
          title: input.title,
          justification: input.justification,
          amount: estimate,
          currency,
          stage: 'request',
          requestedBy: req.user!.id,
          department: req.user!.department,
          requestType: input.requestType,
          items: input.items,
          projectKey: input.projectKey,
          activityKey: input.activityKey,
          activityTitle: input.activityTitle,
          requiredAt: input.requiredAt,
          estimatedAmount: input.estimatedAmount,
          sourceDepartmentRequestKey: input.key,
          departmentRequestKey: input.key,
          quotes: [],
          createdAt: now,
          updatedAt: now,
        }, req.user!.id);
        await tx.audit(req.user!.id, 'department-request-submitted', 'department-request', request.id, digest(request.payload));
        await tx.audit(req.user!.id, 'department-request-procurement-queued', 'procurement-requisition', requisition.id, digest({ departmentRequestKey: input.key, projectKey: input.projectKey, activityKey: input.activityKey }));
        const [departmentPeople, procurementPeople] = await Promise.all([tx.listPeopleByDepartment(req.user!.department), tx.listPeopleByRole('procurement')]);
        await notifyUsers(tx, [req.user!.id, ...departmentPeople.map(person => person.id), ...procurementPeople.map(person => person.id)], 'department-request-submitted', 'New department request', `${req.user!.department}: ${input.title} is in the Procurement queue.`, 'department-request', input.key);
        return { request, requisition };
      });
      return res.status(201).json(result);
    } catch (error) { return errorResponse(res, error); }
  });

  app.patch('/api/procurement/requisitions/:key/details', async (req, res) => {
    if (!req.user || !hasRole(req.user, ['procurement'])) return res.status(403).json({ error: 'Only Procurement officers can update procurement records' });
    try {
      const input = procurementDetailsSchema.parse(req.body);
      const key = routeParam(req, 'key');
      const existing = await repo.getRecord('procurement-management', key);
      if (!existing) return res.status(404).json({ error: 'Procurement record not found' });
      if (input.supplierId) {
        const supplier = await repo.getRecord('supplier-intelligence', input.supplierId);
        if (!supplier || supplier.payload.verificationStatus !== 'verified') return res.status(409).json({ error: 'A verified supplier is required' });
      }
      let quote: Record<string, unknown> | undefined;
      if (input.quote) {
        const supplier = await repo.getRecord('supplier-intelligence', input.quote.supplierId);
        if (!supplier || supplier.payload.verificationStatus !== 'verified') return res.status(409).json({ error: 'Quotes can only be recorded for verified suppliers' });
        quote = { ...input.quote, supplierName: supplier.payload.name, recordedBy: req.user.id, recordedAt: new Date().toISOString() };
      }
      if (input.responsibleOfficerId) {
        const officer = await repo.findPersonById(input.responsibleOfficerId);
        if (!officer?.active || !officer.roles.includes('procurement')) return res.status(400).json({ error: 'Responsible officer must be an active Procurement user' });
      }
      const now = new Date().toISOString();
      const delayEvents = [...(Array.isArray(existing.payload.delayEvents) ? existing.payload.delayEvents : []), ...(input.delayReason ? [{ reason: input.delayReason, recordedBy: req.user.id, recordedAt: now }] : [])];
      const reopensEscalation = Boolean(existing.payload.escalationClosedAt && (input.delayReason || input.dueAt));
      const updated = await repo.withTransaction(async tx => {
        const payload: Record<string, unknown> = {
          ...existing.payload,
          ...(input.responsibleOfficerId ? { responsibleOfficerId: input.responsibleOfficerId } : {}),
          ...(input.dueAt ? { dueAt: input.dueAt } : {}),
          ...(input.delayReason ? { delayReason: input.delayReason, delayEvents } : {}),
          ...(input.supplierId ? { supplierId: input.supplierId } : {}),
          ...(quote ? { quotes: [...(Array.isArray(existing.payload.quotes) ? existing.payload.quotes : []), quote] } : {}),
          ...(reopensEscalation ? { escalationClosedAt: null, escalationResolution: null, escalationResolvedBy: null, lastEscalationLevel: 0, lastEscalatedAt: null, escalationReopenedAt: now, escalationReopenedBy: req.user!.id } : {}),
          ...(input.outcome ? { stage: 'closure', outcome: input.outcome, outcomeReason: input.outcomeReason, outcomeBy: req.user!.id, outcomeAt: now } : {}),
          updatedAt: now,
          detailsUpdatedBy: req.user!.id,
          detailsUpdatedAt: now,
        };
        const row = await tx.putRecord('procurement-management', key, payload, req.user!.id, input.expectedVersion);
        await tx.audit(req.user!.id, input.outcome ? `procurement-${input.outcome}` : 'procurement-record-updated', 'procurement-requisition', row.id, digest({ before: existing.payload, after: row.payload }));
        if (reopensEscalation) await tx.audit(req.user!.id, 'procurement-escalation-reopened', 'procurement-requisition', row.id, digest({ reason: input.delayReason ?? 'deadline-updated', at: now }));
        const requestKey = String(existing.payload.departmentRequestKey ?? '');
        if (requestKey) {
          const departmentRequest = await tx.getRecord('department-request', requestKey);
          if (departmentRequest) {
            const terminalStatus = input.outcome ? input.outcome : undefined;
            const requestUpdated = await tx.putRecord('department-request', requestKey, {
              ...departmentRequest.payload,
              ...(input.outcome ? { status: terminalStatus, procurementOutcome: input.outcome, outcomeReason: input.outcomeReason } : {}),
              ...(input.delayReason ? { delayReason: input.delayReason } : {}),
              procurementStage: String(payload.stage ?? departmentRequest.payload.procurementStage),
              updatedAt: now,
            }, req.user!.id, departmentRequest.version);
            await tx.audit(req.user!.id, input.outcome ? `department-request-procurement-${input.outcome}` : input.delayReason ? 'department-request-delay-recorded' : 'department-request-procurement-details-updated', 'department-request', requestUpdated.id, digest({ before: departmentRequest.payload, after: requestUpdated.payload }));
            await notifyDepartmentAndProcurement(tx, { requesterId: String(requestUpdated.payload.requesterId ?? ''), department: String(requestUpdated.payload.department ?? ''), kind: input.outcome ? `procurement-${input.outcome}` : input.delayReason ? 'procurement-delay-recorded' : 'procurement-record-updated', title: input.outcome ? `Request ${input.outcome}` : input.delayReason ? 'Procurement delay recorded' : 'Procurement record updated', body: input.outcome ? `${String(requestUpdated.payload.title)}: ${input.outcomeReason}` : input.delayReason ? `${String(requestUpdated.payload.title)}: ${input.delayReason}` : `${String(requestUpdated.payload.title)} procurement details were updated.`, entityType: 'department-request', entityId: requestKey });
          }
        }
        return row;
      });
      return res.json({ record: updated });
    } catch (error) { return errorResponse(res, error); }
  });

  app.get('/api/finance/payments', async (req, res) => {
    if (!req.user || !hasRole(req.user, financeReaders)) return res.status(403).json({ error: 'Finance payment access denied' });
    try { return res.json({ records: await repo.listRecords('finance-payment') }); } catch (error) { return errorResponse(res, error); }
  });

  app.post('/api/finance/payments', async (req, res) => {
    if (!req.user || !hasRole(req.user, ['finance', 'second_leader'])) return res.status(403).json({ error: 'Only Finance officers or authorized leaders can record payments' });
    try {
      const input = paymentSchema.parse(req.body);
      if (await repo.getRecord('finance-payment', input.key)) return res.status(409).json({ error: 'Payment key already exists' });
      const budget = await repo.getRecord('finance-budget-request', input.budgetKey);
      if (!budget) return res.status(404).json({ error: 'Budget request not found' });
      if (budget.payload.status !== 'approved') return res.status(409).json({ error: 'Payment requires an approved budget' });
      if (budget.payload.currency !== input.currency) return res.status(409).json({ error: 'Payment currency must match the approved budget' });
      const alreadyPaid = Number(budget.payload.paidAmount ?? 0);
      const committed = Number(budget.payload.committedAmount ?? budget.payload.amount ?? 0);
      const available = Number(budget.payload.budgetAvailableAmount ?? Number.POSITIVE_INFINITY);
      if (alreadyPaid + input.amount > available) return res.status(409).json({ error: 'Payment exceeds the approved available budget balance' });
      if (alreadyPaid + input.amount > committed) return res.status(409).json({ error: 'Payment exceeds the remaining commitment' });
      const now = new Date().toISOString();
      const result = await repo.withTransaction(async tx => {
        if (await tx.getRecord('finance-payment', input.key)) throw new Error('RECORD_EXISTS');
        const payment = await tx.putRecord('finance-payment', input.key, {
          ...input,
          procurementKey: budget.payload.procurementKey ?? null,
          departmentRequestKey: budget.payload.departmentRequestKey ?? null,
          recordedBy: req.user!.id,
          recordedAt: now,
        }, req.user!.id);
        const updatedBudget = await tx.putRecord('finance-budget-request', budget.recordKey, {
          ...budget.payload,
          paidAmount: alreadyPaid + input.amount,
          lastPaymentAt: input.paidAt,
          lastPaymentReference: input.paymentReference,
          updatedAt: now,
        }, req.user!.id, budget.version);
        await tx.audit(req.user!.id, 'finance-payment-recorded', 'finance-payment', payment.id, digest(payment.payload));
        const procurementKey = String(budget.payload.procurementKey ?? '');
        let requestPayload: Record<string, unknown> | undefined;
        if (procurementKey) {
          const procurement = await tx.getRecord('procurement-management', procurementKey);
          if (procurement) {
            await tx.putRecord('procurement-management', procurementKey, { ...procurement.payload, paidAmount: alreadyPaid + input.amount, lastPaymentAt: input.paidAt }, req.user!.id, procurement.version);
            await tx.audit(req.user!.id, 'procurement-payment-linked', 'procurement-requisition', procurement.id, digest({ paymentKey: input.key, amount: input.amount }));
          }
        }
        const departmentRequestKey = String(budget.payload.departmentRequestKey ?? '');
        if (departmentRequestKey) {
          const departmentRequest = await tx.getRecord('department-request', departmentRequestKey);
          if (departmentRequest) {
            const updatedRequest = await tx.putRecord('department-request', departmentRequestKey, { ...departmentRequest.payload, paidAmount: alreadyPaid + input.amount, lastPaymentAt: input.paidAt, updatedAt: now }, req.user!.id, departmentRequest.version);
            await tx.audit(req.user!.id, 'department-request-finance-payment-linked', 'department-request', updatedRequest.id, digest({ before: departmentRequest.payload, after: updatedRequest.payload }));
            requestPayload = updatedRequest.payload;
          }
        }
        const procurementPeople = await tx.listPeopleByRole('procurement');
        const departmentPeople = requestPayload?.department ? await tx.listPeopleByDepartment(String(requestPayload.department)) : [];
        const recipientIds = [String(budget.payload.requestedBy ?? ''), ...procurementPeople.map(person => person.id), ...departmentPeople.map(person => person.id)];
        await notifyUsers(tx, recipientIds, 'finance-payment-recorded', 'Finance payment recorded', `${input.paymentReference}: ${input.amount} ${input.currency} recorded against ${input.budgetKey}.`, 'finance-payment', input.key);
        return { payment, budget: updatedBudget };
      });
      return res.status(201).json(result);
    } catch (error) { return errorResponse(res, error); }
  });
}
