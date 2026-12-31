import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { AnalyticsDashboard, AnnouncementsFeed, OpportunitiesBoard } from './session7';
import { GovernanceDashboard, TechnologyReviewQueue } from './session8';
import { Phase2Workspace } from './phase2';
import { BRANDING } from './branding';
import { AttachmentPanel, AttachmentQueueHandle } from './attachments';
import { I18nProvider, LanguageSwitcher, t as translate, useI18n } from './i18n';
import { MessagingWorkspace } from './messaging';
import { DepartmentRequestPanel, FinanceDashboard, ProcurementRecordDetails } from './phaseG';
import { LeadershipDashboard } from './leadership';
import { ApiErrorNotice, friendlyHttpError } from './apiError';

type Field = { key: string; label: string; kind: 'text' | 'textarea' | 'number' | 'date' | 'choice'; required: boolean; options?: string[] };
type System = { id: string; name: string; slug: string; fields: Field[]; status: string; workflowStatus: string; available: boolean };
type DomainCase = { id: string; caseKey: string; systemSlug: string; title: string; state: 'draft' | 'submitted' | 'under_review' | 'revision_requested' | 'technically_approved' | 'technically_rejected'; data: Record<string, unknown>; version: number; reviewCycle?: number; ownerId: string; createdAt: string; updatedAt: string; studentStatus?: string; reviewerId?: string; decisionDate?: string; comments?: string; nextStep?: string };
type CaseEvent = { id: string; eventType: string; fromState?: string; toState?: string; createdAt: string; actorId: string };
type CaseLink = { id: string; targetSystemSlug: string; targetCaseKey: string; targetTitle: string; relationship: string; createdAt: string };
type SessionUser = { id: string; name: string; email: string; roles: string[]; department?: string };
type ProcurementStage = 'request' | 'specification' | 'budget-check' | 'approval-3' | 'approval-2' | 'approval-1' | 'tender' | 'evaluation' | 'award' | 'purchase-order' | 'receipt' | 'closure';
type ProcurementRecord = { id: string; recordKey: string; version: number; title: string; stage: ProcurementStage; amount: number; currency: string; justification: string; progress: { current: ProcurementStage; currentLabel: string; completed: number; total: number; stages: { stage: ProcurementStage; label: string; status: string }[] }; [key: string]: unknown };
type ApiRecord = { recordKey: string; payload: Record<string, unknown>; version: number; id: string };


const API_ORIGIN = ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_GW_API_BASE ?? '').replace(/\/$/, '');
const API_ROOT = `${API_ORIGIN}/api`;
const LOGIN_URL = `${API_ORIGIN}/auth/login`;
const STUDENT_REGISTER_URL = `${API_ORIGIN}/auth/register/student`;
const STAFF_ROLES = ['teacher', 'finance', 'procurement', 'lab_manager', 'second_leader', 'third_dean', 'first_dean'] as const;
const TOKEN_KEY = 'gw-innovate-access-token';

