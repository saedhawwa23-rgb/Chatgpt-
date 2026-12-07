export type AuthUser = { id: string; email: string; name: string; roles: string[]; approvalLevel: number; department?: string };

export const officialSystems = [
  'Leadership & Governance',
  'Project Accountability',
  'Finance & Administration',
  'Procurement Management',
  'Supplier & Market Intelligence',
  'Technology Department',
  'Innovation & Incubation',
  'Student & Teacher Network',
  'Research & Laboratories',
  'Project Resource Management',
  'Contracts & Partnerships',
  'Startup & Business Hub',
  'Industry & Opportunities',
  'Communication & Reporting',
  'Analytics & Transparency'
] as const;

export type OfficialSystem = typeof officialSystems[number];
export type FieldKind = 'text' | 'textarea' | 'number' | 'date' | 'choice';
export type DomainField = { key: string; label: string; kind: FieldKind; required: boolean; options?: string[] };
export type DomainSystemDefinition = { name: OfficialSystem; slug: string; fields: DomainField[]; advancedWorkflow: 'institutional-configuration-required' };

const field = (key: string, label: string, kind: FieldKind = 'text', required = true, options?: string[]): DomainField => ({ key, label, kind, required, ...(options ? { options } : {}) });

export const domainSystemDefinitions: DomainSystemDefinition[] = [
  { name: 'Leadership & Governance', slug: 'leadership-governance', fields: [field('instrumentType', 'Decision or instrument type'), field('purpose', 'Purpose and rationale', 'textarea'), field('effectiveDate', 'Requested effective date', 'date', false)], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Project Accountability', slug: 'project-accountability', fields: [field('purpose', 'Project purpose and scope', 'textarea'), field('accountableOwner', 'Proposed accountable owner'), field('intendedOutcome', 'Intended outcome', 'textarea'), field('targetDate', 'Target date', 'date', false)], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Finance & Administration', slug: 'finance-administration', fields: [field('period', 'Budget or reporting period'), field('budgetLine', 'Budget line or cost-centre reference'), field('currency', 'Currency code'), field('amount', 'Amount', 'number'), field('purpose', 'Purpose and supporting explanation', 'textarea')], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Procurement Management', slug: 'procurement-management', fields: [field('justification', 'Business justification', 'textarea'), field('amount', 'Estimated total amount', 'number'), field('currency', 'Currency code'), field('projectReference', 'GW project reference', 'text', false), field('needBy', 'Requested need-by date', 'date', false)], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Supplier & Market Intelligence', slug: 'supplier-market-intelligence', fields: [field('scope', 'Market-scan scope or category'), field('purpose', 'Information need', 'textarea'), field('sourceReference', 'Source reference', 'text', false)], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Technology Department', slug: 'technology-department', fields: [field('requestType', 'Request type', 'choice', true, ['Service request', 'Change request', 'Other']), field('serviceReference', 'Affected service reference', 'text', false), field('impact', 'Description and impact', 'textarea')], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Innovation & Incubation', slug: 'innovation-incubation', fields: [field('problem', 'Problem or opportunity', 'textarea'), field('proposedSolution', 'Proposed solution or innovation', 'textarea'), field('lifecycleStage', 'Idea lifecycle stage', 'choice', true, ['Idea Submission', 'Screening', 'Validation', 'Prototype Development', 'Pilot', 'Launch']), field('teamSummary', 'Team or affiliation summary', 'textarea', false), field('teamMembers', 'Team members (use institutional IDs where possible)', 'textarea', false), field('departments', 'Participating departments', 'textarea', false)], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Student & Teacher Network', slug: 'student-teacher-network', fields: [field('purpose', 'Network profile or connection purpose', 'textarea'), field('affiliationReference', 'Institutional affiliation reference', 'text', false), field('visibility', 'Requested visibility', 'choice', true, ['Private', 'Institutional'])], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Research & Laboratories', slug: 'research-laboratories', fields: [field('researchPurpose', 'Research purpose', 'textarea'), field('principalInvestigator', 'Proposed principal investigator'), field('resourceNeed', 'Laboratory or resource need', 'textarea', false)], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Project Resource Management', slug: 'project-resource-management', fields: [field('projectReference', 'GW project reference'), field('resourceType', 'Resource type', 'choice', true, ['Staff time', 'Equipment', 'Space', 'Other']), field('requestedPeriod', 'Requested period'), field('quantity', 'Requested quantity', 'number'), field('unit', 'Quantity unit')], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Contracts & Partnerships', slug: 'contracts-partnerships', fields: [field('partnerReference', 'Partner reference'), field('purpose', 'Partnership purpose and scope', 'textarea'), field('proposedStart', 'Proposed start date', 'date', false), field('proposedEnd', 'Proposed end date', 'date', false)], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Startup & Business Hub', slug: 'startup-business-hub', fields: [field('ventureName', 'Venture or business name'), field('problem', 'Problem and proposed value', 'textarea'), field('supportNeed', 'Requested support', 'textarea')], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Industry & Opportunities', slug: 'industry-opportunities', fields: [field('category', 'Opportunity category'), field('partnerReference', 'Partner reference', 'text', false), field('description', 'Opportunity description', 'textarea'), field('closingDate', 'Closing date', 'date', false)], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Communication & Reporting', slug: 'communication-reporting', fields: [field('purpose', 'Communication or report purpose', 'textarea'), field('audience', 'Intended audience'), field('channel', 'Requested channel', 'choice', true, ['In-app', 'Internal report', 'Other'])], advancedWorkflow: 'institutional-configuration-required' },
  { name: 'Analytics & Transparency', slug: 'analytics-transparency', fields: [field('metricName', 'Proposed measure or report name'), field('definition', 'Definition and intended use', 'textarea'), field('sourceSystems', 'Proposed source systems', 'textarea')], advancedWorkflow: 'institutional-configuration-required' }
];

export const legacyModuleSlugs: Record<string, string> = Object.fromEntries(domainSystemDefinitions.map(system => [system.slug, system.name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')]));
export const legacySlugToCanonical = Object.fromEntries(domainSystemDefinitions.map(system => [legacyModuleSlugs[system.slug], system.slug]));
export const canonicalSlugToDefinition = Object.fromEntries(domainSystemDefinitions.map(system => [system.slug, system])) as Record<string, DomainSystemDefinition>;

export const moduleRoleAllowlist: Record<string, string[]> = {
  'leadership-governance': ['first_dean', 'second_leader', 'third_dean'],
  'project-accountability': ['first_dean', 'second_leader', 'third_dean', 'teacher'],
  'finance-administration': ['first_dean', 'second_leader', 'finance'],
  'procurement-management': ['first_dean', 'second_leader', 'third_dean', 'procurement'],
  'supplier-market-intelligence': ['procurement', 'finance', 'second_leader'],
  'technology-department': ['admin', 'second_leader'],
  'innovation-incubation': ['first_dean', 'second_leader', 'third_dean', 'teacher', 'student'],
  'student-teacher-network': ['teacher', 'third_dean', 'student'],
  'research-laboratories': ['teacher', 'lab_manager', 'third_dean', 'second_leader'],
  'project-resource-management': ['teacher', 'procurement', 'second_leader'],
  'contracts-partnerships': ['first_dean', 'second_leader', 'finance'],
  'startup-business-hub': ['first_dean', 'second_leader', 'teacher', 'student'],
  'industry-opportunities': ['second_leader', 'teacher'],
  'communication-reporting': ['first_dean', 'second_leader', 'third_dean', 'teacher'],
  'analytics-transparency': ['first_dean', 'second_leader', 'third_dean']
};

export const restrictedCaseSlugs = new Set(['finance-administration', 'innovation-incubation', 'student-teacher-network', 'research-laboratories', 'contracts-partnerships', 'startup-business-hub']);

export const procurementStages = ['request','specification','budget-check','approval-3','approval-2','approval-1','tender','evaluation','award','purchase-order','receipt','closure'] as const;
export type ProcurementStage = typeof procurementStages[number];
export type DomainCaseState = 'draft' | 'submitted';
