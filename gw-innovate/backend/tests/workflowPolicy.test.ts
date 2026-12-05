import { describe, expect, it } from 'vitest';
import { canViewSystem, parseWorkflowPolicy, resolveWorkflowTransition, WorkflowPolicyError, type WorkflowPolicy } from '../src/workflowPolicy.js';

const allowedRoles = new Set(['reviewer', 'approver', 'observer', 'escalation_team']);
const validPolicy = { active: true, visibilityRoles: ['observer'], transitions: [{ command: 'submit', from: 'draft', to: 'submitted', requiredRoles: ['reviewer'], approval: true }] };

function policyError(action: () => unknown, code: WorkflowPolicyError['code']) {
  try { action(); throw new Error('Expected a WorkflowPolicyError'); } catch (error) { expect(error).toBeInstanceOf(WorkflowPolicyError); expect((error as WorkflowPolicyError).code).toBe(code); }
}

describe('workflow policy', () => {
  it('accepts a valid policy with only configured roles', () => { expect(parseWorkflowPolicy(validPolicy, allowedRoles)).toEqual(validPolicy); });
  it.each([
    ['duplicate command/from pair', { ...validPolicy, transitions: [...validPolicy.transitions, { command: 'submit', from: 'draft', to: 'approved', requiredRoles: ['approver'] }] }],
    ['same-state transition', { ...validPolicy, transitions: [{ ...validPolicy.transitions[0], to: 'draft' }] }],
    ['invalid state slug', { ...validPolicy, transitions: [{ ...validPolicy.transitions[0], from: 'Draft State' }] }],
    ['invalid command syntax', { ...validPolicy, transitions: [{ ...validPolicy.transitions[0], command: 'Submit!' }] }],
    ['nonpositive deadline', { ...validPolicy, transitions: [{ ...validPolicy.transitions[0], deadlineHours: 0, escalationRoles: ['escalation_team'] }] }],
    ['deadline without escalation roles', { ...validPolicy, transitions: [{ ...validPolicy.transitions[0], deadlineHours: 24 }] }]
  ])('rejects %s', (_label, invalid) => { policyError(() => parseWorkflowPolicy(invalid, allowedRoles), 'INVALID_POLICY'); });
  it('rejects any role not present in the injected allowed-role set', () => { policyError(() => parseWorkflowPolicy({ ...validPolicy, transitions: [{ ...validPolicy.transitions[0], requiredRoles: ['admin'] }] }, allowedRoles), 'INVALID_POLICY'); });
  it('returns the exact transition for an authorized actor and denies others', () => { const policy = parseWorkflowPolicy(validPolicy, allowedRoles); expect(resolveWorkflowTransition(policy, 'draft', 'submit', ['reviewer'])).toEqual(policy.transitions[0]); policyError(() => resolveWorkflowTransition(policy, 'draft', 'submit', ['observer']), 'TRANSITION_FORBIDDEN'); });
  it('fails closed for inactive policies, unmatched transitions, and empty required roles', () => { const policy = parseWorkflowPolicy(validPolicy, allowedRoles); policyError(() => resolveWorkflowTransition({ ...policy, active: false }, 'draft', 'submit', ['reviewer']), 'INACTIVE_POLICY'); policyError(() => resolveWorkflowTransition(policy, 'draft', 'withdraw', ['reviewer']), 'TRANSITION_NOT_FOUND'); policyError(() => resolveWorkflowTransition({ ...policy, transitions: [{ ...policy.transitions[0], requiredRoles: [] }] } as WorkflowPolicy, 'draft', 'submit', ['reviewer']), 'REQUIRED_ROLES_UNCONFIGURED'); });
  it('gates system visibility using configured roles and denies empty configuration', () => { const policy = parseWorkflowPolicy(validPolicy, allowedRoles); expect(canViewSystem(policy, ['observer'])).toBe(true); expect(canViewSystem(policy, ['reviewer'])).toBe(false); expect(canViewSystem({ visibilityRoles: [] }, ['admin'])).toBe(false); });
});
