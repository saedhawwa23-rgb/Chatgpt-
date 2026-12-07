import { createHash } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import type { AuthUser } from './types.js';
import type { Repository, SharedRecordKind, SharedRecordRow } from './repository.js';

const kinds = ['project', 'idea', 'request', 'task', 'contract', 'procurement'] as const;
const metadataSchema = z.object({
  title: z.string().trim().min(3).max(200),
  responsibleDepartment: z.string().trim().min(1).max(160).optional(),
  status: z.string().trim().min(1).max(80).regex(/^[\p{L}\p{N}][\p{L}\p{N} ._:/-]*$/u),
  nextAction: z.string().trim().min(1).max(500),
  deadlineAt: z.string().datetime().optional(),
  delayReason: z.string().trim().max(2000).optional(),
  evidenceRefs: z.array(z.string().trim().min(1).max(240)).max(50).default([])
}).strict();
const createSchema = metadataSchema.extend({
  systemSlug: z.string().min(1).max(80),
  recordKind: z.enum(kinds),
  entityKey: z.string().trim().min(1).max(160)
}).strict();
const handoffSchema = z.object({
  targetSharedRecordId: z.string().uuid(),
  relationship: z.string().trim().min(3).max(80),
  actionRequired: z.boolean().default(false)
}).strict();
const uuidSchema = z.string().uuid();
const evidenceHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

type Access = {
  canAccessSystem(user: AuthUser, systemSlug: string): boolean;
  canReadSystemRecord(user: AuthUser, systemSlug: string, ownerId: string): boolean;
};

function canRead(user: AuthUser, row: SharedRecordRow, access: Access) {
  return access.canAccessSystem(user, row.systemSlug) && access.canReadSystemRecord(user, row.systemSlug, row.ownerId);
}
function mayRecordDepartment(user: AuthUser, department?: string) {
  return !department || user.roles.includes('admin') || (Boolean(user.department) && user.department!.trim().toLowerCase() === department.trim().toLowerCase());
}

