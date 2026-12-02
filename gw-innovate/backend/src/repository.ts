import { Pool, PoolClient, QueryResultRow } from 'pg';

export type Person = { id: string; email: string; name: string; passwordHash: string; roles: string[]; approvalLevel: number; active: boolean };
export type RecordRow = { id: string; module: string; recordKey: string; payload: Record<string, unknown>; version: number; createdAt: string; updatedAt: string };
export type AuditRow = { id: string; actorId: string; action: string; entity: string; entityId: string; evidenceHash?: string; at: string };
export type NotificationRow = { id: string; recipientId: string; kind: string; title: string; body: string; entityType?: string; entityId?: string; readAt?: string; createdAt: string };

export interface Repository {
  withTransaction<T>(work: (repo: Repository) => Promise<T>): Promise<T>;
  createPerson(input: { email: string; name: string; passwordHash: string; roles: string[]; approvalLevel: number }): Promise<Person>;
  findPersonByEmail(email: string): Promise<Person | null>;
  findPersonById(id: string): Promise<Person | null>;
  listRecords(module: string): Promise<RecordRow[]>;
  getRecord(module: string, recordKey: string): Promise<RecordRow | null>;
  putRecord(module: string, recordKey: string, payload: Record<string, unknown>, actorId: string, expectedVersion?: number): Promise<RecordRow>;
  audit(actorId: string, action: string, entity: string, entityId: string, evidenceHash?: string): Promise<AuditRow>;
  listAudit(limit: number): Promise<AuditRow[]>;
  notify(recipientId: string, kind: string, title: string, body: string, entityType?: string, entityId?: string): Promise<NotificationRow>;
  listNotifications(recipientId: string): Promise<NotificationRow[]>;
}

const mapPerson = (row: any, roles: string[]): Person => ({ id: row.id, email: row.email, name: row.full_name, passwordHash: row.password_hash, roles, approvalLevel: row.approval_level, active: row.active });
const mapRecord = (row: any): RecordRow => ({ id: row.id, module: row.module, recordKey: row.record_key, payload: row.payload, version: row.version, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString() });
const mapAudit = (row: any): AuditRow => ({ id: row.id, actorId: row.actor_person_id, action: row.action, entity: row.entity_type, entityId: row.entity_id, evidenceHash: row.evidence_hash ?? undefined, at: row.occurred_at.toISOString() });

