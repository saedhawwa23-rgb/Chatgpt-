import React, { FormEvent, useEffect, useState } from 'react';
import { t as translate } from './i18n';

type User = { id: string; name: string; roles: string[]; department?: string };
type Opportunity = { id: string; key: string; title: string; category: string; description: string; deadline: string; postedBy: string };
type Application = { id: string; key: string; opportunityKey: string; studentId: string; status: 'applied' | 'under_review' | 'accepted' | 'rejected'; version: number };
type Announcement = { id: string; key: string; title: string; body: string; audience: 'institution' | 'department'; department?: string; postedBy: string; createdAt: string };
type Analytics = { generatedAt: string; currentMonth: string; activeProjects: number; pendingProcurementRequests: number; approvedBudgetsThisMonth: { currency: string; amount: number; count: number }[]; activeStartups: number; metricNotes: string[] };
type SystemHealth = { generatedAt: string; systems: { systemSlug: string; systemName: string; recordCount: number }[]; metricNote: string };

const API_ORIGIN = ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_GW_API_BASE ?? '').replace(/\/$/, '');
async function api<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_ORIGIN}/api${path}`, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...init.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body as T;
}
const isPoster = (user: User) => user.roles.some(role => ['second_leader', 'teacher'].includes(role));
const isAnalyticsViewer = (user: User) => user.roles.some(role => ['admin', 'first_dean', 'second_leader', 'third_dean'].includes(role));

export function OpportunitiesBoard({ token, user, onBack }: { token: string; user: User; onBack?: () => void }) {
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [title, setTitle] = useState(''); const [category, setCategory] = useState('internship'); const [description, setDescription] = useState(''); const [deadline, setDeadline] = useState('');
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  async function load() {
    setError('');
    try {
      const result = await api<{ opportunities: Opportunity[] }>('/opportunities', token); setOpportunities(result.opportunities);
      if (user.roles.some(role => ['student', 'teacher', 'second_leader'].includes(role))) setApplications((await api<{ applications: Application[] }>('/opportunities/applications', token)).applications);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load opportunities'); }
  }
  useEffect(() => { void load(); }, [token, user.id]);
  async function post(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await api('/opportunities', token, { method: 'POST', body: JSON.stringify({ title, category, description, deadline }) }); setTitle(''); setDescription(''); setDeadline(''); setNotice('Opportunity posted.'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not post opportunity'); } finally { setBusy(false); }
  }
  async function apply(row: Opportunity) {
    setBusy(true); setError(''); setNotice('');
    try { await api(`/opportunities/${encodeURIComponent(row.key)}/applications`, token, { method: 'POST', body: JSON.stringify({}) }); setNotice('Application submitted.'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not apply'); } finally { setBusy(false); }
  }
  async function setStatus(application: Application, status: 'under_review' | 'accepted' | 'rejected') {
    setBusy(true); setError(''); setNotice('');
    try { await api(`/opportunities/applications/${encodeURIComponent(application.key)}/status`, token, { method: 'PATCH', body: JSON.stringify({ status }) }); setNotice(`Application marked ${status.replace(/_/g, ' ')}.`); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not update application'); } finally { setBusy(false); }
  }
  return <section className="session7-page"><div className="case-heading"><div>{onBack && <button className="text-button" onClick={onBack}>{translate("← All systems")}</button>}<p className="eyebrow">{translate("INDUSTRY & OPPORTUNITIES · SYSTEM 13")}</p><h2>{translate("Opportunities Board")}</h2><p className="muted">{translate("Internships, scholarships, competitions and grants from authorized institutional posters.")}</p></div><button className="text-button" onClick={() => void load()}>{translate("Refresh")}</button></div>
    {error && <div className="notice error" role="alert">{translate(error)}</div>}{notice && <div className="notice success" role="status">{translate(notice)}</div>}
    <div className="confirmation-note"><strong>{translate("[INSTITUTIONAL CONFIRMATION REQUIRED]")}</strong> {translate("No eligibility criteria are inferred. Deadlines are shown as supplied and do not add an unapproved eligibility rule.")}</div>
    {isPoster(user) && <form className="domain-form session7-form" onSubmit={event => void post(event)}><h3>{translate("Post an opportunity")}</h3><label>{translate("Title")}<input value={title} onChange={e => setTitle(e.target.value)} required minLength={3} maxLength={200} /></label><label>{translate("Category")}<select value={category} onChange={e => setCategory(e.target.value)}><option value="internship">{translate("Internship")}</option><option value="scholarship">{translate("Scholarship")}</option><option value="competition">{translate("Competition")}</option><option value="grant">{translate("Grant")}</option></select></label><label>{translate("Description")}<textarea value={description} onChange={e => setDescription(e.target.value)} required minLength={3} maxLength={5000} rows={4} /></label><label>{translate("Deadline")}<input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} required /></label><button className="primary" disabled={busy}>{translate(busy ? 'Saving…' : 'Publish opportunity')}</button></form>}
    <div className="session7-grid">{opportunities.map(row => { const ownApplication = applications.find(item => item.opportunityKey === row.key); return <article className="session7-card" key={row.id}><div className="session7-card-heading"><span className="status-chip">{row.category.replace(/-/g, ' ')}</span><span className="muted">{translate("Deadline ·") + ' '}{row.deadline}</span></div><h3>{row.title}</h3><p>{row.description}</p>{user.roles.includes('student') && (ownApplication ? <p className="status-line">{translate("Your status:") + ' '}<strong>{ownApplication.status.replace(/_/g, ' ')}</strong></p> : <button className="primary" disabled={busy} onClick={() => void apply(row)}>{translate("Apply")}</button>)}</article>; })}</div>
    {!opportunities.length && <div className="blank-records"><p>{translate("No opportunities are available yet.")}</p><small>{translate("Records shown here are loaded from the authenticated backend.")}</small></div>}
    {applications.length > 0 && !user.roles.includes('student') && <section className="network-panel"><div className="list-heading"><h3>{translate("Applications to your opportunities")}</h3><span>{applications.length} {translate("visible")}</span></div>{applications.map(application => <div className="network-request" key={application.id}><strong>{application.opportunityKey}</strong><span>{translate("Student") + ' '}{application.studentId} {translate("·") + ' '}{application.status.replace(/_/g, ' ')}</span>{application.status === 'applied' && <button disabled={busy} onClick={() => void setStatus(application, 'under_review')}>{translate("Mark under review")}</button>}{application.status === 'under_review' && <div className="case-actions"><button className="primary" disabled={busy} onClick={() => void setStatus(application, 'accepted')}>{translate("Accept")}</button><button disabled={busy} onClick={() => void setStatus(application, 'rejected')}>{translate("Reject")}</button></div>}</div>)}</section>}
  </section>;
}

export function AnnouncementsFeed({ token, user, onBack }: { token: string; user: User; onBack?: () => void }) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]); const [title, setTitle] = useState(''); const [body, setBody] = useState(''); const [audience, setAudience] = useState<'institution' | 'department'>('institution'); const [department, setDepartment] = useState(user.department ?? ''); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const canPost = user.roles.some(role => ['first_dean', 'second_leader'].includes(role));
  async function load() { try { setAnnouncements((await api<{ announcements: Announcement[] }>('/announcements', token)).announcements); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load announcements'); } }
  useEffect(() => { void load(); }, [token, user.id, user.department]);
  async function post(event: FormEvent) { event.preventDefault(); setBusy(true); setError(''); setNotice(''); try { await api('/announcements', token, { method: 'POST', body: JSON.stringify({ title, body, audience, ...(audience === 'department' ? { department } : {}) }) }); setTitle(''); setBody(''); setNotice('Announcement published and in-app recipients notified.'); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not publish announcement'); } finally { setBusy(false); } }
  return <section className="session7-page"><div className="case-heading"><div>{onBack && <button className="text-button" onClick={onBack}>{translate("← All systems")}</button>}<p className="eyebrow">{translate("COMMUNICATION & REPORTING · SYSTEM 14")}</p><h2>{translate("Announcements")}</h2><p className="muted">{translate("Institution-wide and department announcements, with in-app delivery to matching accounts.")}</p></div><button className="text-button" onClick={() => void load()}>{translate("Refresh")}</button></div>{error && <div className="notice error" role="alert">{translate(error)}</div>}{notice && <div className="notice success" role="status">{translate(notice)}</div>}
    {canPost && <form className="domain-form session7-form" onSubmit={event => void post(event)}><h3>{translate("Publish an announcement")}</h3><label>{translate("Title")}<input value={title} onChange={e => setTitle(e.target.value)} required minLength={3} maxLength={200} /></label><label>{translate("Audience")}<select value={audience} onChange={e => setAudience(e.target.value as 'institution' | 'department')}><option value="institution">{translate("Whole institution")}</option><option value="department">{translate("Specific department")}</option></select></label>{audience === 'department' && <label>{translate("Department")}<input value={department} onChange={e => setDepartment(e.target.value)} required maxLength={160} placeholder={translate("Exact department name")} /></label>}<label>{translate("Message")}<textarea value={body} onChange={e => setBody(e.target.value)} required minLength={3} maxLength={10000} rows={4} /></label><button className="primary" disabled={busy}>{translate(busy ? 'Publishing…' : 'Publish announcement')}</button></form>}
    <div className="announcement-feed">{announcements.map(row => <article className="session7-card announcement-card" key={row.id}><div className="session7-card-heading"><span className="status-chip">{row.audience === 'institution' ? 'Institution-wide' : row.department}</span><time>{new Date(row.createdAt).toLocaleString()}</time></div><h3>{row.title}</h3><p>{row.body}</p></article>)}</div>{!announcements.length && <div className="blank-records"><p>{translate("No announcements are available to this account.")}</p><small>{translate("Department notices are filtered by your account’s assigned department.")}</small></div>}
  </section>;
}

export function AnalyticsDashboard({ token, user, onBack }: { token: string; user: User; onBack?: () => void }) {
  const [analytics, setAnalytics] = useState<Analytics | null>(null); const [health, setHealth] = useState<SystemHealth | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function load() { if (!isAnalyticsViewer(user)) { setError('Institutional permission denied'); return; } setBusy(true); setError(''); try { const [a, h] = await Promise.all([api<{ analytics: Analytics }>('/analytics/summary', token), api<SystemHealth>('/analytics/system-health', token)]); setAnalytics(a.analytics); setHealth(h); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load analytics'); } finally { setBusy(false); } }
  useEffect(() => { void load(); }, [token, user.id]);
  if (!isAnalyticsViewer(user)) return <section className="session7-page"><h2>{translate("Analytics Dashboard")}</h2><p className="notice error">{translate("Institutional analytics access is limited to authorized leadership roles.")}</p></section>;
  return <section className="session7-page"><div className="case-heading"><div>{onBack && <button className="text-button" onClick={onBack}>{translate("← All systems")}</button>}<p className="eyebrow">{translate("ANALYTICS & TRANSPARENCY · SYSTEM 15")}</p><h2>{translate("Analytics Dashboard")}</h2><p className="muted">{translate("Live aggregates queried from persisted PostgreSQL records · UTC month:") + ' '}{analytics?.currentMonth ?? '—'}</p></div><button className="text-button" disabled={busy} onClick={() => void load()}>{translate(busy ? 'Refreshing…' : 'Refresh metrics')}</button></div>{error && <div className="notice error" role="alert">{translate(error)}</div>}
    {analytics && <><div className="metrics-grid"><article className="metric-card"><span>{translate("Active projects")}</span><strong>{analytics.activeProjects}</strong></article><article className="metric-card"><span>{translate("Pending procurement requests")}</span><strong>{analytics.pendingProcurementRequests}</strong></article><article className="metric-card"><span>{translate("Active startups")}</span><strong>{analytics.activeStartups}</strong></article></div><section className="network-panel"><div className="list-heading"><h3>{translate("Approved budgets this month")}</h3><span>{analytics.currentMonth} {translate("UTC")}</span></div>{analytics.approvedBudgetsThisMonth.length ? analytics.approvedBudgetsThisMonth.map(item => <div className="detail-row" key={item.currency}><span>{item.currency} {translate("·") + ' '}{item.count} {translate("approved")}</span><strong>{item.amount.toLocaleString()}</strong></div>) : <p className="muted">{translate("No approved budget decisions in the current UTC month.")}</p>}</section><div className="confirmation-note"><strong>{translate("[INSTITUTIONAL CONFIRMATION REQUIRED]")}</strong><ul>{analytics.metricNotes.map(note => <li key={note}>{note.replace('[INSTITUTIONAL CONFIRMATION REQUIRED] ', '')}</li>)}</ul></div></>}
    {health && <section className="network-panel"><div className="list-heading"><div><h3>{translate("15-system health")}</h3><span>{translate("Persisted record counts by mapped system")}</span></div></div><div className="system-health-list">{health.systems.map(row => <div className="system-health-row" key={row.systemSlug}><span>{row.systemName}</span><strong>{row.recordCount.toLocaleString()}</strong></div>)}</div><p className="institutional-note">{health.metricNote}</p></section>}
    <small className="muted">{translate("Last generated:") + ' '}{analytics ? new Date(analytics.generatedAt).toLocaleString() : '—'}</small>
  </section>;
}