export function registerSharedRecordRoutes(app: Express, repo: Repository, access: Access) {
  app.get('/api/shared-records', async (req: Request, res: Response) => {
    try {
      const systemSlug = z.string().min(1).max(80).parse(req.query.systemSlug);
      if (!access.canAccessSystem(req.user!, systemSlug)) return res.status(403).json({ error: 'Institutional permission denied' });
      const rows = await repo.listSharedRecords(systemSlug);
      return res.json({ records: rows.filter(row => canRead(req.user!, row, access)) });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: 'A valid systemSlug query parameter is required' });
      return res.status(500).json({ error: 'Unable to list shared records' });
    }
  });

  app.post('/api/shared-records', async (req: Request, res: Response) => {
    try {
      const input = createSchema.parse(req.body);
      if (!access.canAccessSystem(req.user!, input.systemSlug)) return res.status(403).json({ error: 'Institutional permission denied' });
      if (!mayRecordDepartment(req.user!, input.responsibleDepartment)) {
        return res.status(403).json({ error: 'A user may record only their own department unless an administrator authorizes the entry' });
      }
      const row = await repo.withTransaction(async tx => {
        const created = await tx.createSharedRecord({
          recordKind: input.recordKind as SharedRecordKind,
          systemSlug: input.systemSlug,
          entityKey: input.entityKey,
          title: input.title,
          ownerId: req.user!.id,
          responsibleDepartment: input.responsibleDepartment ?? req.user!.department,
          status: input.status,
          nextAction: input.nextAction,
          deadlineAt: input.deadlineAt,
          delayReason: input.delayReason,
          evidenceRefs: input.evidenceRefs,
          createdBy: req.user!.id
        });
        await tx.audit(req.user!.id, 'shared-record-created', 'shared-record', created.id, evidenceHash(created));
        return created;
      });
      return res.status(201).json({ record: row });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: 'Validation failed', details: error.flatten() });
      if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505') return res.status(409).json({ error: 'A shared record already exists for this system, record kind, and entity key' });
      return res.status(500).json({ error: 'Unable to create shared record' });
    }
  });

  app.patch('/api/shared-records/:id', async (req: Request, res: Response) => {
    try {
      const id = uuidSchema.parse(req.params.id);
      const input = metadataSchema.extend({ expectedVersion: z.number().int().positive() }).strict().parse(req.body);
      const existing = await repo.getSharedRecord(id);
      if (!existing || !canRead(req.user!, existing, access)) return res.status(404).json({ error: 'Shared record not found' });
      if (existing.ownerId !== req.user!.id && !req.user!.roles.includes('admin')) return res.status(403).json({ error: 'Only the record owner or administrator may update shared metadata' });
      if (!mayRecordDepartment(req.user!, input.responsibleDepartment)) {
        return res.status(403).json({ error: 'A user may record only their own department unless an administrator authorizes the entry' });
      }
      const result = await repo.withTransaction(async tx => {
        const updated = await tx.updateSharedRecord({ id, actorId: req.user!.id, allowOwnerOverride: req.user!.roles.includes('admin'), expectedVersion: input.expectedVersion, title: input.title, responsibleDepartment: input.responsibleDepartment ?? existing.responsibleDepartment, status: input.status, nextAction: input.nextAction, deadlineAt: input.deadlineAt, delayReason: input.delayReason, evidenceRefs: input.evidenceRefs });
        await tx.audit(req.user!.id, 'shared-record-updated', 'shared-record', updated.id, evidenceHash({ before: existing, after: updated }));
        return updated;
      });
      return res.json({ record: result });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: 'Validation failed', details: error.flatten() });
      if (error instanceof Error && error.message === 'VERSION_CONFLICT') return res.status(409).json({ error: 'Record changed; reload and verify access before retrying' });
      return res.status(500).json({ error: 'Unable to update shared record' });
    }
  });

  app.post('/api/shared-records/:id/handoffs', async (req: Request, res: Response) => {
    try {
      const sourceId = uuidSchema.parse(req.params.id);
      const input = handoffSchema.parse(req.body);
      const idempotencyKey = req.header('Idempotency-Key');
      if (!idempotencyKey || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{7,159}$/.test(idempotencyKey)) return res.status(400).json({ error: 'A valid Idempotency-Key header (8–160 safe characters) is required' });
      const source = await repo.getSharedRecord(sourceId);
      const target = await repo.getSharedRecord(input.targetSharedRecordId);
      if (!source || !target || !canRead(req.user!, source, access) || !canRead(req.user!, target, access)) return res.status(404).json({ error: 'Source or target shared record not found' });
      if (source.systemSlug === target.systemSlug) return res.status(400).json({ error: 'A handoff must cross institutional systems' });
      const recipientId = input.actionRequired ? target.ownerId : undefined;
      const handoff = await repo.withTransaction(async tx => {
        const created = await tx.createSharedHandoff({ sourceSharedRecordId: source.id, targetSharedRecordId: target.id, relationship: input.relationship, idempotencyKey, requestedBy: req.user!.id, actionRequired: input.actionRequired, recipientId, status: input.actionRequired ? 'action-required' : 'transferred' });
        await tx.audit(req.user!.id, 'shared-record-handoff-created', 'shared-record-handoff', created.id, evidenceHash({ sourceSharedRecordId: source.id, targetSharedRecordId: target.id, relationship: input.relationship, actionRequired: input.actionRequired }));
        if (input.actionRequired && recipientId) await tx.notify(recipientId, 'shared-record-handoff-action-required', 'Cross-system record handoff requires action', `${source.title} was handed off for action on ${target.title}.`, 'shared-record-handoff', created.id);
        return created;
      });
      return res.status(201).json({ handoff });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: 'Validation failed', details: error.flatten() });
      if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505') return res.status(409).json({ error: 'This handoff or idempotency key has already been submitted' });
      return res.status(500).json({ error: 'Unable to create cross-system handoff' });
    }
  });
}
