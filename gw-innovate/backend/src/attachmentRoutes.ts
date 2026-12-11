import express, { Express, NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { AttachmentResourceType, AttachmentRow, Repository } from './repository.js';
import { AuthUser, canonicalSlugToDefinition, moduleRoleAllowlist } from './types.js';
import { MAX_ATTACHMENT_BYTES, validateAttachment } from './attachmentValidation.js';

const idempotencySchema = z.string().uuid();
const aliases: Record<string, string[]> = {
  'project-accountability-project': ['admin','student','first_dean','second_leader','third_dean','teacher'], 'project-accountability-task': ['admin','student','first_dean','second_leader','third_dean','teacher'],
  'finance-budget-request': ['first_dean','second_leader','finance'], 'finance-expenditure': ['first_dean','second_leader','finance'],
  'supplier-intelligence': ['procurement','finance','second_leader'], 'market-price': ['procurement','finance','second_leader'],
  'laboratory-equipment': ['teacher','third_dean','second_leader'], 'laboratory-booking': ['teacher','third_dean','second_leader'], 'testing-record': ['teacher','third_dean','second_leader'],
  'material-request': ['student','teacher','second_leader','third_dean'], 'contract-partnership': ['first_dean','second_leader','finance'], 'contract-milestone': ['first_dean','second_leader','finance'],
  'startup-support-request': ['first_dean','second_leader','teacher','student'], 'mentorship-request': ['student','teacher','third_dean','second_leader'],
  'network-profile': ['student','teacher','third_dean','second_leader'], 'leadership-governance': ['first_dean','second_leader','third_dean'],
  'technology-department': ['admin','second_leader'], 'innovation-idea-mentorship': ['first_dean','second_leader','third_dean','teacher','student'],
  'iso-quality': ['first_dean','second_leader','third_dean'], 'construction-project': ['first_dean','second_leader','third_dean','teacher','procurement']
};

type Access = { resourceType: AttachmentResourceType; resourceKey: string; resourceQualifier?: string };
type AccessCheck = { ok: true; resource: Access } | { ok: false; status: number; message: string };

const publicAttachment = (row: AttachmentRow) => ({ id: row.id, resourceType: row.resourceType, resourceKey: row.resourceKey, resourceQualifier: row.resourceQualifier, fileName: row.fileName, contentType: row.contentType, byteSize: row.byteSize, contentHash: row.contentHash, uploadedBy: row.uploadedBy, scanStatus: row.scanStatus ?? 'released', ...(row.scanStatus === 'quarantined' ? { releaseNotice: '[INSTITUTIONAL CONFIRMATION REQUIRED] No malware scanning or release workflow is approved; this file remains quarantined.' } : {}), createdAt: row.createdAt, downloadUrl: `/api/attachments/${encodeURIComponent(row.id)}/download` });

export function registerAttachmentRoutes(app: Express, repo: Repository, can: (user: AuthUser, roles: string[]) => boolean, canReadCase: (user: AuthUser, systemSlug: string, ownerId: string) => boolean, roleForModule: Record<string, string[]>) {
  const parser = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 0, parts: 1 } }).single('file');
  const checkAccess = async (user: AuthUser, resource: Access): Promise<AccessCheck> => {
    if (resource.resourceType === 'case') {
      const system = resource.resourceQualifier ? canonicalSlugToDefinition[resource.resourceQualifier] : undefined;
      if (!system) return { ok: false, status: 404, message: 'Institutional system not found' };
      if (!can(user, moduleRoleAllowlist[system.slug] ?? [])) return { ok: false, status: 403, message: 'Institutional permission denied' };
      const row = await repo.getDomainCase(system.slug, resource.resourceKey);
      if (!row) return { ok: false, status: 404, message: 'Case not found' };
      const teamMemberIds = system.slug === 'innovation-incubation' && typeof row.data.teamMembers === 'string'
        ? row.data.teamMembers.split(/[\s,;]+/).map(value => value.trim()).filter(Boolean)
        : [];
      const review = system.slug === 'innovation-incubation' ? await repo.getTechnologyReview(row.caseKey) : null;
      const ideaParticipant = row.ownerId === user.id || teamMemberIds.includes(user.id) || review?.assignedReviewerId === user.id;
      const authorizedInnovationStaff = system.slug === 'innovation-incubation' && can(user, ['teacher', 'third_dean', 'second_leader', 'first_dean']);
      if (!canReadCase(user, system.slug, row.ownerId) && !ideaParticipant && !authorizedInnovationStaff) return { ok: false, status: 404, message: 'Case not found' };
      return { ok: true, resource };
    }
    if (resource.resourceType === 'record') {
      const module = resource.resourceQualifier ?? '';
      const roles = roleForModule[module] ?? moduleRoleAllowlist[module] ?? aliases[module];
      if (!roles) return { ok: false, status: 404, message: 'Institutional module not found' };
      if (!can(user, roles)) return { ok: false, status: 403, message: 'Institutional permission denied' };
      const row = await repo.getRecord(module, resource.resourceKey);
      if (!row) return { ok: false, status: 404, message: 'Record not found' };
      if (module === 'project-accountability-project' && row.payload.ownerId !== user.id && !can(user, ['admin','first_dean','second_leader','third_dean','teacher'])) return { ok: false, status: 404, message: 'Project not found' };
      if (module === 'project-accountability-task') {
        const projectKey = typeof row.payload.projectKey === 'string' ? row.payload.projectKey : '';
        const project = projectKey ? await repo.getRecord('project-accountability-project', projectKey) : null;
        const isTaskParty = row.payload.assigneeId === user.id || row.payload.supervisorId === user.id || project?.payload.ownerId === user.id;
        const isAuthorizedSupervisor = can(user, ['admin','first_dean','second_leader','third_dean']);
        if (!isTaskParty && !isAuthorizedSupervisor) return { ok: false, status: 404, message: 'Project task not found' };
      }
      if (module === 'material-request' && row.payload.requesterId !== user.id && !can(user, ['second_leader','third_dean'])) return { ok: false, status: 404, message: 'Material request not found' };
      if (module === 'laboratory-booking' && row.payload.bookedBy !== user.id && !can(user, ['teacher','third_dean','second_leader'])) return { ok: false, status: 404, message: 'Laboratory booking not found' };
      if (module === 'construction-project' && row.payload.ownerId !== user.id && !can(user, ['first_dean','second_leader','third_dean'])) return { ok: false, status: 404, message: 'Construction project not found' };
      return { ok: true, resource };
    }
    if (resource.resourceType === 'conversation') {
      const conversation = await repo.getRecord('communication-conversation', resource.resourceKey);
      if (!conversation || !Array.isArray(conversation.payload.participantIds) || !conversation.payload.participantIds.includes(user.id)) return { ok: false, status: 404, message: 'Conversation not found' };
      return { ok: true, resource };
    }
    if (!can(user, ['student','teacher','first_dean','second_leader'])) return { ok: false, status: 403, message: 'Institutional permission denied' };
    const startup = await repo.getStartup(resource.resourceKey);
    if (!startup || (startup.payload.founderId !== user.id && !can(user, ['first_dean','second_leader']))) return { ok: false, status: 404, message: 'Startup not found' };
    return { ok: true, resource };
  };

  const getResource = (req: Request, type: AttachmentResourceType): Access => type === 'case'
    ? { resourceType: type, resourceKey: String(req.params.caseKey), resourceQualifier: String(req.params.system) }
    : type === 'record'
      ? { resourceType: type, resourceKey: String(req.params.recordKey), resourceQualifier: String(req.params.module) }
      : { resourceType: type, resourceKey: String(req.params.startupKey) };

  const authorize = (type: AttachmentResourceType) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      const resource = getResource(req, type);
      const access = await checkAccess(req.user!, resource);
      if (!access.ok) return res.status(access.status).json({ error: access.message });
      (req as Request & { attachmentResource?: Access }).attachmentResource = resource;
      next();
    } catch (error) { next(error); }
  };

  const registerParent = (path: string, type: AttachmentResourceType) => {
    app.get(path, authorize(type), async (req, res, next) => {
      try {
        const resource = (req as Request & { attachmentResource: Access }).attachmentResource;
        const attachments = await repo.listAttachments(resource.resourceType, resource.resourceKey, resource.resourceQualifier);
        return res.json({ attachments: attachments.map(publicAttachment) });
      } catch (error) { next(error); }
    });
    app.post(path, authorize(type), parser, async (req, res, next) => {
      try {
        const resource = (req as Request & { attachmentResource: Access }).attachmentResource;
        if (!req.file) return res.status(400).json({ error: 'A single file field named "file" is required' });
        const key = idempotencySchema.safeParse(req.header('Idempotency-Key'));
        if (!key.success) return res.status(400).json({ error: 'A valid UUID Idempotency-Key header is required' });
        const checked = validateAttachment(req.file);
        const scanStatus = resource.resourceType === 'case' && resource.resourceQualifier === 'innovation-incubation' ? 'quarantined' : 'released'; const row = await repo.createAttachment({ ...resource, ...checked, scanStatus, content: req.file.buffer, uploadedBy: req.user!.id, idempotencyKey: key.data });
        await repo.audit(req.user!.id, 'attachment-uploaded', `${resource.resourceType}-attachment`, row.id, row.contentHash);
        return res.status(201).json({ attachment: publicAttachment(row) });
      } catch (error) { next(error); }
    });
  };

  registerParent('/api/attachments/cases/:system/:caseKey', 'case');
  registerParent('/api/attachments/records/:module/:recordKey', 'record');
  registerParent('/api/attachments/startups/:startupKey', 'startup');

  app.get('/api/attachments/:id/download', async (req, res, next) => {
    try {
      const row = await repo.getAttachment(String(req.params.id));
      if (!row?.content) return res.status(404).json({ error: 'Attachment not found' });
      if (row.scanStatus !== 'released') return res.status(409).json({ error: 'Attachment is quarantined and cannot be downloaded until a malware-scanning and release process is approved. [INSTITUTIONAL CONFIRMATION REQUIRED]' });
      const access = await checkAccess(req.user!, { resourceType: row.resourceType, resourceKey: row.resourceKey, resourceQualifier: row.resourceQualifier });
      if (!access.ok) return res.status(access.status).json({ error: access.message });
      await repo.audit(req.user!.id, 'attachment-downloaded', `${row.resourceType}-attachment`, row.id, row.contentHash);
      const disposition = row.contentType.startsWith('image/') || row.contentType === 'application/pdf' ? 'inline' : 'attachment';
      const safeName = encodeURIComponent(row.fileName).replaceAll('%20', '+');
      res.set({ 'Content-Type': row.contentType, 'Content-Length': String(row.byteSize), 'Content-Disposition': `${disposition}; filename*=UTF-8''${safeName}`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': 'sandbox', 'Cache-Control': 'private, no-store' });
      return res.send(row.content);
    } catch (error) { next(error); }
  });
}
