import { ProcurementStage, procurementStages } from './types.js';

export type ProcurementRequest = {
  key: string;
  title: string;
  justification: string;
  amount: number;
  currency: string;
  supplierId?: string;
  projectId?: string;
  dueAt?: string;
  specification?: string;
  budgetReference?: string;
  tenderReference?: string;
  evaluationSummary?: string;
  awardReference?: string;
  purchaseOrderReference?: string;
  receiptReference?: string;
};

export type ProcurementRecord = ProcurementRequest & {
  stage: ProcurementStage;
  requestedBy: string;
  lastTransitionBy?: string;
  lastTransitionAt?: string;
  sourceIdeaCaseKey?: string;
  sourceIdeaTitle?: string;
};

// [INSTITUTIONAL CONFIRMATION REQUIRED] These are configurable role gates,
// using the repository's currently defined roles as the safe interim policy.
export const procurementStageRoles: Record<ProcurementStage, string[]> = {
  request: ['teacher', 'third_dean', 'procurement'],
  specification: ['procurement'],
  // Procurement enters this stage; Finance/second_leader approve through the Finance decision endpoint.
  'budget-check': ['procurement', 'finance'],
  'approval-3': ['third_dean'],
  'approval-2': ['second_leader'],
  'approval-1': ['first_dean'],
  tender: ['procurement'],
  evaluation: ['procurement'],
  award: ['procurement'],
  'purchase-order': ['procurement'],
  receipt: ['procurement'],
  closure: ['procurement'],
};

export const procurementStageLabels: Record<ProcurementStage, string> = {
  request: 'Request',
  specification: 'Specification',
  'budget-check': 'Budget check',
  'approval-3': 'Approval 3',
  'approval-2': 'Approval 2',
  'approval-1': 'Approval 1',
  tender: 'Tender',
  evaluation: 'Evaluation',
  award: 'Award',
  'purchase-order': 'Purchase order',
  receipt: 'Receipt',
  closure: 'Closure',
};

export function validateProcurementRequest(input: unknown): ProcurementRequest {
  const value = input as Partial<ProcurementRequest>;
  if (!value || typeof value !== 'object') throw new Error('INVALID_PROCUREMENT_REQUEST');
  if (typeof value.key !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,80}$/.test(value.key)) throw new Error('INVALID_PROCUREMENT_KEY');
  if (typeof value.title !== 'string' || value.title.trim().length < 3) throw new Error('INVALID_PROCUREMENT_TITLE');
  if (typeof value.justification !== 'string' || value.justification.trim().length < 10) throw new Error('INVALID_PROCUREMENT_JUSTIFICATION');
  if (typeof value.amount !== 'number' || !Number.isFinite(value.amount) || value.amount <= 0) throw new Error('INVALID_PROCUREMENT_AMOUNT');
  if (typeof value.currency !== 'string' || !/^[A-Z]{3}$/.test(value.currency)) throw new Error('INVALID_PROCUREMENT_CURRENCY');
  for (const optional of ['supplierId', 'projectId', 'specification', 'budgetReference', 'tenderReference', 'evaluationSummary', 'awardReference', 'purchaseOrderReference', 'receiptReference']) {
    if (value[optional as keyof ProcurementRequest] !== undefined && typeof value[optional as keyof ProcurementRequest] !== 'string') throw new Error(`INVALID_PROCUREMENT_${optional.toUpperCase()}`);
  }
  if (value.dueAt !== undefined && (typeof value.dueAt !== 'string' || Number.isNaN(Date.parse(value.dueAt)))) throw new Error('INVALID_PROCUREMENT_DUE_DATE');
  return {
    key: value.key,
    title: value.title.trim(),
    justification: value.justification.trim(),
    amount: value.amount,
    currency: value.currency,
    ...(value.supplierId ? { supplierId: value.supplierId } : {}),
    ...(value.projectId ? { projectId: value.projectId } : {}),
    ...(value.dueAt ? { dueAt: value.dueAt } : {}),
    ...(value.specification ? { specification: value.specification } : {}),
    ...(value.budgetReference ? { budgetReference: value.budgetReference } : {}),
    ...(value.tenderReference ? { tenderReference: value.tenderReference } : {}),
    ...(value.evaluationSummary ? { evaluationSummary: value.evaluationSummary } : {}),
    ...(value.awardReference ? { awardReference: value.awardReference } : {}),
    ...(value.purchaseOrderReference ? { purchaseOrderReference: value.purchaseOrderReference } : {}),
    ...(value.receiptReference ? { receiptReference: value.receiptReference } : {}),
  };
}

export function nextProcurementStage(current: ProcurementStage, requested: ProcurementStage): ProcurementStage {
  const currentIndex = procurementStages.indexOf(current);
  const nextIndex = procurementStages.indexOf(requested);
  if (currentIndex < 0 || nextIndex !== currentIndex + 1) throw new Error(`INVALID_TRANSITION:${current}:${requested}`);
  return requested;
}

export function procurementRoleAllowed(stage: ProcurementStage, roles: string[]) {
  return procurementStageRoles[stage].some(role => roles.includes(role));
}

export function procurementStageIsComplete(record: ProcurementRecord, stage: ProcurementStage) {
  if (stage === 'request') return Boolean(record.justification && record.amount > 0 && record.currency);
  const requiredField: Partial<Record<ProcurementStage, keyof ProcurementRecord>> = {
    specification: 'specification',
    'budget-check': 'budgetReference',
    tender: 'tenderReference',
    evaluation: 'evaluationSummary',
    award: 'awardReference',
    'purchase-order': 'purchaseOrderReference',
    receipt: 'receiptReference',
  };
  const field = requiredField[stage];
  return !field || Boolean(record[field]);
}

export function procurementProgress(record: ProcurementRecord) {
  const index = procurementStages.indexOf(record.stage);
  return { current: record.stage, currentLabel: procurementStageLabels[record.stage], completed: index + 1, total: procurementStages.length, stages: procurementStages.map((stage, stageIndex) => ({ stage, label: procurementStageLabels[stage], status: stageIndex < index ? 'complete' : stageIndex === index ? 'current' : 'upcoming' })) };
}
