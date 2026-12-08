import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Session7Mobile from './Session7Mobile';
import { GovernanceMobile, TechnologyMobile } from './Session8Mobile';
import { BRANDING } from './branding';
import { AttachmentPanel } from './AttachmentPanel';
import MessagingMobile from './MessagingMobile';

type User = { id: string; email: string; name: string; roles: string[]; approvalLevel: number; department?: string };
type DomainField = { key: string; label: string; kind: 'text' | 'textarea' | 'number' | 'date' | 'choice'; required: boolean; options?: string[] };
type System = { id: string; name: string; slug: string; fields: DomainField[]; available: boolean; workflowStatus: string; status: string };
type Case = { id: string; systemSlug: string; caseKey: string; title: string; state: 'draft' | 'submitted'; data: Record<string, unknown>; version: number; ownerId: string; createdAt: string; updatedAt: string };
type Event = { id: string; version: number; eventType: string; actorId: string; fromState?: string; toState?: string; createdAt: string };
type Link = { id: string; targetSystemSlug: string; targetCaseKey: string; targetTitle: string; relationship: string; createdAt: string };
type Notice = { id: string; kind: string; title: string; body: string; entityType?: string; entityId?: string; readAt?: string; createdAt: string };
type ProcurementStage = 'request' | 'specification' | 'budget-check' | 'approval-3' | 'approval-2' | 'approval-1' | 'tender' | 'evaluation' | 'award' | 'purchase-order' | 'receipt' | 'closure';
type ProcurementRecord = { recordKey: string; version: number; title: string; amount: number; currency: string; justification: string; stage: ProcurementStage; progress: { current: ProcurementStage; currentLabel: string; completed: number; total: number; stages: { stage: ProcurementStage; label: string; status: string }[] }; [key: string]: unknown };
type Tab = 'systems' | 'projects' | 'inbox' | 'account' | 'opportunities' | 'announcements' | 'analytics' | 'messaging';

const C = { navy: '#14283F', blue: '#246BFD', teal: '#0C8C86', bg: '#F3F6FA', white: '#FFFFFF', text: '#1F2B3A', muted: '#65758B', border: '#DDE5EF', paleBlue: '#EAF1FF', paleTeal: '#E5F5F2', amber: '#FFF4DB', red: '#B83C44' };
const TOKEN_KEY = 'gw_innovate_access_token';
const API_KEY = 'gw_innovate_api_base_url';
const BUILD_API_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';
const normalizeUrl = (value: string) => value.trim().replace(/\/+$/, '');
const dateLabel = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(); };
const niceRole = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Please try again.';

