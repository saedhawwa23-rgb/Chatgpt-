import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { z } from 'zod';

export type Role = 'admin' | 'leader' | 'finance' | 'procurement' | 'teacher' | 'student';
export type AuthUser = { id: string; name: string; role: Role };

type Idea = { id: string; title: string; description: string; submittedBy: string; status: 'submitted' | 'review' | 'incubating' | 'rejected'; createdAt: string };
type Project = { id: string; name: string; ownerId: string; status: 'planned' | 'active' | 'blocked' | 'complete'; progress: number };
type Requisition = { id: string; title: string; amount: number; requestedBy: string; stage: 'draft' | 'submitted' | 'approved' | 'ordered' | 'received'; createdAt: string };
type Audit = { id: string; actorId: string; action: string; entity: string; entityId: string; at: string };

const users: Record<string, AuthUser> = {
  'admin-1': { id: 'admin-1', name: 'Platform Administrator', role: 'admin' },
  'leader-1': { id: 'leader-1', name: 'Institutional Leader', role: 'leader' },
  'finance-1': { id: 'finance-1', name: 'Finance Officer', role: 'finance' },
  'teacher-1': { id: 'teacher-1', name: 'Teacher Mentor', role: 'teacher' },
  'student-1': { id: 'student-1', name: 'Student User', role: 'student' }
};
const ideas: Idea[] = [];
const projects: Project[] = [
  { id: 'proj-gw-001', name: 'GW Innovation Hub', ownerId: 'leader-1', status: 'active', progress: 42 }
];
const requisitions: Requisition[] = [];
const audits: Audit[] = [];
const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

const systems = [
  'Leadership & Governance', 'Project Accountability', 'Finance & Administration', 'Procurement Management',
  'Supplier & Market Intelligence', 'Technology Department', 'Innovation & Incubation', 'Student & Teacher Network',
  'Research & Laboratories', 'Project Resource Management', 'Contracts & Partnerships', 'Startup & Business Hub',
  'Industry & Opportunities', 'Communication & Reporting', 'Analytics & Transparency'
].map((name, index) => ({ id: `gw-${String(index + 1).padStart(2, '0')}`, name, status: index < 4 ? 'implemented-slice' : 'planned' }));

const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  const user = users[req.header('x-gw-user') ?? ''];
  if (!user) return res.status(401).json({ error: 'Authentication required' });
  req.user = user;
  next();
};
const allow = (...roles: Role[]) => (req: Request, res: Response, next: NextFunction) => {
  if (!req.user || (!roles.includes(req.user.role) && req.user.role !== 'admin')) return res.status(403).json({ error: 'Insufficient institutional permission' });
  next();
};
const audit = (actorId: string, action: string, entity: string, entityId: string) => audits.push({ id: id('audit'), actorId, action, entity, entityId, at: now() });

declare global { namespace Express { interface Request { user?: AuthUser } } }

export const app = express();
app.use(cors());
app.use(express.json());
app.get('/health', (_req, res) => res.json({ service: 'gw-innovate-api', status: 'ready', version: '0.1.0' }));
app.use('/api', requireAuth);
app.get('/api/me', (req, res) => res.json({ user: req.user }));
app.get('/api/systems', (_req, res) => res.json({ systems }));
app.get('/api/dashboard', (_req, res) => res.json({ systems, projects, ideas, requisitions, recentAudit: audits.slice(-10).reverse() }));
app.get('/api/projects', (_req, res) => res.json({ projects }));
app.post('/api/projects', allow('leader', 'teacher'), (req, res) => {
  const body = z.object({ name: z.string().min(3), status: z.enum(['planned', 'active']).default('planned') }).parse(req.body);
  const project = { id: id('proj'), name: body.name, ownerId: req.user!.id, status: body.status, progress: 0 } as Project;
  projects.push(project); audit(req.user!.id, 'create', 'project', project.id); res.status(201).json(project);
});
app.get('/api/ideas', (_req, res) => res.json({ ideas }));
app.post('/api/ideas', allow('student', 'teacher'), (req, res) => {
  const body = z.object({ title: z.string().min(3), description: z.string().min(10) }).parse(req.body);
  const idea: Idea = { id: id('idea'), ...body, submittedBy: req.user!.id, status: 'submitted', createdAt: now() };
  ideas.push(idea); audit(req.user!.id, 'submit', 'idea', idea.id); res.status(201).json(idea);
});
app.patch('/api/ideas/:ideaId/status', allow('leader', 'teacher'), (req, res) => {
  const body = z.object({ status: z.enum(['submitted', 'review', 'incubating', 'rejected']) }).parse(req.body);
  const idea = ideas.find(item => item.id === req.params.ideaId);
  if (!idea) return res.status(404).json({ error: 'Idea not found' });
  idea.status = body.status; audit(req.user!.id, 'change-status', 'idea', idea.id); res.json(idea);
});
app.get('/api/procurement/requisitions', allow('leader', 'finance', 'procurement'), (_req, res) => res.json({ requisitions }));
app.post('/api/procurement/requisitions', allow('teacher', 'leader', 'procurement'), (req, res) => {
  const body = z.object({ title: z.string().min(3), amount: z.number().positive() }).parse(req.body);
  const requisition: Requisition = { id: id('req'), ...body, requestedBy: req.user!.id, stage: 'submitted', createdAt: now() };
  requisitions.push(requisition); audit(req.user!.id, 'submit', 'requisition', requisition.id); res.status(201).json(requisition);
});
app.patch('/api/procurement/requisitions/:requisitionId/stage', allow('finance', 'procurement', 'leader'), (req, res) => {
  const body = z.object({ stage: z.enum(['draft', 'submitted', 'approved', 'ordered', 'received']) }).parse(req.body);
  const requisition = requisitions.find(item => item.id === req.params.requisitionId);
  if (!requisition) return res.status(404).json({ error: 'Requisition not found' });
  requisition.stage = body.stage; audit(req.user!.id, 'change-stage', 'requisition', requisition.id); res.json(requisition);
});
app.get('/api/audit', allow('admin', 'leader'), (_req, res) => res.json({ audits }));
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof z.ZodError) return res.status(400).json({ error: 'Validation failed', details: error.flatten() });
  console.error(error); return res.status(500).json({ error: 'Internal server error' });
});