export class PgRepository implements Repository {
  constructor(private readonly pool: Pool, private readonly client?: PoolClient) {}
  private query<T extends QueryResultRow>(text: string, values: unknown[] = []) { return (this.client ?? this.pool).query<T>(text, values); }
  async withTransaction<T>(work: (repo: Repository) => Promise<T>) { const client = await this.pool.connect(); try { await client.query('BEGIN'); const result = await work(new PgRepository(this.pool, client)); await client.query('COMMIT'); return result; } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); } }
  async createPerson(input: { email: string; name: string; passwordHash: string; roles: string[]; approvalLevel: number }) { const person = await this.query<any>('INSERT INTO gw_person(email,full_name,password_hash,approval_level) VALUES(lower($1),$2,$3,$4) RETURNING *', [input.email, input.name, input.passwordHash, input.approvalLevel]); for (const role of input.roles) await this.query('INSERT INTO gw_person_role(person_id,role_id) SELECT $1,id FROM gw_role WHERE code=$2 ON CONFLICT DO NOTHING', [person.rows[0].id, role]); return { id: person.rows[0].id, email: person.rows[0].email, name: person.rows[0].full_name, passwordHash: person.rows[0].password_hash, roles: input.roles, approvalLevel: person.rows[0].approval_level, active: person.rows[0].active }; }
  async findPersonByEmail(email: string) { const result = await this.query<any>('SELECT p.*, COALESCE(array_agg(r.code) FILTER (WHERE r.code IS NOT NULL), ARRAY[]::text[]) roles FROM gw_person p LEFT JOIN gw_person_role pr ON pr.person_id=p.id LEFT JOIN gw_role r ON r.id=pr.role_id WHERE lower(p.email)=lower($1) GROUP BY p.id', [email]); return result.rows[0] ? mapPerson(result.rows[0], result.rows[0].roles) : null; }
  async findPersonById(id: string) { const result = await this.query<any>('SELECT p.*, COALESCE(array_agg(r.code) FILTER (WHERE r.code IS NOT NULL), ARRAY[]::text[]) roles FROM gw_person p LEFT JOIN gw_person_role pr ON pr.person_id=p.id LEFT JOIN gw_role r ON r.id=pr.role_id WHERE p.id=$1 GROUP BY p.id', [id]); return result.rows[0] ? mapPerson(result.rows[0], result.rows[0].roles) : null; }
  async listRecords(module: string) { const result = await this.query<any>('SELECT * FROM gw_record WHERE module=$1 ORDER BY created_at DESC', [module]); return result.rows.map(mapRecord); }
  async getRecord(module: string, recordKey: string) { const result = await this.query<any>('SELECT * FROM gw_record WHERE module=$1 AND record_key=$2', [module, recordKey]); return result.rows[0] ? mapRecord(result.rows[0]) : null; }
  async putRecord(module: string, recordKey: string, payload: Record<string, unknown>, actorId: string, expectedVersion?: number) { const result = await this.query<any>('INSERT INTO gw_record(module,record_key,payload,created_by,updated_by) VALUES($1,$2,$3,$4,$4) ON CONFLICT(module,record_key) DO UPDATE SET payload=EXCLUDED.payload,updated_by=EXCLUDED.updated_by,version=gw_record.version+1,updated_at=now() WHERE ($5::int IS NULL OR gw_record.version=$5) RETURNING *', [module, recordKey, JSON.stringify(payload), actorId, expectedVersion ?? null]); if (!result.rows[0]) throw new Error('VERSION_CONFLICT'); return mapRecord(result.rows[0]); }
  async audit(actorId: string, action: string, entity: string, entityId: string, evidenceHash?: string) { const result = await this.query<any>('INSERT INTO gw_audit_event(actor_person_id,action,entity_type,entity_id,evidence_hash) VALUES($1,$2,$3,$4,$5) RETURNING *', [actorId, action, entity, entityId, evidenceHash ?? null]); return mapAudit(result.rows[0]); }
  async listAudit(limit: number) { const result = await this.query<any>('SELECT * FROM gw_audit_event ORDER BY occurred_at DESC LIMIT $1', [limit]); return result.rows.map(mapAudit); }
  async notify(recipientId: string, kind: string, title: string, body: string, entityType?: string, entityId?: string) { const result = await this.query<any>('INSERT INTO gw_notification(recipient_person_id,kind,title,body,entity_type,entity_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [recipientId, kind, title, body, entityType ?? null, entityId ?? null]); const row = result.rows[0]; return { id: row.id, recipientId: row.recipient_person_id, kind: row.kind, title: row.title, body: row.body, entityType: row.entity_type ?? undefined, entityId: row.entity_id ?? undefined, readAt: row.read_at ?? undefined, createdAt: row.created_at.toISOString() }; }
  async listNotifications(recipientId: string) { const result = await this.query<any>('SELECT * FROM gw_notification WHERE recipient_person_id=$1 ORDER BY created_at DESC', [recipientId]); return result.rows.map((row) => ({ id: row.id, recipientId: row.recipient_person_id, kind: row.kind, title: row.title, body: row.body, entityType: row.entity_type ?? undefined, entityId: row.entity_id ?? undefined, readAt: row.read_at ?? undefined, createdAt: row.created_at.toISOString() })); }
}

export class TestRepository implements Repository {
  people = new Map<string, Person>(); records = new Map<string, RecordRow>(); audits: AuditRow[] = []; notifications: NotificationRow[] = [];
  async withTransaction<T>(work: (repo: Repository) => Promise<T>): Promise<T> { return work(this); }
  async createPerson(input: { email: string; name: string; passwordHash: string; roles: string[]; approvalLevel: number }) { const person = { id: `person-${this.people.size + 1}`, email: input.email, name: input.name, passwordHash: input.passwordHash, roles: input.roles, approvalLevel: input.approvalLevel, active: true }; this.people.set(person.id, person); return person; }
  async findPersonByEmail(email: string) { return [...this.people.values()].find(p => p.email === email) ?? null; }
  async findPersonById(id: string) { return this.people.get(id) ?? null; }
  async listRecords(module: string) { return [...this.records.values()].filter(r => r.module === module); }
  async getRecord(module: string, recordKey: string) { return this.records.get(`${module}:${recordKey}`) ?? null; }
  async putRecord(module: string, recordKey: string, payload: Record<string, unknown>, _actorId: string, expectedVersion?: number) { const key = `${module}:${recordKey}`; const old = this.records.get(key); if (old && expectedVersion !== undefined && old.version !== expectedVersion) throw new Error('VERSION_CONFLICT'); const row: RecordRow = { id: old?.id ?? `${module}-${recordKey}`, module, recordKey, payload, version: (old?.version ?? 0) + 1, createdAt: old?.createdAt ?? new Date().toISOString(), updatedAt: new Date().toISOString() }; this.records.set(key, row); return row; }
  async audit(actorId: string, action: string, entity: string, entityId: string, evidenceHash?: string) { const row = { id: `audit-${this.audits.length + 1}`, actorId, action, entity, entityId, evidenceHash, at: new Date().toISOString() }; this.audits.unshift(row); return row; }
  async listAudit(limit: number) { return this.audits.slice(0, limit); }
  async notify(recipientId: string, kind: string, title: string, body: string, entityType?: string, entityId?: string) { const row = { id: `notification-${this.notifications.length + 1}`, recipientId, kind, title, body, entityType, entityId, createdAt: new Date().toISOString() }; this.notifications.unshift(row); return row; }
  async listNotifications(recipientId: string) { return this.notifications.filter(n => n.recipientId === recipientId); }
}