async function api<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_ROOT}${path}`, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...init.headers } });
  const text = await response.text();
  let body: unknown = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = text; }
  if (!response.ok) throw new Error(friendlyHttpError(response.status, body));
  if (!text) return {} as T;
  return body as T;
}

function Login({ onLogin }: { onLogin: (token: string, user: SessionUser) => void }) {
  const { language } = useI18n();
  void language;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch(registering ? STUDENT_REGISTER_URL : LOGIN_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(registering ? { name: fullName, email, password } : { email, password }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Sign in failed');
      onLogin(body.accessToken, body.user);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Sign in failed'); }
    finally { setBusy(false); }
  }
  return <main className="login-shell"><section className="login-card">
    <div className="login-language"><LanguageSwitcher /></div><img className="institution-logo login-logo" src={BRANDING.logoSrc} alt={`${BRANDING.institutionName} official logo`} /><p className="eyebrow">{BRANDING.institutionName.toUpperCase()}</p><h1>{BRANDING.productName}</h1>
    <p className="muted">{translate(registering ? 'Create your student account to join GW INNOVATE.' : 'Sign in to view the systems and records your account can access.')}</p>
    <form onSubmit={submit} className="stack">
      {registering && <label>{translate('Full name')}<input autoComplete="name" value={fullName} onChange={event => setFullName(event.target.value)} required maxLength={160} /></label>}
      <label>Email<input autoComplete="username" type="email" value={email} onChange={event => setEmail(event.target.value)} required /></label>
      <label>{translate('Password')}<input autoComplete={registering ? 'new-password' : 'current-password'} type="password" value={password} onChange={event => setPassword(event.target.value)} required minLength={registering ? 12 : 8} maxLength={128} /></label>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? (registering ? translate('Creating account…') : translate('Signing in…')) : (registering ? translate('Create student account') : translate('Sign in'))}</button>
    </form>
    <button type="button" className="text-button auth-toggle" onClick={() => { setRegistering(!registering); setError(''); }}>{translate(registering ? 'Already registered? Sign in' : 'Student? Sign up')}</button>
    <p className="privacy-note">Access is checked by the GW INNOVATE API. Do not enter credentials on a shared device.</p>
  </section></main>;
}

function ProcurementWorkspace({ token, user, onBack }: { token: string; user: SessionUser; onBack: () => void }) {
  const [records, setRecords] = useState<ProcurementRecord[]>([]);
  const [selected, setSelected] = useState<ProcurementRecord | null>(null);
  const [stageValue, setStageValue] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const stageFields: Partial<Record<ProcurementStage, { key: string; label: string }>> = { specification: { key: 'specification', label: 'Specification' }, 'budget-check': { key: 'budgetReference', label: 'Budget reference' }, tender: { key: 'tenderReference', label: 'Tender reference' }, evaluation: { key: 'evaluationSummary', label: 'Evaluation summary' }, award: { key: 'awardReference', label: 'Award reference' }, 'purchase-order': { key: 'purchaseOrderReference', label: 'Purchase order reference' }, receipt: { key: 'receiptReference', label: 'Receipt reference' } };
  async function load() { try { const result = await api<{ records: ProcurementRecord[] }>('/procurement/requisitions', token); setRecords(result.records); if (selected) setSelected(result.records.find(row => row.recordKey === selected.recordKey) ?? null); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load procurement requests'); } }
  useEffect(() => { void load(); }, [token]);
  async function advance() { if (!selected) return; const next = selected.progress.stages.find(item => item.status === 'upcoming'); if (!next) return; const field = stageFields[next.stage]; if (field && !stageValue.trim()) { setError(`${field.label} is required before advancing.`); return; } setBusy(true); setError(''); try { const body: Record<string, unknown> = { stage: next.stage, expectedVersion: selected.version }; if (field) body[field.key] = stageValue.trim(); await api(`/procurement/requisitions/${encodeURIComponent(selected.recordKey)}/stage`, token, { method: 'PATCH', body: JSON.stringify(body) }); setStageValue(''); setNotice(`Advanced to ${next.label}. The transition was audited.`); await load(); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not advance stage'); } finally { setBusy(false); } }
  const next = selected?.progress.stages.find(item => item.status === 'upcoming');
  const field = next ? stageFields[next.stage] : undefined;
  return <section className="procurement-workspace"><div className="case-heading"><div><button className="text-button" onClick={onBack}>← All systems</button><p className="eyebrow">PROCUREMENT MANAGEMENT · SYSTEM 4</p><h2>12-stage procurement lifecycle</h2><p className="muted">Each stage is server-authorized, sequential, version-checked, and audited.</p></div><span className="status-chip">DOMAIN WORKFLOW</span></div>{error && <div className="notice error">{error}</div>}{notice && <div className="notice success">{notice}</div>}<div className="procurement-grid"><section className="record-list"><div className="list-heading"><h3>Requests</h3><span>{records.length} loaded</span></div><ul>{records.map(row => <li key={row.recordKey} className={selected?.recordKey === row.recordKey ? 'current' : ''}><button className="case-summary" onClick={() => setSelected(row)}><strong>{row.title}</strong><span>{row.progress.currentLabel} · {row.amount} {row.currency}</span><small>{row.recordKey}</small></button></li>)}</ul>{records.length === 0 && <div className="blank-records"><p>No procurement requests visible.</p><small>Create requests through the authorized procurement API or idea handoff.</small></div>}</section><section className="procurement-detail">{selected ? <><h3>{selected.title}</h3><p className="muted">{selected.justification}</p><ProcurementRecordDetails token={token} record={selected} canEdit={user.roles.includes('procurement')} onUpdated={() => void load()}/><div className="stage-progress" aria-label="Procurement stage progress">{selected.progress.stages.map((stage, index) => <div className={`stage-step ${stage.status}`} key={stage.stage}><span>{index + 1}</span><small>{stage.label}</small></div>)}</div><div className="advance-panel"><strong>Current stage: {selected.progress.currentLabel}</strong><span>{selected.progress.completed} of {selected.progress.total} stages complete</span>{next ? <><p>Next: <b>{next.label}</b></p>{field && <label>{field.label}<input value={stageValue} onChange={event => setStageValue(event.target.value)} /></label>}<button className="primary" disabled={busy || !user.roles.length} onClick={() => void advance()}>{busy ? 'Advancing…' : `Advance to ${next.label}`}</button></> : <p className="success-text">Closed. All 12 stages are complete.</p>}</div><AttachmentPanel token={token} resourceType="record" resourceKey={selected.recordKey} resourceQualifier="procurement-management" title="Procurement specifications and evidence"/>{['budget-check','approval-3','approval-2','approval-1','tender','evaluation','award','purchase-order','receipt','closure'].includes(selected.stage) ? <AttachmentPanel token={token} resourceType="record" resourceKey={`procurement-${selected.recordKey}`} resourceQualifier="finance-budget-request" title="Finance budget documents"/> : null}</> : <div className="empty-state"><h3>Select a procurement request</h3><p>View the authoritative stage history and advance only when your role is authorized.</p></div>}</section></div></section>;
}


function SupplierIntelligencePanel({ token }: { token: string }) {
  const [suppliers, setSuppliers] = useState<ApiRecord[]>([]); const [prices, setPrices] = useState<ApiRecord[]>([]); const [error, setError] = useState('');
  async function load() { try { const [s, p] = await Promise.all([api<{ suppliers: ApiRecord[] }>('/suppliers', token), api<{ prices: ApiRecord[] }>('/market-prices', token)]); setSuppliers(s.suppliers); setPrices(p.prices); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load supplier intelligence'); } }
  useEffect(() => { void load(); }, [token]);
  return <div className="intelligence-grid"><section className="detail-data"><div className="list-heading"><h3>Supplier Directory</h3><button className="text-button" onClick={() => void load()}>Refresh</button></div>{error && <p className="error">{error}</p>}{suppliers.length ? suppliers.map(row => <div className="related-case" key={row.recordKey}><strong>{String(row.payload.name)}</strong><span>{String(row.payload.deliveryCapacity)} · {String(row.payload.verificationStatus)}</span><small>{String(row.payload.contactInfo ?? '')}</small></div>) : <p className="muted">No supplier records are available to this account.</p>}</section><section className="detail-data"><h3>Market Prices</h3>{prices.length ? prices.map(row => <div className="related-case" key={row.recordKey}><strong>{String(row.payload.productName)} — {String(row.payload.price)} / {String(row.payload.unit)}</strong><span>{String(row.payload.priceDate)} · supplier {String(row.payload.supplierId)}</span></div>) : <p className="muted">No quoted prices are available.</p>}</section></div>;
}

function LaboratoryWorkspace({ token, onBack }: { token: string; onBack: () => void }) {
  const [equipment, setEquipment] = useState<ApiRecord[]>([]); const [bookings, setBookings] = useState<ApiRecord[]>([]); const [error, setError] = useState('');
  async function load() { try { const [e, b] = await Promise.all([api<{ equipment: ApiRecord[] }>('/laboratory/equipment', token), api<{ bookings: ApiRecord[] }>('/laboratory/bookings', token)]); setEquipment(e.equipment); setBookings(b.bookings); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load laboratory calendar'); } }
  useEffect(() => { void load(); }, [token]);
  return <section className="procurement-workspace"><div className="case-heading"><div><button className="text-button" onClick={onBack}>← All systems</button><p className="eyebrow">RESEARCH & LABORATORIES · SYSTEM 9</p><h2>Laboratory Equipment Booking</h2><p className="muted">Availability, booking windows, and completed testing records are enforced by the server.</p></div><span className="status-chip">CALENDAR</span></div>{error && <div className="notice error">{error}</div>}<div className="case-layout"><section className="record-list"><div className="list-heading"><h3>Equipment</h3><span>{equipment.length} loaded</span></div>{equipment.map(row => <div className="related-case" key={row.recordKey}><strong>{String(row.payload.equipmentName)}</strong><span>{String(row.payload.status)} · {String(row.payload.location)}</span><AttachmentPanel token={token} resourceType="record" resourceKey={row.recordKey} resourceQualifier="laboratory-equipment" title="Equipment files"/></div>)}{!equipment.length && <p className="muted">No equipment inventory is available.</p>}</section><section className="form-area"><div className="list-heading"><h3>Booking calendar</h3><button className="text-button" onClick={() => void load()}>Refresh</button></div>{bookings.length ? bookings.map(row => <div className="related-case" key={row.recordKey}><strong>{String(row.payload.equipmentId)} · {String(row.payload.status)}</strong><span>{new Date(String(row.payload.startsAt)).toLocaleString()} → {new Date(String(row.payload.endsAt)).toLocaleString()}</span><small>{String(row.payload.purpose)}</small><AttachmentPanel token={token} resourceType="record" resourceKey={row.recordKey} resourceQualifier="laboratory-booking" title="Research evidence"/></div>) : <p className="muted">No bookings yet. Use the booking API to request a slot.</p>}</section></div></section>;
}


function MentorshipInbox({ token, roles = [] }: { token: string; roles?: string[] }) {
  const [requests, setRequests] = useState<ApiRecord[]>([]); const [teachers, setTeachers] = useState<ApiRecord[]>([]); const [assignments, setAssignments] = useState<ApiRecord[]>([]); const [department, setDepartment] = useState(''); const [teacherId, setTeacherId] = useState(''); const [ideaKey, setIdeaKey] = useState(''); const [message, setMessage] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const student = roles.includes('student');
  async function load() { try { const [r, a] = await Promise.all([api<{ requests: ApiRecord[] }>('/mentorship/requests', token), api<{ assignments: ApiRecord[] }>('/mentorship/assignments', token)]); setRequests(r.requests); setAssignments(a.assignments); if (student) setTeachers((await api<{ teachers: ApiRecord[] }>(`/mentorship/teachers${department ? `?department=${encodeURIComponent(department)}` : ''}`, token)).teachers); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load mentorship workspace'); } }
  async function decide(key: string, decision: 'accepted' | 'declined') { try { await api(`/mentorship/requests/${encodeURIComponent(key)}/decision`, token, { method: 'PATCH', body: JSON.stringify({ decision }) }); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not decide mentorship request'); } }
  async function submit(event: FormEvent) { event.preventDefault(); try { await api('/mentorship/requests', token, { method: 'POST', body: JSON.stringify({ key: `mentor-${Date.now()}`, teacherId, innovationIdeaKey: ideaKey, message }) }); setNotice('Mentorship request submitted.'); setTeacherId(''); setIdeaKey(''); setMessage(''); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not submit mentorship request'); } }
  useEffect(() => { void load(); }, [token, department]);
  const statusLabel = (status: unknown) => { const value = String(status); const label = value === 'declined' ? 'Rejected' : value === 'accepted' ? 'Accepted' : value === 'pending' ? 'Pending' : value.replace(/_/g, ' '); return translate(label); };
  return <section className="network-panel"><div className="case-heading"><div><p className="eyebrow">STUDENT & TEACHER NETWORK · SYSTEM 8</p><h2>Mentorship</h2><p className="muted">Teacher discovery, requests, decisions, and active assignment progress.</p></div><button className="text-button" onClick={() => void load()}>Refresh</button></div>{error && <div className="notice error">{error}</div>}{notice && <div className="notice success">{notice}</div>}{student && <><div className="list-heading"><h3>{translate('Available teachers')}</h3><input aria-label="Department filter" placeholder="Department filter" value={department} onChange={e => setDepartment(e.target.value)} /></div><div className="record-list">{teachers.map(row => <button className="related-case" key={row.recordKey} onClick={() => setTeacherId(String((row as ApiRecord & { teacherId?: string }).teacherId ?? row.recordKey))}><strong>{String(row.payload.expertise)}</strong><span>{String(row.payload.department)} · {String((row as ApiRecord & { teacherId?: string }).teacherId ?? row.recordKey)}{teacherId === String((row as ApiRecord & { teacherId?: string }).teacherId ?? row.recordKey) ? ' · selected' : ''}</span></button>)}</div><form className="domain-form" onSubmit={submit}><h3>Request mentorship</h3><label>Innovation idea or project key<input value={ideaKey} onChange={e => setIdeaKey(e.target.value)} required /></label><label>Message<textarea value={message} onChange={e => setMessage(e.target.value)} required rows={2} /></label><button className="primary" disabled={!teacherId}>{translate('Send mentorship request')}</button><small>[INSTITUTIONAL CONFIRMATION REQUIRED] Confirm teacher visibility, department taxonomy, and request SLA.</small></form><div className="record-list"><h3>{translate('Your mentorship requests')}</h3>{requests.length ? requests.map(row => <div className="network-request" key={row.recordKey}><strong>{String(row.payload.innovationIdeaKey ?? row.payload.projectKey)}</strong><span>Teacher {String(row.payload.teacherId)}</span><small>Status: {statusLabel(row.payload.status)} · due {String(row.payload.dueAt ?? 'not set')}</small></div>) : <p className="muted">{translate('No mentorship requests are waiting.')}</p>}</div></>}{!student && <><h3>{translate('Teacher Mentorship Inbox')}</h3>{requests.map(row => <div className="network-request" key={row.recordKey}><strong>{String(row.payload.message)}</strong><span>Student {String(row.payload.studentId)} · Idea/project {String(row.payload.innovationIdeaKey ?? row.payload.projectKey)}</span><small>Status: {statusLabel(row.payload.status)} · due {String(row.payload.dueAt ?? 'not set')}</small>{row.payload.status === 'pending' && <div className="case-actions"><button className="primary" onClick={() => void decide(row.recordKey, 'accepted')}>Accept</button><button onClick={() => void decide(row.recordKey, 'declined')}>Reject</button></div>}</div>)}</>}{assignments.map(row => <div className="network-request" key={row.recordKey}><strong>Active mentorship assignment</strong><span>{String(row.payload.innovationIdeaKey ?? row.payload.projectKey)} · progress {String(row.payload.progressPercent ?? 0)}%</span><small>{String(row.payload.progressSummary ?? '')}</small></div>)}</section>;
}

function MaterialRequestPanel({ token }: { token: string }) {
  const [requests, setRequests] = useState<ApiRecord[]>([]); const [projectKey, setProjectKey] = useState(''); const [name, setName] = useState(''); const [quantity, setQuantity] = useState(''); const [unit, setUnit] = useState(''); const [justification, setJustification] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  async function load() { try { setRequests((await api<{ requests: ApiRecord[] }>('/material-requests', token)).requests); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load material requests'); } }
  useEffect(() => { void load(); }, [token]);
  async function submit(event: FormEvent) { event.preventDefault(); setError(''); setNotice(''); try { await api('/material-requests', token, { method: 'POST', body: JSON.stringify({ key: `materials-${Date.now()}`, projectKey, materials: [{ name, quantity: Number(quantity), unit }], justification }) }); setNotice('Material request submitted for supervisor approval.'); setProjectKey(''); setName(''); setQuantity(''); setUnit(''); setJustification(''); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not submit material request'); } }
  return <section className="network-panel"><div className="list-heading"><h3>Material Requests</h3><button className="text-button" onClick={() => void load()}>Refresh</button></div>{error && <div className="notice error">{error}</div>}{notice && <div className="notice success">{notice}</div>}<form className="domain-form material-form" onSubmit={submit}><label>Project key<input value={projectKey} onChange={e => setProjectKey(e.target.value)} required /></label><label>Material name<input value={name} onChange={e => setName(e.target.value)} placeholder="10kg copper wire" required /></label><label>Quantity<input type="number" min="0.01" step="any" value={quantity} onChange={e => setQuantity(e.target.value)} required /></label><label>Unit<input value={unit} onChange={e => setUnit(e.target.value)} placeholder="kg, boards, units" required /></label><label>Justification<textarea value={justification} onChange={e => setJustification(e.target.value)} required rows={2} /></label><button className="primary">Request materials</button></form>{requests.map(row => <div className="network-request" key={row.recordKey}><strong>{String(row.payload.projectKey)}</strong><span>{String((Array.isArray(row.payload.materials) && row.payload.materials[0] && typeof row.payload.materials[0] === 'object' ? (row.payload.materials[0] as Record<string, unknown>).name : undefined) ?? 'Materials')} · {String(row.payload.status)}</span><small>{String(row.payload.justification)}</small><AttachmentPanel token={token} resourceType="record" resourceKey={row.recordKey} resourceQualifier="material-request" title="Material request files"/></div>)}</section>;
}


function ContractsDashboard({ token }: { token: string }) {
  const [contracts, setContracts] = useState<ApiRecord[]>([]); const [selected, setSelected] = useState<ApiRecord | null>(null); const [milestones, setMilestones] = useState<ApiRecord[]>([]); const [title, setTitle] = useState(''); const [partnerName, setPartnerName] = useState(''); const [error, setError] = useState('');
  async function load() { try { setContracts((await api<{ contracts: ApiRecord[] }>('/contracts', token)).contracts); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load contracts'); } }
  async function open(row: ApiRecord) { setSelected(row); try { setMilestones((await api<{ milestones: ApiRecord[] }>(`/contracts/${encodeURIComponent(row.recordKey)}/milestones`, token)).milestones); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load milestones'); } }
  useEffect(() => { void load(); }, [token]);
  async function create(event: FormEvent) { event.preventDefault(); try { await api('/contracts', token, { method: 'POST', body: JSON.stringify({ key: `contract-${Date.now()}`, title, partnerName, startDate: '2026-12-01', endDate: '2027-12-01', milestones: [{ key: 'initial-deliverable', title: 'Initial deliverable', dueDate: '2027-03-01' }] }) }); setTitle(''); setPartnerName(''); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not create contract'); } }
  async function action(path: string, body: Record<string, unknown>) { try { await api(path, token, { method: 'PATCH', body: JSON.stringify(body) }); await load(); if (selected) await open(selected); } catch (e) { setError(e instanceof Error ? e.message : 'Could not update contract'); } }
  return <section className="procurement-workspace"><div className="case-heading"><div><p className="eyebrow">CONTRACTS & PARTNERSHIPS · SYSTEM 11</p><h2>Contracts dashboard</h2><p className="muted">Milestone verification is required before a contract can be completed. Commercial terms remain [INSTITUTIONAL CONFIRMATION REQUIRED].</p></div><button className="text-button" onClick={() => void load()}>Refresh</button></div>{error && <div className="notice error">{error}</div>}<form className="domain-form material-form" onSubmit={create}><label>Contract title<input value={title} onChange={e => setTitle(e.target.value)} required /></label><label>Partner name<input value={partnerName} onChange={e => setPartnerName(e.target.value)} required /></label><button className="primary">Create draft contract</button></form><div className="case-layout"><section className="record-list"><div className="list-heading"><h3>Contracts</h3><span>{contracts.length} loaded</span></div>{contracts.map(row => <button className="case-summary" key={row.recordKey} onClick={() => void open(row)}><strong>{String(row.payload.title)}</strong><span>{String(row.payload.partnerName)} · {String(row.payload.status)}</span></button>)}</section><section className="form-area">{selected ? <><h3>{String(selected.payload.title)}</h3><p className="muted">Status: {String(selected.payload.status)}</p>{milestones.map(m => <div className="related-case" key={m.recordKey}><strong>{String(m.payload.title)}</strong><span>{String(m.payload.dueDate)} · {String(m.payload.status)}</span>{selected.payload.status === 'active' && m.payload.status === 'open' && <button onClick={() => void action(`/contracts/${selected.recordKey}/milestones/${String(m.payload.key)}/verify`, {})}>Verify milestone</button>}</div>)}{selected.payload.status === 'draft' && <button className="primary" onClick={() => void action(`/contracts/${selected.recordKey}/status`, { status: 'active' })}>Activate contract</button>}{selected.payload.status === 'active' && milestones.every(m => m.payload.status === 'verified') && <button className="primary" onClick={() => void action(`/contracts/${selected.recordKey}/status`, { status: 'completed' })}>Complete contract</button>}<AttachmentPanel token={token} resourceType="record" resourceKey={selected.recordKey} resourceQualifier="contract-partnership" title="Contract documents"/></> : <p className="muted">Select a contract to track milestones.</p>}</section></div></section>;
}

function StartupsDashboard({ token, userId, roles }: { token: string; userId: string; roles: string[] }) {
  const [startups, setStartups] = useState<ApiRecord[]>([]); const [businessName, setBusinessName] = useState(''); const [innovationIdeaKey, setInnovationIdeaKey] = useState(''); const [selected, setSelected] = useState<ApiRecord | null>(null); const [requests, setRequests] = useState<ApiRecord[]>([]); const [inbox, setInbox] = useState<ApiRecord[]>([]); const [description, setDescription] = useState(''); const [error, setError] = useState('');
  const isHubAdmin = roles.some(role => ['admin', 'first_dean', 'second_leader'].includes(role));
  async function load() {
    try {
      const result = await api<{ startups: ApiRecord[] }>('/startups', token); setStartups(result.startups);
      if (isHubAdmin) setInbox((await api<{ requests: ApiRecord[] }>('/startup-support-requests', token)).requests);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load startup records'); }
  }
  useEffect(() => { void load(); }, [token, userId, isHubAdmin]);
  async function create(event: FormEvent) { event.preventDefault(); try { await api('/startups', token, { method: 'POST', body: JSON.stringify({ key: `startup-${Date.now()}`, businessName, innovationIdeaKey }) }); setBusinessName(''); setInnovationIdeaKey(''); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not create startup'); } }
  async function select(row: ApiRecord) { setSelected(row); try { setRequests((await api<{ requests: ApiRecord[] }>(`/startups/${encodeURIComponent(row.recordKey)}/support-requests`, token)).requests); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load support requests'); } }
  async function requestSupport(event: FormEvent) { event.preventDefault(); if (!selected) return; try { await api(`/startups/${encodeURIComponent(selected.recordKey)}/support-requests`, token, { method: 'POST', body: JSON.stringify({ key: `support-${Date.now()}`, supportType: 'mentorship', description }) }); setDescription(''); await select(selected); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not submit support request'); } }
  async function decide(key: string, decision: 'approved' | 'declined', version: number) { try { await api(`/startup-support-requests/${encodeURIComponent(key)}/decision`, token, { method: 'PATCH', body: JSON.stringify({ decision, expectedVersion: version, reason: `Hub admin ${decision} decision` }) }); await load(); if (selected) await select(selected); } catch (e) { setError(e instanceof Error ? e.message : 'Could not decide support request'); } }
  async function advance(row: ApiRecord) { const status = String(row.payload.status); const next: Record<string, string> = { idea: 'validating', validating: 'prototype', prototype: 'launched' }; if (!next[status]) return; try { const result = await api<{ startup: ApiRecord }>(`/startups/${encodeURIComponent(row.recordKey)}/status`, token, { method: 'PATCH', body: JSON.stringify({ status: next[status], expectedVersion: row.version }) }); setSelected(result.startup); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not advance startup lifecycle'); } }
  return <section className="procurement-workspace"><div className="case-heading"><div><p className="eyebrow">STARTUP & BUSINESS HUB · SYSTEM 12</p><h2>Startups dashboard</h2><p className="muted">Startup lifecycle is sequential and version-checked. Eligibility and business policy require institutional confirmation.</p></div><button className="text-button" onClick={() => void load()}>Refresh</button></div>{error && <div className="notice error">{error}</div>}
    {isHubAdmin && <section className="network-panel"><div className="list-heading"><h3>Hub decision inbox</h3><span>{inbox.length} pending</span></div>{inbox.length ? inbox.map(row => <div className="network-request" key={row.recordKey}><strong>{String(row.payload.startupBusinessName)} · {String(row.payload.supportType)}</strong><span>Startup {String(row.payload.startupKey)} · Founder {String(row.payload.requesterId)}</span><small>{String(row.payload.description)}{row.payload.amount !== undefined ? ` · Amount: ${String(row.payload.amount)}` : ''}</small><div className="case-actions"><button className="primary" onClick={() => void decide(row.recordKey, 'approved', row.version)}>Approve</button><button onClick={() => void decide(row.recordKey, 'declined', row.version)}>Decline</button></div></div>) : <p className="muted">No pending Startup Support Requests.</p>}</section>}
    <form className="domain-form material-form" onSubmit={create}><label>Business name<input value={businessName} onChange={e => setBusinessName(e.target.value)} required /></label><label>Innovation Idea key<input value={innovationIdeaKey} onChange={e => setInnovationIdeaKey(e.target.value)} required /></label><button className="primary">Create startup</button></form><div className="case-layout"><section className="record-list">{startups.map(row => <button className="case-summary" key={row.recordKey} onClick={() => void select(row)}><strong>{String(row.payload.businessName)}</strong><span>{String(row.payload.status)} · founder {String(row.payload.founderId)}</span></button>)}</section><section className="form-area">{selected ? <><h3>{String(selected.payload.businessName)}</h3><p className="muted">Lifecycle: {String(selected.payload.status)} · Innovation Idea {String(selected.payload.innovationIdeaKey)}</p>{String(selected.payload.status) !== 'launched' && <button className="primary" onClick={() => void advance(selected)}>Advance to {{ idea: 'validating', validating: 'prototype', prototype: 'launched' }[String(selected.payload.status)] ?? 'next stage'}</button>}{selected.payload.founderId === userId && <form className="stack" onSubmit={requestSupport}><label>Support or mentorship request<textarea value={description} onChange={e => setDescription(e.target.value)} required rows={3} /></label><button className="primary">Request Hub support</button></form>}<AttachmentPanel token={token} resourceType="startup" resourceKey={selected.recordKey} title="Business plan and startup files"/>{requests.map(row => <div className="related-case" key={row.recordKey}><strong>{String(row.payload.supportType)} · {String(row.payload.status)}</strong><small>{String(row.payload.description)}</small></div>)}</> : <p className="muted">Select a startup to view its status and support requests.</p>}</section></div></section>;
}

function UserManagement({ token }: { token: string }) {
  const { language } = useI18n();
  void language;
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [roles, setRoles] = useState<string[]>(['teacher']); const [department, setDepartment] = useState(''); const [notice, setNotice] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  function toggleRole(role: string) { setRoles(current => current.includes(role) ? current.filter(item => item !== role) : [...current, role]); }
  async function submit(event: FormEvent) { event.preventDefault(); setBusy(true); setError(''); setNotice(''); try { const result = await api<{ name: string; email: string; roles: string[] }>('/admin/users', token, { method: 'POST', body: JSON.stringify({ name, email, password, roles, ...(department ? { department } : {}) }) }); setNotice(`Created ${result.name} (${result.email}) with ${result.roles.join(', ')}. Share the temporary password securely and ask them to change it.`); setName(''); setEmail(''); setPassword(''); setDepartment(''); setRoles(['teacher']); } catch (e) { setError(e instanceof Error ? e.message : 'Could not create user'); } finally { setBusy(false); } }
  return <section className="user-management"><div className="case-heading"><div><p className="eyebrow">FIRST DEAN · ACCESS CONTROL</p><h2>User Management</h2><p className="muted">Create staff accounts and assign least-privilege roles. Temporary passwords must be shared out-of-band.</p></div></div>{error && <div className="notice error" role="alert">{error}</div>}{notice && <div className="notice success" role="status">{notice}</div>}<form className="domain-form staff-form" onSubmit={submit}><label>Full name<input autoComplete="name" value={name} onChange={e => setName(e.target.value)} required maxLength={160}/></label><label>Email<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={254}/></label><label>{translate('Temporary password')}<input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required/><small>At least 12 characters. Communicate this password privately.</small></label><label>{translate('Department (optional)')}<input value={department} onChange={e => setDepartment(e.target.value)} maxLength={160}/></label><fieldset className="role-picker"><legend>{translate('Assigned roles')}</legend>{STAFF_ROLES.map(role => <label key={role}><input type="checkbox" checked={roles.includes(role)} onChange={() => toggleRole(role)}/>{role.replace(/_/g, ' ')}</label>)}</fieldset><button className="primary" disabled={busy || roles.length === 0}>{busy ? translate('Creating account…') : translate('Create staff account')}</button></form></section>;
}

function AppContent() {
  const { language } = useI18n();
  void language;
  const attachmentQueue = useRef<AttachmentQueueHandle | null>(null);
  const [forceGenericIntake, setForceGenericIntake] = useState(false);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<SessionUser | null>(null);
  const [systems, setSystems] = useState<System[]>([]);
  const [active, setActive] = useState<System | null>(null);
  const [section, setSection] = useState<'systems' | 'opportunities' | 'announcements' | 'analytics' | 'governance' | 'technology' | 'phase2' | 'leadership' | 'users' | 'messaging'>('systems');
  const [cases, setCases] = useState<DomainCase[]>([]);
  const [selected, setSelected] = useState<DomainCase | null>(null);
  const [events, setEvents] = useState<CaseEvent[]>([]);
  const [caseLinks, setCaseLinks] = useState<CaseLink[]>([]);
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [targetSystem, setTargetSystem] = useState('');
  const [targetCaseKey, setTargetCaseKey] = useState('');
  const [relationship, setRelationship] = useState('related-to');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const availableCount = useMemo(() => systems.filter(system => system.available).length, [systems]);

  function signedIn(nextToken: string, nextUser: SessionUser) { localStorage.setItem(TOKEN_KEY, nextToken); setToken(nextToken); setUser(nextUser); }
  function signOut() { localStorage.removeItem(TOKEN_KEY); setToken(null); setUser(null); setSystems([]); setActive(null); setSection('systems'); setCases([]); setSelected(null); setEvents([]); setCaseLinks([]); setNotice(''); setError(''); }
  function resetForm() { setSelected(null); setEvents([]); setCaseLinks([]); setEditing(false); setTitle(''); setValues({}); setTargetCaseKey(''); }
  function setField(key: string, value: string) { setValues(current => ({ ...current, [key]: value })); }

  useEffect(() => {
    if (!token) return;
    let live = true;
    api<{ user: SessionUser }>('/me', token).then(result => { if (live) setUser(result.user); }).catch(() => { if (live) signOut(); });
    return () => { live = false; };
  }, [token]);
  useEffect(() => {
    if (!token || !user) return;
    let live = true; setLoading(true);
    api<{ systems: System[] }>('/systems', token).then(result => { if (live) setSystems(result.systems); })
      .catch(reason => { if (live) setError(reason instanceof Error ? reason.message : 'Could not load systems'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [token, user]);

  async function chooseSystem(system: System) {
    const session7Sections: Record<string, 'opportunities' | 'announcements' | 'analytics' | 'governance' | 'technology'> = { 'industry-opportunities': 'opportunities', 'communication-reporting': 'announcements', 'analytics-transparency': 'analytics', 'leadership-governance': 'governance', 'technology-department': 'technology' };
    const session7Section = session7Sections[system.slug];
    if (session7Section) { setActive(null); setSection(session7Section); setError(''); setNotice(''); return; }
    setSection('systems');
    setActive(system); setForceGenericIntake(false); setSelected(null); setEvents([]); setCaseLinks([]); setEditing(false); setTitle(''); setValues({}); setTargetCaseKey(''); setError(''); setNotice('');
    if (!token || !system.available) return;
    setLoading(true);
    try { const result = system.slug === 'innovation-incubation' && user?.roles.includes('student') ? await api<{ ideas: DomainCase[] }>('/innovation/ideas/dashboard', token) : await api<{ cases: DomainCase[] }>(`/systems/${system.slug}/cases`, token); setCases('ideas' in result ? result.ideas : result.cases); }
    catch (reason) { setCases([]); setError(reason instanceof Error ? reason.message : 'Could not load cases'); }
    finally { setLoading(false); }
  }

  function startEdit(row: DomainCase) {
    setSelected(row); setEditing(true); setTitle(row.title); setValues(Object.fromEntries(Object.entries(row.data).map(([key, value]) => [key, String(value)])));
    setEvents([]); setCaseLinks([]); setError('');
  }

  function encodeValues(system: System) {
    return Object.fromEntries(system.fields.filter(field => values[field.key] !== undefined && values[field.key] !== '')
      .map(field => [field.key, field.kind === 'number' ? Number(values[field.key]) : values[field.key]]));
  }

  async function loadHistory(row: DomainCase) {
    if (!token || !active) return;
    setSelected(row); setEditing(false); setTitle(row.title); setValues(Object.fromEntries(Object.entries(row.data).map(([key, value]) => [key, String(value)]))); setError('');
    try {
      const [detail, history] = await Promise.all([
        api<{ case: DomainCase; links: CaseLink[] }>(`/systems/${active.slug}/cases/${row.caseKey}`, token),
        api<{ events: CaseEvent[] }>(`/systems/${active.slug}/cases/${row.caseKey}/events`, token)
      ]);
      setSelected(detail.case); setCaseLinks(detail.links); setEvents(history.events);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load case history'); }
  }

  async function saveDraft(event: FormEvent) {
    event.preventDefault(); if (!token || !active) return; setBusy(true); setError(''); setNotice('');
    try {
      let result: { case: DomainCase };
      if (editing && selected) result = await api(`/systems/${active.slug}/cases/${selected.caseKey}`, token, { method: 'PATCH', body: JSON.stringify({ title, data: encodeValues(active), expectedVersion: selected.version }) });
      else result = await api(`/systems/${active.slug}/cases`, token, { method: 'POST', body: JSON.stringify({ title, data: encodeValues(active) }) });
      const wasEdit = editing;
      await attachmentQueue.current?.uploadQueued(result.case.caseKey, active.slug);
      await chooseSystem(active); setSelected(result.case); setTitle(result.case.title); setValues(Object.fromEntries(Object.entries(result.case.data).map(([key, value]) => [key, String(value)])));
      setNotice(wasEdit ? 'Draft saved. The change is recorded in case history.' : 'Draft created. No external notification was sent.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save this draft'); }
    finally { setBusy(false); }
  }

  async function submitCase(row: DomainCase) {
    if (!token || !active) return; setBusy(true); setError(''); setNotice('');
    try {
      const result = await api<{ case: DomainCase }>(`/systems/${active.slug}/cases/${row.caseKey}/submit`, token, { method: 'POST', body: JSON.stringify({ expectedVersion: row.version, idempotencyKey: crypto.randomUUID() }) });
      await chooseSystem(active); setSelected(result.case); setNotice('Submitted for the next configured review step. This does not imply approval or external delivery.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not submit this case'); }
    finally { setBusy(false); }
  }

  async function linkCase(event: FormEvent) {
    event.preventDefault(); if (!token || !active || !selected) return; setBusy(true); setError(''); setNotice('');
    try {
      await api(`/systems/${active.slug}/cases/${selected.caseKey}/links`, token, { method: 'POST', body: JSON.stringify({ targetSystem, targetCaseKey, relationship, expectedVersion: selected.version }) });
      const [detail, history, list] = await Promise.all([
        api<{ case: DomainCase; links: CaseLink[] }>(`/systems/${active.slug}/cases/${selected.caseKey}`, token),
        api<{ events: CaseEvent[] }>(`/systems/${active.slug}/cases/${selected.caseKey}/events`, token),
        api<{ cases: DomainCase[] }>(`/systems/${active.slug}/cases`, token)
      ]);
      setSelected(detail.case); setCaseLinks(detail.links); setEvents(history.events); setCases(list.cases); setTargetCaseKey('');
      setNotice('Cross-system relationship recorded. The source case version and history were updated.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not link these cases'); }
    finally { setBusy(false); }
  }

  if (!token) return <Login onLogin={signedIn} />;
  if (!user) return <main className="loading-screen">Checking your account session…</main>;
  const linkTargets = systems.filter(system => system.available && system.slug !== active?.slug);

  return <main className="app-shell">
    <header className="topbar"><a className="brand" href="#top" onClick={event => { event.preventDefault(); setActive(null); resetForm(); }}><img className="institution-logo header-logo" src={BRANDING.logoSmallSrc} alt="" aria-hidden="true" /><span><b>{BRANDING.productName}</b><small>{BRANDING.institutionName.toUpperCase()}</small></span></a><div className="user-menu"><span className="user-name">{user.name}<small>{user.roles.join(' · ') || translate('No assigned role')}</small></span><LanguageSwitcher /><button className="quiet-button" onClick={signOut}>Sign out</button></div></header>
    <section className="intro"><div><p className="eyebrow">INSTITUTIONAL WORKSPACE</p><h1>Innovation, projects and opportunity.</h1><p className="intro-copy">Create and track records in systems your account is permitted to use. Approval rules and institutional authorities are not inferred by this interface.</p></div><div className="summary-box"><strong>{systems.length || '—'}</strong><span>official systems</span><small>{availableCount} available to this account</small></div></section>
    {error && <ApiErrorNotice message={error} onDismiss={() => setError('')} />}
    {notice && <div className="notice success" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}>×</button></div>}
    <nav className="session7-shortcuts" aria-label="Institutional workspaces"><button className={section === 'systems' ? 'selected' : ''} onClick={() => { setSection('systems'); setActive(null); }}>Systems</button><button className={section === 'messaging' ? 'selected' : ''} onClick={() => { setSection('messaging'); setActive(null); }}>Messaging</button><button className={section === 'opportunities' ? 'selected' : ''} onClick={() => { setSection('opportunities'); setActive(null); }}>Opportunities</button><button className={section === 'announcements' ? 'selected' : ''} onClick={() => { setSection('announcements'); setActive(null); }}>Announcements</button>{user.roles.some(role => ['admin', 'first_dean', 'second_leader', 'third_dean'].includes(role)) && <button className={section === 'analytics' ? 'selected' : ''} onClick={() => { setSection('analytics'); setActive(null); }}>Analytics</button>}{user.roles.some(role => ['first_dean', 'second_leader', 'third_dean'].includes(role)) && <><button className={section === 'leadership' ? 'selected' : ''} onClick={() => { setSection('leadership'); setActive(null); }}>Leadership dashboard</button><button className={section === 'phase2' ? 'selected' : ''} onClick={() => { setSection('phase2'); setActive(null); }}>Phase 2</button></>}{user.roles.includes('first_dean') && <><button className={section === 'governance' ? 'selected' : ''} onClick={() => { setSection('governance'); setActive(null); }}>Governance</button><button className={section === 'users' ? 'selected' : ''} onClick={() => { setSection('users'); setActive(null); }}>User Management</button></>}{user.roles.some(role => ['teacher', 'third_dean'].includes(role)) && <button className={section === 'technology' ? 'selected' : ''} onClick={() => { setSection('technology'); setActive(null); }}>Technology Reviews</button>}</nav>
    <div className="case-intake-launcher"><label>{translate('New intake')}<select aria-label={translate('Select system for intake')} value={active?.slug ?? ''} onChange={event => { const target = systems.find(system => system.slug === event.target.value); if (target) { setSection('systems'); setActive(target); setForceGenericIntake(true); resetForm(); } }}><option value="">{translate('Choose system…')}</option>{systems.filter(system => system.available).map(system => <option key={system.slug} value={system.slug}>{translate(system.name)}</option>)}</select></label><button type="button" className="primary" disabled={!active} onClick={() => { if (active) { setSection('systems'); setForceGenericIntake(true); resetForm(); } }}>{translate('Create intake')}</button></div>
    <section className={`workspace ${section !== 'systems' ? 'tools-hidden' : ''}`}>
      <aside className="system-panel"><div className="panel-heading"><div><p className="eyebrow">PORTFOLIO</p><h2>Systems</h2></div>{loading && <span className="spinner-label">Loading</span>}</div><nav className="system-list" aria-label="Official GW systems">{systems.filter(system => system.available).map((system, index) => <button key={system.slug} className={`system-item ${active?.slug === system.slug ? 'selected' : ''}`} disabled={!system.available} onClick={() => void chooseSystem(system)}><span className="system-index">{String(index + 1).padStart(2, '0')}</span><span className="system-label">{translate(system.name)}<small>{translate('Domain intake available')}</small></span><span className="access-dot granted" /></button>)}</nav></aside>
      <section className="case-panel" aria-live="polite">{section === 'users' && user.roles.includes('first_dean') ? <UserManagement token={token} /> : !active ? <div className="empty-state"><div className="empty-icon">15</div><p className="eyebrow">EVIDENCE-FIRST SYSTEMS</p><h2>Select an available system</h2><p>System names are official. Counts and case records are loaded from the authenticated backend; no sample institutional records are seeded here.</p></div> : (!forceGenericIntake && active.slug === 'finance-administration') ? <><FinanceDashboard token={token} roles={user.roles} /><button className="text-button" onClick={() => { setActive(null); resetForm(); }}>← All systems</button></> : (!forceGenericIntake && active.slug === 'procurement-management') ? <><ProcurementWorkspace token={token} user={user} onBack={() => { setActive(null); resetForm(); }} /><SupplierIntelligencePanel token={token} /></> : (!forceGenericIntake && active.slug === 'research-laboratories') ? <LaboratoryWorkspace token={token} onBack={() => { setActive(null); resetForm(); }} /> : (!forceGenericIntake && active.slug === 'student-teacher-network') ? <><MentorshipInbox token={token} roles={user?.roles ?? []} /><button className="text-button" onClick={() => { setActive(null); resetForm(); }}>← All systems</button></> : (!forceGenericIntake && active.slug === 'contracts-partnerships') ? <><ContractsDashboard token={token} /><button className="text-button" onClick={() => { setActive(null); resetForm(); }}>← All systems</button></> : (!forceGenericIntake && active.slug === 'startup-business-hub') ? <><StartupsDashboard token={token} userId={user?.id ?? ''} roles={user?.roles ?? []} /><button className="text-button" onClick={() => { setActive(null); resetForm(); }}>← All systems</button></> : <>
        {(active.slug === 'project-accountability' || active.slug === 'project-resource-management') && <><DepartmentRequestPanel token={token} /><MaterialRequestPanel token={token} /></>}<div className="case-heading"><div><p className="eyebrow">{active.name}</p><h2>Domain records</h2><p className="muted">Persistent case intake · advanced decisions require approved configuration.</p></div><span className="status-chip">PARTIALLY IMPLEMENTED</span></div>
        <div className="workflow-warning"><strong>Workflow configuration required</strong><p>Draft creation and submission are enabled. Review assignment, approvals, external delivery, payment, publication, retention and other downstream actions are disabled until [INSTITUTIONAL CONFIRMATION REQUIRED].</p></div>
        <div className="case-layout">
          <section className="record-list"><div className="list-heading"><h3>{active.slug === 'innovation-incubation' ? 'Your idea dashboard' : 'Your accessible cases'}</h3><span>{cases.length} loaded</span></div>{cases.length === 0 ? <div className="blank-records"><p>No cases are currently visible for this system.</p><small>Create a draft to begin. Access rules are enforced server-side.</small></div> : <ul>{cases.map(row => <li key={row.caseKey} className={selected?.caseKey === row.caseKey ? 'current' : ''}><button className="case-summary" onClick={() => void loadHistory(row)}><strong>{row.title}</strong><span>{row.studentStatus ?? row.state} · v{row.version}</span>{row.reviewerId && <small>Reviewer: {row.reviewerId}{row.decisionDate ? ` · decision ${new Date(row.decisionDate).toLocaleDateString()}` : ''}</small>}{row.comments && <small>Comments: {row.comments}</small>}{row.nextStep && <small>{row.nextStep}</small>}<small>{new Date(row.updatedAt).toLocaleString()}</small></button>{['draft', 'revision_requested'].includes(row.state) && row.ownerId === user.id && <div className="case-actions"><button onClick={() => startEdit(row)}>Edit</button><button disabled={busy} onClick={() => void submitCase(row)}>Submit</button></div>}</li>)}</ul>}</section>
          <section className="form-area">
            <div className="form-heading"><div><h3>{editing ? 'Edit draft' : selected ? selected.title : 'Start a draft'}</h3>{selected && <small>Case {selected.caseKey} · version {selected.version}</small>}</div>{(selected || editing) && <button className="text-button" onClick={resetForm}>New draft</button>}</div>
            {(!selected || editing) && <form className="domain-form" onSubmit={event => void saveDraft(event)}><label>{translate('Case title')}<input value={title} onChange={event => setTitle(event.target.value)} minLength={3} maxLength={160} required /></label>{active.fields.map(field => { const submitRequired = field.required || active.slug === 'innovation-incubation' && ['teamMembers', 'departments'].includes(field.key); return <label key={field.key}>{translate(field.label)}{submitRequired && <span className="required"> *</span>}{field.kind === 'textarea' ? <textarea value={values[field.key] ?? ''} onChange={event => setField(field.key, event.target.value)} required={submitRequired} rows={3} /> : field.kind === 'choice' ? <select value={values[field.key] ?? ''} onChange={event => setField(field.key, event.target.value)} required={submitRequired}><option value="">{translate('Select…')}</option>{field.options?.map(option => <option key={option}>{option}</option>)}</select> : <input type={field.kind === 'number' ? 'number' : field.kind === 'date' ? 'date' : 'text'} min={field.kind === 'number' ? '0.0001' : undefined} step={field.kind === 'number' ? 'any' : undefined} value={values[field.key] ?? ''} onChange={event => setField(field.key, event.target.value)} required={submitRequired} />} </label>; })}<AttachmentPanel ref={attachmentQueue} token={token} resourceType="case" resourceQualifier={active.slug} autoUploadOnSave title={translate('Attach File')} /><button className="primary" disabled={busy}>{busy ? translate('Saving…') : editing ? translate('Save draft') : translate('Create draft')}</button></form>}
            {selected && !editing && <div className="detail-area">
              <div className="detail-data"><h4>Submitted information</h4>{active.fields.filter(field => selected.data[field.key] !== undefined).map(field => <div className="detail-row" key={field.key}><span>{field.label}</span><strong>{String(selected.data[field.key])}</strong></div>)}</div>
              <div className="detail-data"><h4>Related GW system cases</h4>{caseLinks.length ? caseLinks.map(link => <div className="related-case" key={link.id}><strong>{link.targetTitle}</strong><span>{systems.find(system => system.slug === link.targetSystemSlug)?.name ?? link.targetSystemSlug} · {link.relationship}</span><small>{link.targetCaseKey}</small></div>) : <p className="muted">No cross-system case links are recorded.</p>}
                {selected.state === 'draft' && selected.ownerId === user.id && linkTargets.length > 0 && <details className="link-editor"><summary>Link to another system case</summary><form className="domain-form" onSubmit={event => void linkCase(event)}><label>Target system<select value={targetSystem} onChange={event => setTargetSystem(event.target.value)} required><option value="">Choose system…</option>{linkTargets.map(system => <option key={system.slug} value={system.slug}>{system.name}</option>)}</select></label><label>Target case key<input value={targetCaseKey} onChange={event => setTargetCaseKey(event.target.value)} required /></label><label>Relationship label<input value={relationship} onChange={event => setRelationship(event.target.value)} minLength={3} maxLength={80} required /></label><button className="primary" disabled={busy || !targetSystem}>{busy ? 'Linking…' : 'Create verified link'}</button></form></details>}
              </div>
              {active.slug !== 'innovation-incubation' && <AttachmentPanel token={token} resourceType="case" resourceKey={selected.caseKey} resourceQualifier={active.slug} title="Case files and evidence"/>}<div className="history"><div className="list-heading"><h4>Case history</h4><button className="text-button" onClick={() => void loadHistory(selected)}>Refresh</button></div>{events.length ? events.map(item => <div className="history-event" key={item.id}><i /><span><strong>{item.eventType.split('-').join(' ')}</strong><small>{new Date(item.createdAt).toLocaleString()} · actor {item.actorId}</small></span></div>) : <p className="muted">No events are available for this case.</p>}</div>
            </div>}
          </section>
        </div>
      </>}</section>
    </section>
    {section === 'messaging' && <div className="session7-panel"><MessagingWorkspace token={token} userId={user.id} /></div>}
    {section === 'opportunities' && <div className="session7-panel"><OpportunitiesBoard token={token} user={user} onBack={() => setSection('systems')} /></div>}
    {section === 'announcements' && <div className="session7-panel"><AnnouncementsFeed token={token} user={user} onBack={() => setSection('systems')} /></div>}
    {section === 'analytics' && <div className="session7-panel"><AnalyticsDashboard token={token} user={user} onBack={() => setSection('systems')} /></div>}
    {section === 'governance' && <div className="session7-panel"><GovernanceDashboard token={token} user={user} onBack={() => setSection('systems')} /></div>}
    {section === 'technology' && <div className="session7-panel"><TechnologyReviewQueue token={token} user={user} onBack={() => setSection('systems')} /></div>}
    {section === 'leadership' && <div className="session7-panel"><LeadershipDashboard token={token} roles={user.roles} /></div>}
    {section === 'phase2' && <div className="session7-panel"><Phase2Workspace token={token} user={user} /></div>}
    <footer><span>GW INNOVATE · Evidence-first institutional workspace</span><span>API-connected · no seeded institutional data</span></footer>
  </main>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><I18nProvider><AppContent /></I18nProvider></React.StrictMode>);
