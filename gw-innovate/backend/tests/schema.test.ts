import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { domainSystemDefinitions } from '../src/types.js';

const migrationPath = fileURLToPath(new URL('../../db/006_domain_cases.sql', import.meta.url));
const workflowMigrationPath = fileURLToPath(new URL('../../db/007_domain_workflow_configuration.sql', import.meta.url));
const startupMigrationPath = fileURLToPath(new URL('../../db/011_startup_fixes.sql', import.meta.url));
const sharedRecordMigrationPath = fileURLToPath(new URL('../../db/015_shared_record_model.sql', import.meta.url));
const repositoryPath = fileURLToPath(new URL('../src/repository.ts', import.meta.url));
const migration = readFileSync(migrationPath, 'utf8');
const workflowMigration = readFileSync(workflowMigrationPath, 'utf8');
const startupMigration = readFileSync(startupMigrationPath, 'utf8');
const sharedRecordMigration = readFileSync(sharedRecordMigrationPath, 'utf8');
const repository = readFileSync(repositoryPath, 'utf8');
const realtimeMigrations = ['021_messages_realtime.sql', '022_messaging_persistence.sql', '023_messages_rls_participant_access.sql'].map(name => readFileSync(fileURLToPath(new URL(`../../db/${name}`, import.meta.url)), 'utf8')).join('\n');

describe('domain migration security and integration intent', () => {
  it('constrains database case namespaces to all 15 canonical system slugs', () => {
    for (const system of domainSystemDefinitions) expect(migration).toContain(`'${system.slug}'`);
  });
  it('enables RLS and revokes client-facing table grants for every new table', () => {
    for (const table of ['gw_domain_case', 'gw_domain_event', 'gw_domain_case_link']) {
      expect(migration).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
      expect(migration).toContain(`public.${table}`);
    }
    expect(migration).toContain('FROM PUBLIC, anon, authenticated, service_role');
  });
  it('makes domain history and links append-only at the database trigger boundary', () => {
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON public.gw_domain_event');
    expect(migration).toContain('BEFORE TRUNCATE ON public.gw_domain_event');
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON public.gw_domain_case_link');
  });
  it('writes domain outbox records through the existing PostgreSQL outbox table', () => {
    expect(repository).toContain('INSERT INTO public.gw_outbox_event');
    expect(repository).toContain('async withTransaction');
  });
  it('defines fail-closed workflow policy, audit, assignment, deadline, and document controls', () => {
    for (const table of [
      'gw_workflow_policy',
      'gw_workflow_policy_audit',
      'gw_domain_document',
    ]) expect(workflowMigration).toContain(`CREATE TABLE public.${table}`);
    expect(workflowMigration).toContain("CHECK (action IN ('created','updated','activated','deactivated'))");
    expect(workflowMigration).toContain('UNIQUE (system_slug, version)');
    expect(workflowMigration).toContain('assigned_person_id uuid REFERENCES public.gw_person(id)');
    expect(workflowMigration).toContain('deadline_at timestamptz');
    expect(workflowMigration).toContain('gw_domain_case_assignment_due_idx');
    expect(workflowMigration).toContain('ALTER TABLE public.gw_domain_document ENABLE ROW LEVEL SECURITY');
    expect(workflowMigration).toContain('FROM PUBLIC, anon, authenticated, service_role');
  });
  it('stores startups with a direct Innovation Idea foreign key and backend-only table grants', () => {
    expect(startupMigration).toContain('innovation_idea_id uuid');
    expect(startupMigration).toContain('REFERENCES public.gw_domain_case(id) ON DELETE RESTRICT');
    expect(startupMigration).toContain("idea.system_slug = 'innovation-incubation'");
    expect(startupMigration).toContain('FROM PUBLIC, anon, authenticated, service_role');
    expect(repository).toContain('async createStartup');
    expect(repository).toContain('async transitionStartup');
  });
  it('defines shared project, idea, request, task, contract and procurement references with required metadata', () => {
    for (const kind of ['project', 'idea', 'request', 'task', 'contract', 'procurement']) expect(sharedRecordMigration).toContain(`'${kind}'`);
    for (const column of ['owner_person_id', 'responsible_department', 'status', 'next_action', 'deadline_at', 'delay_reason', 'evidence_refs']) expect(sharedRecordMigration).toContain(column);
    expect(sharedRecordMigration).toContain('UNIQUE (system_slug, record_kind, entity_key)');
  });
  it('requires a unique idempotency key per append-only handoff and denies client table access', () => {
    expect(sharedRecordMigration).toContain('idempotency_key text NOT NULL');
    expect(sharedRecordMigration).toContain('UNIQUE (source_shared_record_id, target_shared_record_id)');
    expect(sharedRecordMigration).toContain('ALTER TABLE public.gw_shared_record ENABLE ROW LEVEL SECURITY');
    expect(sharedRecordMigration).toContain('ALTER TABLE public.gw_shared_record_handoff ENABLE ROW LEVEL SECURITY');
    expect(sharedRecordMigration).toContain('FROM PUBLIC, anon, authenticated, service_role');
    expect(sharedRecordMigration).toContain('BEFORE UPDATE OR DELETE ON public.gw_shared_record_handoff');
    expect(sharedRecordMigration).toContain('BEFORE TRUNCATE ON public.gw_shared_record_handoff');
  });
  it('secures every messaging realtime table with RLS and no client grants', () => {
    const realtimeTables = ['gw_messages'];
    for (const table of realtimeTables) {
      expect(realtimeMigrations).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
      expect(realtimeMigrations).toContain(`REVOKE ALL PRIVILEGES ON TABLE public.${table} FROM PUBLIC, anon, authenticated, service_role`);
      expect(realtimeMigrations).toContain(`ALTER PUBLICATION supabase_realtime ADD TABLE public.${table}`);
    }
    expect(realtimeMigrations).toContain('CREATE POLICY gw_messages_participant_select');
    expect(realtimeMigrations).toContain("current_setting('request.jwt.claim.sub', true)");
  });
});
