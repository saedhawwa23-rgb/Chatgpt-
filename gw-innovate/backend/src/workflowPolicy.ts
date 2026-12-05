import { z } from 'zod';

const roleCodePattern = /^[a-z][a-z0-9_-]*$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const commandPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

const roleListSchema = z.array(z.string().regex(roleCodePattern, 'Role codes must be lowercase identifiers'));

const transitionSchema = z.object({
  command: z.string().regex(commandPattern, 'Command must be a lowercase command slug'),
  from: z.string().regex(slugPattern, 'State must be a lowercase slug'),
  to: z.string().regex(slugPattern, 'State must be a lowercase slug'),
  requiredRoles: roleListSchema,
  approval: z.boolean().optional(),
  deadlineHours: z.number().finite().positive().optional(),
  escalationRoles: roleListSchema.optional()
}).strict().superRefine((transition, context) => {
  if (transition.from === transition.to) context.addIssue({ code: 'custom', path: ['to'], message: 'A transition must change state' });
  if (transition.deadlineHours !== undefined && (!transition.escalationRoles || transition.escalationRoles.length === 0)) context.addIssue({ code: 'custom', path: ['escalationRoles'], message: 'Deadline transitions require at least one escalation role' });
});

const basePolicySchema = z.object({ active: z.boolean(), visibilityRoles: roleListSchema, transitions: z.array(transitionSchema) }).strict().superRefine((policy, context) => {
  const seen = new Set<string>();
  policy.transitions.forEach((transition, index) => {
    const key = `${transition.command}\u0000${transition.from}`;
    if (seen.has(key)) context.addIssue({ code: 'custom', path: ['transitions', index], message: 'Duplicate command/from transition' });
    seen.add(key);
  });
});

export type WorkflowTransition = z.infer<typeof transitionSchema>;
export type WorkflowPolicy = z.infer<typeof basePolicySchema>;
export type WorkflowPolicyErrorCode = 'INVALID_POLICY' | 'INACTIVE_POLICY' | 'TRANSITION_NOT_FOUND' | 'REQUIRED_ROLES_UNCONFIGURED' | 'TRANSITION_FORBIDDEN';

export class WorkflowPolicyError extends Error {
  readonly statusCode: number;
  constructor(readonly code: WorkflowPolicyErrorCode, message: string, readonly details?: unknown) {
    super(message); this.name = 'WorkflowPolicyError'; this.statusCode = code === 'INVALID_POLICY' ? 400 : code === 'TRANSITION_FORBIDDEN' ? 403 : 409;
  }
}

export function parseWorkflowPolicy(input: unknown, allowedRoleCodes: ReadonlySet<string>): WorkflowPolicy {
  const parsed = basePolicySchema.safeParse(input);
  if (!parsed.success) throw new WorkflowPolicyError('INVALID_POLICY', 'Workflow policy is invalid', parsed.error.issues);
  const invalidRoles = new Set<string>();
  const check = (roles: string[]) => roles.forEach(role => { if (!allowedRoleCodes.has(role)) invalidRoles.add(role); });
  check(parsed.data.visibilityRoles);
  parsed.data.transitions.forEach(transition => { check(transition.requiredRoles); if (transition.escalationRoles) check(transition.escalationRoles); });
  if (invalidRoles.size > 0) throw new WorkflowPolicyError('INVALID_POLICY', 'Workflow policy contains roles outside the allowed-role set', [...invalidRoles]);
  return parsed.data;
}

export function resolveWorkflowTransition(policy: WorkflowPolicy, fromState: string, command: string, actorRoles: readonly string[]): WorkflowTransition {
  if (!policy.active) throw new WorkflowPolicyError('INACTIVE_POLICY', 'Workflow policy is inactive');
  const transition = policy.transitions.find(item => item.from === fromState && item.command === command);
  if (!transition) throw new WorkflowPolicyError('TRANSITION_NOT_FOUND', 'No exact transition is configured for this state and command');
  if (transition.requiredRoles.length === 0) throw new WorkflowPolicyError('REQUIRED_ROLES_UNCONFIGURED', 'Transition has no required roles configured');
  if (!transition.requiredRoles.some(role => actorRoles.includes(role))) throw new WorkflowPolicyError('TRANSITION_FORBIDDEN', 'Actor does not have a role required for this transition');
  return transition;
}

export function canViewSystem(policy: Pick<WorkflowPolicy, 'visibilityRoles'>, actorRoles: readonly string[]): boolean {
  return policy.visibilityRoles.length > 0 && policy.visibilityRoles.some(role => actorRoles.includes(role));
}