async function api<T>(base: string, path: string, token?: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${normalizeUrl(base)}${path}`, {
    ...options,
    headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const text = await response.text();
  let data: any = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text || 'Unexpected server response' }; }
  if (!response.ok) throw new Error(data?.error ? String(data.error) : `Request failed (${response.status})`);
  return data as T;
}
function validUrl(value: string) {
  try { const url = new URL(normalizeUrl(value)); return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)); }
  catch { return false; }
}

export default function App() {
  const [base, setBase] = useState(BUILD_API_URL);
  const [baseDraft, setBaseDraft] = useState(BUILD_API_URL);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [registering, setRegistering] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [systems, setSystems] = useState<System[]>([]);
  const [records, setRecords] = useState<Record<string, Case[]>>({});
  const [notices, setNotices] = useState<Notice[]>([]);
  const [tab, setTab] = useState<Tab>('systems');
  const [system, setSystem] = useState<System | null>(null);
  const [item, setItem] = useState<Case | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Case | null>(null);
  const [showIdeaDashboard, setShowIdeaDashboard] = useState(true);
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [linkOpen, setLinkOpen] = useState(false);
  const [targetSystem, setTargetSystem] = useState('');
  const [targetKey, setTargetKey] = useState('');
  const [relationship, setRelationship] = useState('related-to');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const activeCases = useMemo(() => Object.values(records).flat(), [records]);
  const projectCases = records['project-accountability'] ?? [];
  const unread = notices.filter((notice) => !notice.readAt).length;

  const getSystems = useCallback(async (auth: string, url: string) => {
    const result = await api<{ systems: System[] }>(url, '/api/systems', auth);
    setSystems(result.systems);
    return result.systems;
  }, []);
  const getCases = useCallback(async (entry: System, auth: string, url: string) => {
    if (['industry-opportunities', 'communication-reporting', 'analytics-transparency'].includes(entry.slug)) { setRecords((prior) => ({ ...prior, [entry.slug]: [] })); return []; }
    const result = await api<{ cases: Case[] }>(url, `/api/systems/${encodeURIComponent(entry.slug)}/cases`, auth);
    setRecords((prior) => ({ ...prior, [entry.slug]: result.cases }));
    return result.cases;
  }, []);
  const getNotices = useCallback(async (auth: string, url: string) => {
    const result = await api<{ notifications: Notice[] }>(url, '/api/notifications', auth);
    setNotices(result.notifications);
  }, []);
  const reload = useCallback(async (auth = token, url = base) => {
    if (!auth || !url) return;
    setRefreshing(true);
    try {
      const all = await getSystems(auth, url);
      await Promise.all(all.filter((entry) => entry.available).map(async (entry) => {
        try { await getCases(entry, auth, url); } catch { /* Preserve other systems when a single list is unavailable. */ }
      }));
      await getNotices(auth, url);
      setError('');
    } catch (e) {
      setError(messageOf(e));
      if (/token|account inactive/i.test(messageOf(e))) { await SecureStore.deleteItemAsync(TOKEN_KEY); setToken(null); setUser(null); }
    } finally { setRefreshing(false); }
  }, [base, getCases, getNotices, getSystems, token]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [storedUrl, storedToken] = await Promise.all([SecureStore.getItemAsync(API_KEY), SecureStore.getItemAsync(TOKEN_KEY)]);
        const url = storedUrl || BUILD_API_URL;
        if (live && url) { setBase(url); setBaseDraft(url); }
        if (storedToken && url) {
          const result = await api<{ user: User }>(url, '/api/me', storedToken);
          if (!live) return;
          setToken(storedToken); setUser(result.user); await reload(storedToken, url);
        }
      } catch (e) { setError(messageOf(e)); await SecureStore.deleteItemAsync(TOKEN_KEY); }
      finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [reload]);

  useEffect(() => {
    if (!token || !base) return;
    const poll = () => { if (AppState.currentState === 'active') void getNotices(token, base).catch(() => undefined); };
    const timer = setInterval(poll, 60_000);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') poll(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [base, getNotices, token]);

  const signIn = async () => {
    const url = normalizeUrl(baseDraft);
    if (!validUrl(url)) { setError('Enter your institution’s HTTPS API URL. HTTP is permitted only for local development hosts.'); return; }
    setBusy(true); setError('');
    try {
      const result = await api<{ accessToken: string; user: User }>(url, '/auth/login', undefined, { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) });
      await Promise.all([SecureStore.setItemAsync(TOKEN_KEY, result.accessToken), SecureStore.setItemAsync(API_KEY, url)]);
      setBase(url); setBaseDraft(url); setToken(result.accessToken); setUser(result.user); setPassword(''); await reload(result.accessToken, url);
    } catch (e) { setError(messageOf(e)); }
    finally { setBusy(false); }
  };
  const signUp = async () => {
    const url = normalizeUrl(baseDraft);
    if (!validUrl(url)) { setError('Enter your institution’s HTTPS API URL. HTTP is permitted only for local development hosts.'); return; }
    setBusy(true); setError('');
    try {
      const result = await api<{ accessToken: string; user: User }>(url, '/auth/register/student', undefined, { method: 'POST', body: JSON.stringify({ name: fullName.trim(), email: email.trim(), password }) });
      await Promise.all([SecureStore.setItemAsync(TOKEN_KEY, result.accessToken), SecureStore.setItemAsync(API_KEY, url)]);
      setBase(url); setBaseDraft(url); setToken(result.accessToken); setUser(result.user); setPassword(''); setFullName(''); setRegistering(false); await reload(result.accessToken, url);
    } catch (e) { setError(messageOf(e)); }
    finally { setBusy(false); }
  };
  const signOut = async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setToken(null); setUser(null); setSystems([]); setRecords({}); setNotices([]); setItem(null); setSystem(null); setTab('systems');
  };
  const openEditor = (existing?: Case) => {
    if (!system) return;
    setEditing(existing ?? null); setTitle(existing?.title ?? '');
    const next: Record<string, string> = {};
    system.fields.forEach((field) => { next[field.key] = existing?.data[field.key] == null ? '' : String(existing.data[field.key]); });
    setValues(next); setError(''); setFormOpen(true);
  };
  const openCase = async (entry: System, selected: Case) => {
    if (!token) return;
    setSystem(entry); setItem(selected); setEvents([]); setLinks([]); setError('');
    try {
      const [history, details] = await Promise.all([
        api<{ events: Event[] }>(base, `/api/systems/${encodeURIComponent(entry.slug)}/cases/${encodeURIComponent(selected.caseKey)}/events`, token),
        api<{ case: Case; links: Link[] }>(base, `/api/systems/${encodeURIComponent(entry.slug)}/cases/${encodeURIComponent(selected.caseKey)}`, token),
      ]);
      setEvents(history.events); setLinks(details.links ?? []); setItem(details.case);
    } catch (e) { setError(messageOf(e)); }
  };
  const saveDraft = async () => {
    if (!system || !token) return;
    const cleanTitle = title.trim();
    if (cleanTitle.length < 3) { setError('Title must have at least 3 characters.'); return; }
    const data: Record<string, unknown> = {};
    for (const field of system.fields) {
      const raw = (values[field.key] ?? '').trim();
      if (!raw && field.required) { setError(`${field.label} is required.`); return; }
      if (!raw) continue;
      if (field.kind === 'number') {
        const numeric = Number(raw);
        if (!Number.isFinite(numeric) || numeric <= 0) { setError(`${field.label} must be a positive number.`); return; }
        data[field.key] = numeric;
      } else if (field.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) { setError(`${field.label} must use YYYY-MM-DD.`); return; }
      else if (field.kind === 'choice' && !field.options?.includes(raw)) { setError(`Select a valid ${field.label.toLowerCase()}.`); return; }
      else data[field.key] = raw;
    }
    setBusy(true); setError('');
    try {
      const path = `/api/systems/${encodeURIComponent(system.slug)}/cases${editing ? `/${encodeURIComponent(editing.caseKey)}` : ''}`;
      const result = await api<{ case: Case }>(base, path, token, { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(editing ? { title: cleanTitle, data, expectedVersion: editing.version } : { title: cleanTitle, data }) });
      setFormOpen(false); await getCases(system, token, base); await openCase(system, result.case);
    } catch (e) { setError(messageOf(e)); }
    finally { setBusy(false); }
  };
  const submit = () => {
    if (!system || !item || !token) return;
    Alert.alert('Submit this case?', 'Submission is recorded in the append-only history and the draft becomes read-only.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Submit', onPress: () => { void (async () => {
        setBusy(true); setError('');
        try {
          const result = await api<{ case: Case }>(base, `/api/systems/${encodeURIComponent(system.slug)}/cases/${encodeURIComponent(item.caseKey)}/submit`, token, { method: 'POST', body: JSON.stringify({ expectedVersion: item.version }) });
          await getCases(system, token, base); await openCase(system, result.case);
        } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
      })(); } },
    ]);
  };
  const linkCase = async () => {
    if (!system || !item || !token || !targetSystem || !targetKey.trim()) { setError('Choose a target system and enter its case key.'); return; }
    setBusy(true); setError('');
    try {
      await api(base, `/api/systems/${encodeURIComponent(system.slug)}/cases/${encodeURIComponent(item.caseKey)}/links`, token, { method: 'POST', body: JSON.stringify({ targetSystem, targetCaseKey: targetKey.trim(), relationship: relationship.trim() || 'related-to', expectedVersion: item.version }) });
      setLinkOpen(false); setTargetKey(''); await openCase(system, { ...item, version: item.version + 1 });
    } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  };

  if (loading) return <View style={s.center}><StatusBar style="light" /><ActivityIndicator size="large" color={C.blue} /><Text style={s.muted}>Loading GW INNOVATE…</Text></View>;
  if (!token || !user) return <SafeAreaView style={s.login}><StatusBar style="light" /><KeyboardAvoidingView style={s.loginInner} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={s.logo}><Image source={BRANDING.logo} style={s.logoImage} resizeMode="contain" accessibilityLabel={`${BRANDING.institutionName} official logo`} /></View><Text style={s.eyebrow}>INSTITUTIONAL WORKSPACE</Text><Text style={s.loginTitle}>{BRANDING.productName}</Text><Text style={s.loginSub}>Build your future. Build technology. Build Ethiopia.</Text>
    <View style={s.loginCard}><Text style={s.label}>Backend API base URL</Text><TextInput value={baseDraft} onChangeText={setBaseDraft} placeholder="Institution HTTPS API URL" autoCapitalize="none" autoCorrect={false} keyboardType="url" style={s.input} /><Text style={s.help}>Use the endpoint provided by your institution. No production URL is preconfigured.</Text>{registering && <><Text style={s.label}>Full name</Text><TextInput value={fullName} onChangeText={setFullName} placeholder="Your full name" autoComplete="name" style={s.input} /></>}<Text style={s.label}>Email</Text><TextInput value={email} onChangeText={setEmail} placeholder="name@institution.edu" autoCapitalize="none" keyboardType="email-address" style={s.input} /><Text style={s.label}>Password{registering ? ' (12+ characters)' : ''}</Text><TextInput value={password} onChangeText={setPassword} placeholder={registering ? 'Choose a strong password' : 'Account password'} secureTextEntry style={s.input} />{!!error && <Text style={s.error}>{error}</Text>}<Btn label={busy ? (registering ? 'Creating account…' : 'Signing in…') : (registering ? 'Create student account' : 'Sign in securely')} disabled={busy || !baseDraft || !email || !password || (registering && (!fullName.trim() || password.length < 12))} onPress={() => void (registering ? signUp() : signIn())} /><Pressable accessibilityRole="button" onPress={() => { setRegistering(value => !value); setError(''); }}><Text style={s.authLink}>{registering ? 'Already registered? Sign in' : 'Student? Sign up'}</Text></Pressable></View>
    <Text style={s.loginFoot}>Sign-in tokens are stored in device secure storage. Each API operation is authorized server-side.</Text>
  </KeyboardAvoidingView></SafeAreaView>;

  const heading = item?.title ?? system?.name ?? ({ systems: 'Institutional systems', projects: 'Projects & workflows', inbox: 'Notifications', account: 'Account & settings', opportunities: 'Opportunities Board', announcements: 'Announcements', analytics: 'Analytics Dashboard' } as Record<Tab, string>)[tab];
  const visible = systems.filter((entry) => entry.available);
  return <SafeAreaView style={s.root}><StatusBar style="light" />
    <View style={s.header}><View style={s.headerTop}><View style={s.brand}><View style={s.smallLogo}><Image source={BRANDING.logoSmall} style={s.smallLogoImage} resizeMode="contain" accessibilityLabel={`${BRANDING.institutionName} official logo`} /></View><View style={{ flex: 1 }}><Text style={s.brandLabel}>{BRANDING.productName}</Text><Text numberOfLines={1} style={s.headerTitle}>{heading}</Text></View></View><Pressable onPress={() => void reload()} style={s.refresh}><Text style={s.refreshText}>↻</Text></Pressable></View><Text style={s.headerUser}>{user.name} · {user.roles.map(niceRole).join(' / ')}</Text></View>
    {!!error && <Pressable onPress={() => setError('')} style={s.errorBar}><Text style={s.errorBarText}>{error}   ×</Text></Pressable>}
    {item && system ? <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}>
      <Pressable onPress={() => { setItem(null); setError(''); }}><Text style={s.back}>‹  Back to {system.name}</Text></Pressable>
      <View style={s.caseHero}><Pill label={item.state.toUpperCase()} tone={item.state === 'draft' ? 'amber' : 'teal'} /><Text style={s.caseTitle}>{item.title}</Text><Text style={s.mutedLight}>Updated {dateLabel(item.updatedAt)} · Version {item.version}</Text></View>
      <Card title="Intake details">{system.fields.map((field) => <View key={field.key} style={s.dataRow}><Text style={s.dataLabel}>{field.label}</Text><Text style={s.dataValue}>{String(item.data[field.key] ?? '—')}</Text></View>)}</Card>
      {system.slug !== 'innovation-incubation' && <AttachmentPanel base={base} token={token} resourceType="case" resourceKey={item.caseKey} resourceQualifier={system.slug} title="Case files and evidence" />}
      {item.state === 'draft' && <View style={s.row}><Btn compact label="Edit draft" kind="soft" onPress={() => openEditor(item)} /><Btn compact label="Submit" disabled={busy} onPress={submit} /></View>}
      {item.state === 'draft' && <Btn label="Link another case" kind="soft" onPress={() => setLinkOpen(true)} />}
      <Card title="Connected cases">{links.length ? links.map((link) => <View key={link.id} style={s.linkLine}><Text style={s.cardTitle}>{link.targetTitle}</Text><Text style={s.muted}>{link.targetSystemSlug} · {link.relationship}</Text><Text selectable style={s.mono}>{link.targetCaseKey}</Text></View>) : <Text style={s.muted}>No case links yet.</Text>}</Card>
      <Card title="Append-only history">{events.map((event) => <View key={event.id} style={s.eventLine}><View style={s.dot} /><View><Text style={s.eventName}>{event.eventType.replaceAll('-', ' ')}</Text><Text style={s.muted}>Version {event.version} · {dateLabel(event.createdAt)}</Text></View></View>)}</Card><Text selectable style={s.mono}>Case key: {item.caseKey}</Text>
    </ScrollView> : system?.slug === 'industry-opportunities' ? <Session7Mobile section="opportunities" base={base} token={token} user={user} /> : system?.slug === 'communication-reporting' ? <Session7Mobile section="announcements" base={base} token={token} user={user} /> : system?.slug === 'analytics-transparency' ? <Session7Mobile section="analytics" base={base} token={token} user={user} /> : system?.slug === 'leadership-governance' ? <GovernanceMobile base={base} token={token} user={user} onBack={() => setSystem(null)} /> : system?.slug === 'technology-department' ? <TechnologyMobile base={base} token={token} user={user} onBack={() => setSystem(null)} /> : system?.slug === 'procurement-management' ? <><ProcurementView base={base} token={token} user={user} onBack={() => setSystem(null)} /><SupplierMobilePanel base={base} token={token} /></> : system?.slug === 'research-laboratories' ? <LaboratoryView base={base} token={token} onBack={() => setSystem(null)} /> : system?.slug === 'student-teacher-network' ? <MentorshipMobileInbox base={base} token={token} user={user} onBack={() => setSystem(null)} /> : system?.slug === 'contracts-partnerships' ? <ContractsMobile base={base} token={token} onBack={() => setSystem(null)} /> : system?.slug === 'startup-business-hub' ? <StartupsMobile base={base} token={token} user={user} onBack={() => setSystem(null)} /> : system?.slug === 'innovation-incubation' && user.roles.includes('student') && showIdeaDashboard ? <InnovationIdeasDashboard base={base} token={token} onBack={() => setSystem(null)} onCreate={() => setShowIdeaDashboard(false)} /> : system ? <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}>
      <Pressable onPress={() => setSystem(null)}><Text style={s.back}>‹  All systems</Text></Pressable><Card title={system.name}><Text style={s.muted}>{system.available ? 'Server-authorized access' : 'Your role cannot access this system.'}</Text></Card>{(system.slug === 'project-accountability' || system.slug === 'project-resource-management') && <MaterialMobilePanel base={base} token={token} />}
      {system.available && <><View style={s.sectionRow}><View><Text style={s.sectionTitle}>Cases</Text><Text style={s.muted}>{(records[system.slug] ?? []).length} cases visible to your role</Text></View><Btn compact label="＋ New intake" onPress={() => openEditor()} /></View>{(records[system.slug] ?? []).length ? (records[system.slug] ?? []).map((record) => <CaseCard key={record.id} item={record} onPress={() => void openCase(system, record)} />) : <Empty title="No cases yet" body="Create a domain-specific intake. Institutional records are loaded from the backend." />}<View style={s.notice}><Text style={s.noticeTitle}>Workflow configuration</Text><Text style={s.muted}>Draft editing, submission, history and authorized links are enabled. Approval commands wait for institution-approved rules and authorities.</Text><Text style={s.confirmation}>[INSTITUTIONAL CONFIRMATION REQUIRED]</Text></View></>}
    </ScrollView> : tab === 'messaging' ? <MessagingMobile base={base} token={token} userId={user.id} /> : ['opportunities', 'announcements', 'analytics'].includes(tab) ? <Session7Mobile section={tab as 'opportunities' | 'announcements' | 'analytics'} base={base} token={token} user={user} /> : <ScrollView key={tab} contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}>
      {tab === 'systems' && <><View style={s.hero}><Text style={s.eyebrow}>CONNECTED WORKSPACE</Text><Text style={s.heroTitle}>15 institutional systems.</Text><Text style={s.mutedLight}>Role access is enforced by the backend.</Text></View><View style={s.stats}><Stat label="CASES" value={activeCases.length} /><Stat label="DRAFTS" value={activeCases.filter((row) => row.state === 'draft').length} /><Stat label="SUBMITTED" value={activeCases.filter((row) => row.state === 'submitted').length} /></View><Text style={s.sectionTitle}>All systems</Text>{systems.map((entry, i) => <Pressable key={entry.slug} onPress={() => { setSystem(entry); setItem(null); setShowIdeaDashboard(true); if (entry.available && !records[entry.slug]) void getCases(entry, token, base); }} style={s.systemRow}><View style={[s.numberBox, !entry.available && s.numberMuted]}><Text style={s.numberText}>{String(i + 1).padStart(2, '0')}</Text></View><View style={{ flex: 1 }}><Text style={s.systemName}>{entry.name}</Text><Text style={s.muted}>{entry.available ? `${(records[entry.slug] ?? []).length} cases` : 'Role access required'}</Text></View><Text style={s.chevron}>›</Text></Pressable>)}</>}
      {tab === 'projects' && <><View style={[s.hero, { backgroundColor: C.teal }]}><Text style={s.eyebrow}>PROJECT ACCOUNTABILITY</Text><Text style={s.heroTitle}>Projects & workflows</Text><Text style={s.mutedLight}>Project cases from the shared backend record model.</Text><Text style={s.projectCount}>{projectCases.length} project records</Text><Btn compact label="Open Project Accountability" kind="soft" onPress={() => { const entry = systems.find((candidate) => candidate.slug === 'project-accountability'); if (!entry?.available) { setError('Project Accountability is not available for your account role.'); return; } setSystem(entry); setItem(null); if (!records[entry.slug]) void getCases(entry, token, base).catch((e) => setError(messageOf(e))); }} /></View>{projectCases.length ? projectCases.map((record) => <CaseCard key={record.id} item={record} onPress={() => { const entry = systems.find((candidate) => candidate.slug === record.systemSlug); if (entry) void openCase(entry, record); }} />) : <Empty title="No project records" body="Create a project intake using the button above." />}<View style={s.notice}><Text style={s.noticeTitle}>Workflow status</Text><Text style={s.muted}>Draft and submission transitions are active. Approval, assignment and escalation require institutional policy configuration.</Text><Text style={s.confirmation}>[INSTITUTIONAL CONFIRMATION REQUIRED]</Text></View></>}
      {tab === 'inbox' && <><View style={s.hero}><Text style={s.eyebrow}>YOUR UPDATES</Text><Text style={s.heroTitle}>Notifications</Text><Btn compact label="Refresh inbox" kind="soft" onPress={() => token && void getNotices(token, base)} /></View>{notices.length ? notices.map((notice) => <Card key={notice.id} title={notice.title}><Text style={s.muted}>{notice.kind.replaceAll('-', ' ').toUpperCase()} · {dateLabel(notice.createdAt)}</Text><Text style={s.body}>{notice.body}</Text>{notice.entityId && <Text style={s.mono}>Related record: {notice.entityId}</Text>}</Card>) : <Empty title="You’re all caught up" body="Backend notifications sent to your account appear here." />}</>}
      {tab === 'account' && <><Card title={user.name}><Text style={s.muted}>{user.email}</Text><View style={s.pills}>{user.roles.map((role) => <Pill key={role} label={niceRole(role)} tone="blue" />)}</View></Card><Card title="Connected service"><Text style={s.dataLabel}>API base URL</Text><Text selectable style={s.mono}>{base}</Text><Text style={s.body}>The access token is kept in SecureStore. Server permissions are checked for each operation.</Text></Card><Btn label="Sign out" kind="danger" onPress={() => void signOut()} /></>}
    </ScrollView>}
    {!item && !system && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.nav}>{(['systems', 'projects', 'inbox', 'messaging', 'opportunities', 'announcements', 'analytics', 'account'] as Tab[]).filter((key) => key !== 'analytics' || user.roles.some((role) => ['admin', 'first_dean', 'second_leader', 'third_dean'].includes(role))).map((key) => <Pressable key={key} onPress={() => setTab(key)} style={s.navItem}><Text style={[s.navIcon, tab === key && s.navActive]}>{({ systems: '◈', projects: '▣', inbox: '◉', messaging: '✉', account: '○', opportunities: '✦', announcements: '▤', analytics: '▥' } as Record<Tab, string>)[key]}</Text><Text style={[s.navLabel, tab === key && s.navActive]}>{key === 'inbox' && unread ? `INBOX ${unread}` : key.toUpperCase()}</Text></Pressable>)}</ScrollView>}

    <Modal visible={formOpen} animationType="slide" onRequestClose={() => setFormOpen(false)}><SafeAreaView style={s.modal}><View style={s.modalHead}><Pressable onPress={() => setFormOpen(false)}><Text style={s.back}>Cancel</Text></Pressable><Text style={s.cardTitle}>{editing ? 'Edit draft' : 'New intake'}</Text><View style={{ width: 44 }} /></View><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={s.form} keyboardShouldPersistTaps="handled"><Text style={s.eyebrow}>{system?.name.toUpperCase()}</Text><Text style={s.heroTitle}>{editing ? 'Update your draft' : 'Create a case draft'}</Text><Text style={s.body}>Required fields are validated before saving. Save draft does not submit for institutional review.</Text><Text style={s.label}>Case title *</Text><TextInput value={title} onChangeText={setTitle} placeholder="A concise case title" style={s.input} />{system?.fields.map((field) => { const required = field.required || system.slug === 'innovation-incubation' && ['teamMembers', 'departments'].includes(field.key); return <View key={field.key} style={s.formField}><Text style={s.label}>{field.label}{required ? ' *' : ''}</Text><FieldInput field={field} value={values[field.key] ?? ''} onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))} /></View>; })}{!!error && <Text style={s.error}>{error}</Text>}<Btn label={busy ? 'Saving…' : 'Save draft'} disabled={busy} onPress={() => void saveDraft()} /></ScrollView></KeyboardAvoidingView></SafeAreaView></Modal>
    <Modal visible={linkOpen} animationType="fade" transparent onRequestClose={() => setLinkOpen(false)}><View style={s.scrim}><View style={s.linkModal}><Text style={s.cardTitle}>Link a related case</Text><Text style={s.body}>The server verifies that you can access the target case.</Text><Text style={s.label}>Target system</Text><ScrollView horizontal showsHorizontalScrollIndicator={false}>{visible.filter((entry) => entry.slug !== system?.slug).map((entry) => <Pressable key={entry.slug} onPress={() => setTargetSystem(entry.slug)} style={[s.choice, targetSystem === entry.slug && s.choiceSelected]}><Text style={s.choiceText}>{entry.name}</Text></Pressable>)}</ScrollView><Text style={s.label}>Target case key</Text><TextInput value={targetKey} onChangeText={setTargetKey} autoCapitalize="none" style={s.input} placeholder="Paste case key" /><Text style={s.label}>Relationship</Text><TextInput value={relationship} onChangeText={setRelationship} style={s.input} /><View style={s.row}><Btn compact kind="soft" label="Cancel" onPress={() => setLinkOpen(false)} /><Btn compact label={busy ? 'Linking…' : 'Create link'} disabled={busy} onPress={() => void linkCase()} /></View></View></View></Modal>
  </SafeAreaView>;
}


type StudentIdea = Case & { studentStatus: string; nextStep?: string };

function InnovationIdeasDashboard({ base, token, onBack, onCreate }: { base: string; token: string; onBack: () => void; onCreate: () => void }) {
  const [ideas, setIdeas] = useState<StudentIdea[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try { setIdeas((await api<{ ideas: StudentIdea[] }>(base, '/api/innovation/ideas/dashboard', token)).ideas); }
    catch (reason) { setError(messageOf(reason)); }
    finally { setLoading(false); }
  }, [base, token]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  return <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
    <Pressable accessibilityRole="button" onPress={onBack}><Text style={s.back}>‹  All systems</Text></Pressable>
    <View style={[s.hero, { backgroundColor: C.teal }]}><Text style={s.eyebrow}>INNOVATION & INCUBATION · STUDENT VIEW</Text><Text style={s.heroTitle}>My ideas</Text><Text style={s.mutedLight}>Statuses are returned by the authenticated backend for ideas owned by your account.</Text></View>
    <Btn label="＋ Register an idea" onPress={onCreate} />
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {!loading && !error && !ideas.length && <Empty title="No ideas yet" body="Register an idea draft to begin tracking your submission." />}
    {ideas.map((idea) => <Card key={idea.id} title={idea.title}><View style={s.sectionRow}><Text style={s.dataLabel}>Tracking status</Text><Pill label={idea.studentStatus} tone={idea.studentStatus === 'Draft' ? 'amber' : 'teal'} /></View><Text style={s.muted}>Updated {dateLabel(idea.updatedAt)}</Text>{idea.nextStep && <View style={s.notice}><Text style={s.noticeTitle}>Next step</Text><Text style={s.muted}>{idea.nextStep}</Text></View>}<Text selectable style={s.mono}>Idea key: {idea.caseKey}</Text></Card>)}
    <Text style={s.muted}>Incubation decisions and idea attachments are not available in this view.</Text>
  </ScrollView>;
}

function SupplierMobilePanel({ base, token }: { base: string; token: string }) {
  const [suppliers, setSuppliers] = useState<any[]>([]); const [prices, setPrices] = useState<any[]>([]); const [error, setError] = useState('');
  const load = useCallback(async () => { try { const [s, p] = await Promise.all([api<{ suppliers: any[] }>(base, '/api/suppliers', token), api<{ prices: any[] }>(base, '/api/market-prices', token)]); setSuppliers(s.suppliers); setPrices(p.prices); } catch (e) { setError(messageOf(e)); } }, [base, token]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  return <Card title="Supplier Directory & Market Prices"><Btn compact label="Refresh intelligence" kind="soft" onPress={() => void load()} />{!!error && <Text style={s.error}>{error}</Text>}{suppliers.length ? suppliers.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.name)}</Text><Text style={s.muted}>{String(row.payload.verificationStatus)} · {String(row.payload.deliveryCapacity)}</Text></View>) : <Text style={s.muted}>No supplier records are available.</Text>}{prices.length ? prices.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.productName)} · {String(row.payload.price)} / {String(row.payload.unit)}</Text><Text style={s.muted}>{String(row.payload.priceDate)} · supplier {String(row.payload.supplierId)}</Text></View>) : <Text style={s.muted}>No market prices are available.</Text>}</Card>;
}

function LaboratoryView({ base, token, onBack }: { base: string; token: string; onBack: () => void }) {
  const [equipment, setEquipment] = useState<any[]>([]); const [bookings, setBookings] = useState<any[]>([]); const [error, setError] = useState('');
  const load = useCallback(async () => { try { const [e, b] = await Promise.all([api<{ equipment: any[] }>(base, '/api/laboratory/equipment', token), api<{ bookings: any[] }>(base, '/api/laboratory/bookings', token)]); setEquipment(e.equipment); setBookings(b.bookings); } catch (reason) { setError(messageOf(reason)); } }, [base, token]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  return <ScrollView contentContainerStyle={s.content}><Pressable onPress={onBack}><Text style={s.back}>‹  All systems</Text></Pressable><View style={[s.hero, { backgroundColor: C.teal }]}><Text style={s.eyebrow}>RESEARCH & LABORATORIES · SYSTEM 9</Text><Text style={s.heroTitle}>Equipment booking calendar</Text><Text style={s.mutedLight}>Double-booking and testing-record rules are enforced by the server.</Text></View>{!!error && <Text style={s.error}>{error}</Text>}<Card title="Equipment inventory">{equipment.length ? equipment.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.equipmentName)}</Text><Text style={s.muted}>{String(row.payload.status)} · {String(row.payload.location)}</Text><AttachmentPanel base={base} token={token} resourceType="record" resourceKey={row.recordKey} resourceQualifier="laboratory-equipment" title="Equipment records and evidence" /></View>) : <Text style={s.muted}>No equipment is available.</Text>}</Card><Card title="Booking calendar"><Btn compact label="Refresh calendar" kind="soft" onPress={() => void load()} />{bookings.length ? bookings.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.equipmentId)} · {String(row.payload.status)}</Text><Text style={s.muted}>{dateLabel(String(row.payload.startsAt))} → {dateLabel(String(row.payload.endsAt))}</Text><Text style={s.muted}>{String(row.payload.purpose)}</Text><AttachmentPanel base={base} token={token} resourceType="record" resourceKey={row.recordKey} resourceQualifier="laboratory-booking" title="Booking research files" /></View>) : <Text style={s.muted}>No bookings yet.</Text>}</Card></ScrollView>;
}



function ContractsMobile({ base, token, onBack }: { base: string; token: string; onBack: () => void }) {
  const [contracts, setContracts] = useState<any[]>([]); const [error, setError] = useState('');
  const load = useCallback(async () => { try { setContracts((await api<{ contracts: any[] }>(base, '/api/contracts', token)).contracts); } catch (e) { setError(messageOf(e)); } }, [base, token]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  const update = async (key: string, body: Record<string, unknown>) => { try { await api(base, `/api/contracts/${encodeURIComponent(key)}/status`, token, { method: 'PATCH', body: JSON.stringify(body) }); await load(); } catch (e) { setError(messageOf(e)); } };
  return <ScrollView contentContainerStyle={s.content}><Pressable onPress={onBack}><Text style={s.back}>‹  All systems</Text></Pressable><View style={s.hero}><Text style={s.eyebrow}>CONTRACTS & PARTNERSHIPS · SYSTEM 11</Text><Text style={s.heroTitle}>Contracts</Text><Text style={s.mutedLight}>Milestones must be verified before completion.</Text></View>{!!error && <Text style={s.error}>{error}</Text>}<Card title="Contract register">{contracts.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.title)}</Text><Text style={s.muted}>{String(row.payload.partnerName)} · {String(row.payload.status)}</Text>{row.payload.status === 'draft' && <Btn label="Activate" onPress={() => void update(row.recordKey, { status: 'active' })} />}{row.payload.status === 'active' && <Text style={s.muted}>Verify milestones in the web dashboard before completion.</Text>}<AttachmentPanel base={base} token={token} resourceType="record" resourceKey={row.recordKey} resourceQualifier="contract-partnership" title="Contract files" /></View>)}{!contracts.length && <Text style={s.muted}>No contracts are available.</Text>}</Card></ScrollView>;
}

function StartupsMobile({ base, token, user, onBack }: { base: string; token: string; user: User; onBack: () => void }) {
  const [startups, setStartups] = useState<any[]>([]); const [businessName, setBusinessName] = useState(''); const [ideaKey, setIdeaKey] = useState(''); const [error, setError] = useState(''); const [inbox, setInbox] = useState<any[]>([]); const [selected, setSelected] = useState<any | null>(null); const [requests, setRequests] = useState<any[]>([]); const [description, setDescription] = useState('');
  const isHubAdmin = user.roles.some((role) => ['admin', 'first_dean', 'second_leader'].includes(role));
  const load = useCallback(async () => { try { setStartups((await api<{ startups: any[] }>(base, '/api/startups', token)).startups); if (isHubAdmin) setInbox((await api<{ requests: any[] }>(base, '/api/startup-support-requests', token)).requests); } catch (e) { setError(messageOf(e)); } }, [base, token, isHubAdmin]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  const create = async () => { if (!businessName || !ideaKey) { setError('Enter a business name and eligible Innovation Idea key.'); return; } try { await api(base, '/api/startups', token, { method: 'POST', body: JSON.stringify({ key: `startup-${Date.now()}`, businessName, innovationIdeaKey: ideaKey }) }); setBusinessName(''); setIdeaKey(''); setError(''); await load(); } catch (e) { setError(messageOf(e)); } };
  const openStartup = async (row: any) => { setSelected(row); try { setRequests((await api<{ requests: any[] }>(base, `/api/startups/${encodeURIComponent(row.recordKey)}/support-requests`, token)).requests); } catch (e) { setError(messageOf(e)); } };
  const submitSupport = async () => { if (!selected || !description.trim()) { setError('Enter a support-request description.'); return; } try { await api(base, `/api/startups/${encodeURIComponent(selected.recordKey)}/support-requests`, token, { method: 'POST', body: JSON.stringify({ key: `support-${Date.now()}`, supportType: 'mentorship', description }) }); setDescription(''); await openStartup(selected); await load(); } catch (e) { setError(messageOf(e)); } };
  const decide = async (key: string, decision: 'approved' | 'declined', version: number) => { try { await api(base, `/api/startup-support-requests/${encodeURIComponent(key)}/decision`, token, { method: 'PATCH', body: JSON.stringify({ decision, expectedVersion: version, reason: `Hub admin ${decision} decision` }) }); await load(); if (selected) await openStartup(selected); } catch (e) { setError(messageOf(e)); } };
  const advance = async (row: any) => { const status = String(row.payload.status); const next: Record<string, string> = { idea: 'validating', validating: 'prototype', prototype: 'launched' }; if (!next[status]) return; try { const result = await api<{ startup: any }>(base, `/api/startups/${encodeURIComponent(row.recordKey)}/status`, token, { method: 'PATCH', body: JSON.stringify({ status: next[status], expectedVersion: row.version }) }); setSelected(result.startup); await load(); } catch (e) { setError(messageOf(e)); } };
  return <ScrollView contentContainerStyle={s.content}><Pressable onPress={onBack}><Text style={s.back}>‹  All systems</Text></Pressable><View style={s.hero}><Text style={s.eyebrow}>STARTUP & BUSINESS HUB · SYSTEM 12</Text><Text style={s.heroTitle}>Startups</Text><Text style={s.mutedLight}>Sequential lifecycle and founder support. Business policy requires institutional confirmation.</Text></View>{!!error && <Text style={s.error}>{error}</Text>}{isHubAdmin && <Card title={`Hub decision inbox · ${inbox.length} pending`}><Btn compact kind="soft" label="Refresh inbox" onPress={() => void load()} />{inbox.length ? inbox.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.startupBusinessName)} · {String(row.payload.supportType)}</Text><Text style={s.muted}>Founder {String(row.payload.requesterId)} · {String(row.payload.description)}</Text><View style={s.row}><Btn compact label="Approve" onPress={() => void decide(row.recordKey, 'approved', row.version)} /><Btn compact kind="soft" label="Decline" onPress={() => void decide(row.recordKey, 'declined', row.version)} /></View></View>) : <Text style={s.muted}>No pending Startup Support Requests.</Text>}</Card>}<Card title="Create startup"><TextInput value={businessName} onChangeText={setBusinessName} placeholder="Business name" style={s.input} /><TextInput value={ideaKey} onChangeText={setIdeaKey} placeholder="Innovation Idea key" style={s.input} /><Btn label="Create startup" onPress={() => void create()} /></Card><Card title="Startup register">{startups.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.businessName)}</Text><Text style={s.muted}>{String(row.payload.status)} · founder {String(row.payload.founderId)}</Text><View style={s.row}><Btn compact kind="soft" label="View support" onPress={() => void openStartup(row)} />{row.payload.status !== 'launched' && <Btn compact label={`Advance to ${{ idea: 'validating', validating: 'prototype', prototype: 'launched' }[String(row.payload.status)] ?? 'next'}`} onPress={() => void advance(row)} />}</View></View>)}{!startups.length && <Text style={s.muted}>No startup profiles are available.</Text>}</Card>{selected && <Card title={`${String(selected.payload.businessName)} · support`}><Text style={s.muted}>Lifecycle: {String(selected.payload.status)} · Idea {String(selected.payload.innovationIdeaKey)}</Text>{selected.payload.founderId === user.id && <><TextInput value={description} onChangeText={setDescription} placeholder="Describe requested mentorship/support" multiline style={s.input} /><Btn label="Request Hub support" onPress={() => void submitSupport()} /></>}{requests.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.supportType)} · {String(row.payload.status)}</Text><Text style={s.muted}>{String(row.payload.description)}</Text></View>)}</Card>} {selected && <AttachmentPanel base={base} token={token} resourceType="startup" resourceKey={selected.recordKey} title="Business plan and startup files" />}</ScrollView>;
}

function MentorshipMobileInbox({ base, token, user, onBack }: { base: string; token: string; user: User; onBack: () => void }) {
  const [requests, setRequests] = useState<any[]>([]); const [teachers, setTeachers] = useState<any[]>([]); const [assignments, setAssignments] = useState<any[]>([]); const [department, setDepartment] = useState(''); const [teacherId, setTeacherId] = useState(''); const [ideaKey, setIdeaKey] = useState(''); const [message, setMessage] = useState(''); const [error, setError] = useState('');
  const load = useCallback(async () => { try { const [r, a] = await Promise.all([api<{ requests: any[] }>(base, '/api/mentorship/requests', token), api<{ assignments: any[] }>(base, '/api/mentorship/assignments', token)]); setRequests(r.requests); setAssignments(a.assignments); if (user.roles.includes('student')) setTeachers((await api<{ teachers: any[] }>(base, `/api/mentorship/teachers${department ? `?department=${encodeURIComponent(department)}` : ''}`, token)).teachers); } catch (e) { setError(messageOf(e)); } }, [base, token, department, user.roles]);
  const decide = async (key: string, decision: 'accepted' | 'declined') => { try { await api(base, `/api/mentorship/requests/${encodeURIComponent(key)}/decision`, token, { method: 'PATCH', body: JSON.stringify({ decision }) }); await load(); } catch (e) { setError(messageOf(e)); } };
  const submit = async () => { try { await api(base, '/api/mentorship/requests', token, { method: 'POST', body: JSON.stringify({ key: `mentor-${Date.now()}`, teacherId, innovationIdeaKey: ideaKey, message }) }); setIdeaKey(''); setMessage(''); await load(); } catch (e) { setError(messageOf(e)); } };
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  return <ScrollView contentContainerStyle={s.content}><Pressable onPress={onBack}><Text style={s.back}>‹  All systems</Text></Pressable><View style={s.hero}><Text style={s.eyebrow}>STUDENT & TEACHER NETWORK · SYSTEM 8</Text><Text style={s.heroTitle}>Mentorship</Text><Text style={s.mutedLight}>Discovery, teacher decisions, and active assignment progress.</Text></View>{!!error && <Text style={s.error}>{error}</Text>}{user.roles.includes('student') && <Card title="Available teachers"><TextInput value={department} onChangeText={setDepartment} placeholder="Department filter" style={s.input} />{teachers.map((row) => <Pressable key={row.recordKey} onPress={() => setTeacherId(String(row.teacherId))} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.expertise)}</Text><Text style={s.muted}>{String(row.payload.department)} · {String(row.teacherId)}{teacherId === String(row.teacherId) ? ' · selected' : ''}</Text></Pressable>)}<TextInput value={ideaKey} onChangeText={setIdeaKey} placeholder="Innovation idea or project key" style={s.input} /><TextInput value={message} onChangeText={setMessage} placeholder="Why do you need mentorship?" multiline style={s.input} /><Btn label="Send mentorship request" onPress={() => void submit()} /><Text style={s.muted}>[INSTITUTIONAL CONFIRMATION REQUIRED] Confirm visibility, department, and request SLA.</Text></Card>}{!user.roles.includes('student') && <Card title="Teacher Mentorship Inbox">{requests.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.message)}</Text><Text style={s.muted}>Student {String(row.payload.studentId)} · {String(row.payload.innovationIdeaKey ?? row.payload.projectKey)} · {String(row.payload.status)}</Text>{row.payload.status === 'pending' && <View style={s.row}><Btn compact label="Accept" onPress={() => void decide(row.recordKey, 'accepted')} /><Btn compact kind="soft" label="Decline" onPress={() => void decide(row.recordKey, 'declined')} /></View>}</View>)}</Card>}<Card title="Active assignments">{assignments.length ? assignments.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.innovationIdeaKey ?? row.payload.projectKey)}</Text><Text style={s.muted}>Progress {String(row.payload.progressPercent ?? 0)}% · {String(row.payload.progressSummary ?? '')}</Text></View>) : <Text style={s.muted}>No active mentorship assignments.</Text>}</Card></ScrollView>;
}

function MaterialMobilePanel({ base, token }: { base: string; token: string }) {
  const [requests, setRequests] = useState<any[]>([]); const [projectKey, setProjectKey] = useState(''); const [name, setName] = useState(''); const [quantity, setQuantity] = useState(''); const [unit, setUnit] = useState(''); const [justification, setJustification] = useState(''); const [error, setError] = useState('');
  const load = useCallback(async () => { try { setRequests((await api<{ requests: any[] }>(base, '/api/material-requests', token)).requests); } catch (e) { setError(messageOf(e)); } }, [base, token]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  const submit = async () => { if (!projectKey || !name || !quantity || !unit || !justification) { setError('Complete every material request field.'); return; } try { await api(base, '/api/material-requests', token, { method: 'POST', body: JSON.stringify({ key: `materials-${Date.now()}`, projectKey, materials: [{ name, quantity: Number(quantity), unit }], justification }) }); setProjectKey(''); setName(''); setQuantity(''); setUnit(''); setJustification(''); setError(''); await load(); } catch (e) { setError(messageOf(e)); } };
  return <Card title="Material Request"><Text style={s.body}>Request project materials for supervisor approval. Approved requests generate a procurement requisition.</Text><TextInput value={projectKey} onChangeText={setProjectKey} placeholder="Project key" style={s.input} /><TextInput value={name} onChangeText={setName} placeholder="Material name" style={s.input} /><TextInput value={quantity} onChangeText={setQuantity} placeholder="Quantity" keyboardType="decimal-pad" style={s.input} /><TextInput value={unit} onChangeText={setUnit} placeholder="Unit" style={s.input} /><TextInput value={justification} onChangeText={setJustification} placeholder="Justification" multiline style={s.input} />{!!error && <Text style={s.error}>{error}</Text>}<Btn label="Submit material request" onPress={() => void submit()} />{requests.map((row) => <View key={row.recordKey} style={s.dataRow}><Text style={s.cardTitle}>{String(row.payload.projectKey)} · {String(row.payload.status)}</Text><Text style={s.muted}>{String(row.payload.materials?.[0]?.name ?? 'Materials')}</Text><AttachmentPanel base={base} token={token} resourceType="record" resourceKey={row.recordKey} resourceQualifier="material-request" title="Material request files" /></View>)}</Card>;
}

function ProcurementView({ base, token, user, onBack }: { base: string; token: string; user: User; onBack: () => void }) {
  const [records, setRecords] = useState<ProcurementRecord[]>([]);
  const [selected, setSelected] = useState<ProcurementRecord | null>(null);
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fields: Partial<Record<ProcurementStage, { key: string; label: string }>> = { specification: { key: 'specification', label: 'Specification' }, 'budget-check': { key: 'budgetReference', label: 'Budget reference' }, tender: { key: 'tenderReference', label: 'Tender reference' }, evaluation: { key: 'evaluationSummary', label: 'Evaluation summary' }, award: { key: 'awardReference', label: 'Award reference' }, 'purchase-order': { key: 'purchaseOrderReference', label: 'Purchase order reference' }, receipt: { key: 'receiptReference', label: 'Receipt reference' } };
  const load = useCallback(async () => { try { const result = await api<{ records: ProcurementRecord[] }>(base, '/api/procurement/requisitions', token); setRecords(result.records); setSelected((current) => current ? result.records.find((row) => row.recordKey === current.recordKey) ?? null : result.records[0] ?? null); } catch (e) { setError(messageOf(e)); } }, [base, token]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  const next = selected?.progress.stages.find((stage) => stage.status === 'upcoming');
  const field = next ? fields[next.stage] : undefined;
  const advance = async () => { if (!selected || !next) return; if (field && !evidence.trim()) { setError(`${field.label} is required before advancing.`); return; } setBusy(true); setError(''); try { const body: Record<string, unknown> = { stage: next.stage, expectedVersion: selected.version }; if (field) body[field.key] = evidence.trim(); await api(base, `/api/procurement/requisitions/${encodeURIComponent(selected.recordKey)}/stage`, token, { method: 'PATCH', body: JSON.stringify(body) }); setEvidence(''); await load(); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } };
  return <ScrollView contentContainerStyle={s.content}><Pressable onPress={onBack}><Text style={s.back}>‹  All systems</Text></Pressable><View style={s.hero}><Text style={s.eyebrow}>PROCUREMENT MANAGEMENT · SYSTEM 4</Text><Text style={s.heroTitle}>12-stage lifecycle</Text><Text style={s.mutedLight}>Sequential progress and role authorization are enforced by the server.</Text></View>{!!error && <Text style={s.error}>{error}</Text>}<Text style={s.sectionTitle}>Procurement requests</Text>{records.map((record) => <Pressable key={record.recordKey} onPress={() => setSelected(record)} style={[s.caseCard, selected?.recordKey === record.recordKey && s.procurementSelected]}><Text style={s.caseTitleDark}>{record.title}</Text><Text style={s.muted}>{record.progress.currentLabel} · {record.amount} {record.currency}</Text><Text style={s.mono}>{record.recordKey}</Text></Pressable>)}{selected ? <><Card title={selected.title}><Text style={s.muted}>{selected.justification}</Text><View style={s.mobileStages}>{selected.progress.stages.map((stage, index) => <View key={stage.stage} style={s.mobileStage}><View style={[s.stageCircle, stage.status === 'completed' && s.stageComplete, stage.status === 'current' && s.stageCurrent]}><Text style={s.stageNumber}>{index + 1}</Text></View><Text style={s.stageLabel}>{stage.label}</Text></View>)}</View><Text style={s.dataLabel}>Current stage</Text><Text style={s.dataValue}>{selected.progress.currentLabel} · {selected.progress.completed}/{selected.progress.total} complete</Text>{next && <><Text style={s.dataLabel}>Next stage: {next.label}</Text>{field && <><Text style={s.label}>{field.label}</Text><TextInput value={evidence} onChangeText={setEvidence} placeholder={field.label} style={s.input} /> </>}<Btn label={busy ? 'Advancing…' : `Advance to ${next.label}`} disabled={busy || !user.roles.length} onPress={() => void advance()} /></>}{!next && <Text style={s.confirmation}>All 12 stages are complete.</Text>}</Card><AttachmentPanel base={base} token={token} resourceType="record" resourceKey={selected.recordKey} resourceQualifier="procurement-management" title="Requisition files and specifications" />{selected.stage === 'budget-check' || selected.stage === 'approval-3' || selected.stage === 'approval-2' || selected.stage === 'approval-1' || selected.stage === 'tender' || selected.stage === 'evaluation' || selected.stage === 'award' || selected.stage === 'purchase-order' || selected.stage === 'receipt' || selected.stage === 'closure' ? <AttachmentPanel base={base} token={token} resourceType="record" resourceKey={`procurement-${selected.recordKey}`} resourceQualifier="finance-budget-request" title="Finance budget documents" /> : null}</> : <Empty title="No procurement requests" body="Requests visible to your role will appear here." />}</ScrollView>;
}

function Btn({ label, onPress, disabled = false, compact = false, kind = 'primary' }: { label: string; onPress: () => void; disabled?: boolean; compact?: boolean; kind?: 'primary' | 'soft' | 'danger' }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [s.btn, compact && s.btnCompact, kind === 'soft' && s.btnSoft, kind === 'danger' && s.btnDanger, disabled && { opacity: 0.5 }, pressed && !disabled && { opacity: 0.8 }]}><Text style={[s.btnText, kind === 'soft' && { color: C.text }]}>{label}</Text></Pressable>;
}
function Pill({ label, tone }: { label: string; tone: 'blue' | 'amber' | 'teal' }) { return <View style={[s.pill, tone === 'amber' ? s.pillAmber : tone === 'teal' ? s.pillTeal : s.pillBlue]}><Text style={[s.pillText, { color: tone === 'amber' ? '#8B650E' : tone === 'teal' ? C.teal : C.blue }]}>{label}</Text></View>; }
function Card({ title, children }: { title: string; children: React.ReactNode }) { return <View style={s.card}><Text style={s.cardTitle}>{title}</Text>{children}</View>; }
function CaseCard({ item, onPress }: { item: Case; onPress: () => void }) { return <Pressable accessibilityRole="button" onPress={onPress} style={s.caseCard}><View style={s.sectionRow}><Pill label={item.state.toUpperCase()} tone={item.state === 'draft' ? 'amber' : 'teal'} /><Text style={s.muted}>{dateLabel(item.updatedAt)}</Text></View><Text style={s.caseTitleDark}>{item.title}</Text><Text numberOfLines={1} style={s.mono}>{item.caseKey}</Text></Pressable>; }
function Empty({ title, body }: { title: string; body: string }) { return <View style={s.empty}><Text style={s.cardTitle}>{title}</Text><Text style={s.muted}>{body}</Text></View>; }
function Stat({ label, value }: { label: string; value: number }) { return <View style={s.stat}><Text style={s.statValue}>{value}</Text><Text style={s.statLabel}>{label}</Text></View>; }
function FieldInput({ field, value, onChange }: { field: DomainField; value: string; onChange: (value: string) => void }) {
  if (field.kind === 'choice') return <View style={s.choices}>{(field.options ?? []).map((option) => <Pressable key={option} onPress={() => onChange(option)} style={[s.choice, value === option && s.choiceSelected]}><Text style={[s.choiceText, value === option && { color: C.blue, fontWeight: '800' }]}>{option}</Text></Pressable>)}</View>;
  return <TextInput value={value} onChangeText={onChange} keyboardType={field.kind === 'number' ? 'decimal-pad' : 'default'} multiline={field.kind === 'textarea'} textAlignVertical={field.kind === 'textarea' ? 'top' : 'center'} placeholder={field.kind === 'date' ? 'YYYY-MM-DD' : field.kind === 'number' ? 'Positive number' : field.label} style={[s.input, field.kind === 'textarea' && s.textarea]} />;
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, gap: 14 }, muted: { color: C.muted, fontSize: 11, lineHeight: 17 }, mutedLight: { color: '#CAD5E1', fontSize: 11, marginTop: 5 }, body: { color: C.muted, fontSize: 12, lineHeight: 18 },
  login: { flex: 1, backgroundColor: C.navy, paddingTop: Platform.OS === 'android' ? 10 : 0 }, loginInner: { flex: 1, justifyContent: 'center', padding: 23 }, logo: { width: 88, height: 88, borderRadius: 18, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', marginBottom: 22, overflow: 'hidden' }, logoImage: { width: 82, height: 82 }, eyebrow: { color: '#8DB2FF', fontSize: 9, fontWeight: '900', letterSpacing: 1.6 }, loginTitle: { color: C.white, fontSize: 34, fontWeight: '900', marginTop: 5 }, loginSub: { color: '#C6D3E2', fontSize: 13, marginTop: 6, marginBottom: 23 }, loginCard: { backgroundColor: C.white, padding: 18, borderRadius: 20, gap: 8 }, authLink: { color: C.blue, fontWeight: '800', fontSize: 13, textAlign: 'center', paddingTop: 8 }, loginFoot: { color: '#AAB9C9', fontSize: 10, lineHeight: 16, textAlign: 'center', marginTop: 17 },
  root: { flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === 'android' ? 0 : 0 }, header: { backgroundColor: C.navy, padding: 16, paddingTop: Platform.OS === 'android' ? 15 : 10 }, headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, brand: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }, smallLogo: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, smallLogoImage: { width: 36, height: 36 }, brandLabel: { color: '#AFBECD', fontSize: 8, fontWeight: '900', letterSpacing: 1.7 }, headerTitle: { color: C.white, fontSize: 16, fontWeight: '800', marginTop: 2 }, headerUser: { color: '#B9C7D5', fontSize: 9, marginLeft: 48, marginTop: 9 }, refresh: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#263B54', alignItems: 'center', justifyContent: 'center' }, refreshText: { color: C.white, fontSize: 23 },
  content: { padding: 16, paddingBottom: 25, gap: 11 }, nav: { flexDirection: 'row', backgroundColor: C.white, borderTopWidth: 1, borderColor: C.border, paddingTop: 8, paddingBottom: 8, paddingHorizontal: 5 }, navItem: { width: 68, alignItems: 'center', gap: 3 }, navIcon: { color: '#8E9BAD', fontSize: 17 }, navLabel: { color: '#8795A7', fontSize: 8, fontWeight: '900' }, navActive: { color: C.blue }, hero: { backgroundColor: C.navy, padding: 18, borderRadius: 20, gap: 5 }, heroTitle: { color: C.white, fontSize: 21, fontWeight: '900' }, stats: { flexDirection: 'row', gap: 8 }, stat: { flex: 1, padding: 12, backgroundColor: C.white, borderWidth: 1, borderColor: C.border, borderRadius: 14 }, statValue: { color: C.blue, fontSize: 20, fontWeight: '900' }, statLabel: { color: C.muted, fontSize: 8, fontWeight: '800', marginTop: 4 }, sectionTitle: { color: C.text, fontSize: 16, fontWeight: '800' }, sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  systemRow: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, backgroundColor: C.white, borderColor: C.border, borderWidth: 1, borderRadius: 15 }, numberBox: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.paleBlue, justifyContent: 'center', alignItems: 'center' }, numberMuted: { backgroundColor: '#EEF1F5' }, numberText: { color: C.blue, fontWeight: '900', fontSize: 11 }, systemName: { color: C.text, fontWeight: '800', fontSize: 12 }, chevron: { color: C.muted, fontSize: 23 }, projectCount: { color: C.white, fontSize: 18, fontWeight: '900', marginTop: 10 },
  card: { backgroundColor: C.white, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14, gap: 7 }, cardTitle: { color: C.text, fontSize: 14, fontWeight: '800' }, dataRow: { borderTopWidth: 1, borderColor: '#EDF1F5', paddingTop: 9, marginTop: 5 }, dataLabel: { color: C.muted, fontSize: 10, fontWeight: '700' }, dataValue: { color: C.text, fontSize: 12, marginTop: 4 }, caseHero: { backgroundColor: C.navy, padding: 17, borderRadius: 19, gap: 8 }, caseTitle: { color: C.white, fontSize: 20, fontWeight: '900' }, caseTitleDark: { color: C.text, fontSize: 14, fontWeight: '800', marginTop: 6 }, caseCard: { backgroundColor: C.white, padding: 13, borderRadius: 15, borderWidth: 1, borderColor: C.border, gap: 3 }, procurementSelected: { borderColor: C.blue, backgroundColor: C.paleBlue }, mobileStages: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginVertical: 10 }, mobileStage: { width: 62, alignItems: 'center', gap: 4 }, stageCircle: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#E7ECF2', alignItems: 'center', justifyContent: 'center' }, stageComplete: { backgroundColor: C.teal }, stageCurrent: { backgroundColor: C.paleBlue, borderWidth: 2, borderColor: C.blue }, stageNumber: { color: C.text, fontSize: 10, fontWeight: '900' }, stageLabel: { color: C.muted, fontSize: 8, textAlign: 'center' }, pill: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12 }, pillAmber: { backgroundColor: C.amber }, pillTeal: { backgroundColor: C.paleTeal }, pillBlue: { backgroundColor: C.paleBlue }, pillText: { fontSize: 8, fontWeight: '900' }, pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 5 },
  btn: { minHeight: 46, paddingHorizontal: 15, borderRadius: 13, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' }, btnCompact: { minHeight: 37, paddingHorizontal: 12 }, btnSoft: { backgroundColor: C.paleBlue, borderWidth: 1, borderColor: '#D4E2FF' }, btnDanger: { backgroundColor: C.red }, btnText: { color: C.white, fontSize: 11, fontWeight: '800' }, row: { flexDirection: 'row', gap: 8 }, back: { color: C.blue, fontSize: 12, fontWeight: '800', paddingVertical: 4 },
  empty: { backgroundColor: C.white, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: C.border, padding: 21, alignItems: 'center', gap: 6 }, notice: { backgroundColor: C.amber, padding: 13, borderRadius: 15, gap: 6 }, noticeTitle: { color: '#74540A', fontWeight: '900', fontSize: 12 }, confirmation: { color: '#8C6814', fontWeight: '900', fontSize: 9, marginTop: 2 }, mono: { color: C.muted, fontSize: 9, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }, eventLine: { flexDirection: 'row', gap: 9, paddingVertical: 7 }, dot: { width: 8, height: 8, backgroundColor: C.blue, borderRadius: 5, marginTop: 4 }, eventName: { color: C.text, fontSize: 11, fontWeight: '800', textTransform: 'capitalize' }, linkLine: { borderTopWidth: 1, borderColor: '#EDF1F5', paddingTop: 9, marginTop: 3 },
  label: { color: C.text, fontSize: 11, fontWeight: '700', marginTop: 4 }, input: { minHeight: 46, borderWidth: 1, borderColor: C.border, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#FBFCFE', color: C.text, fontSize: 13 }, textarea: { minHeight: 95, textAlignVertical: 'top' }, help: { color: C.muted, fontSize: 9, lineHeight: 14, marginBottom: 3 }, error: { color: C.red, fontSize: 11, lineHeight: 16 }, errorBar: { backgroundColor: '#FDEBEC', padding: 9 }, errorBarText: { color: C.red, fontSize: 10, fontWeight: '700' },
  modal: { flex: 1, backgroundColor: C.bg }, modalHead: { height: 51, paddingHorizontal: 17, backgroundColor: C.white, borderBottomWidth: 1, borderColor: C.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, form: { padding: 18, paddingBottom: 32, gap: 9 }, formField: { gap: 5, marginTop: 4 }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, choice: { paddingHorizontal: 10, paddingVertical: 9, borderRadius: 11, borderWidth: 1, borderColor: C.border, backgroundColor: C.white, marginRight: 4 }, choiceSelected: { borderColor: C.blue, backgroundColor: C.paleBlue }, choiceText: { color: C.text, fontSize: 10 }, scrim: { flex: 1, backgroundColor: 'rgba(10,22,38,.55)', justifyContent: 'center', padding: 16 }, linkModal: { backgroundColor: C.white, borderRadius: 20, padding: 16, gap: 9, maxHeight: '85%' },
});
