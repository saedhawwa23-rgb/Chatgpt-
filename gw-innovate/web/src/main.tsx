import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const systems = ['Leadership & Governance','Project Accountability','Finance & Administration','Procurement Management','Supplier & Market Intelligence','Technology Department','Innovation & Incubation','Student & Teacher Network','Research & Laboratories','Project Resource Management','Contracts & Partnerships','Startup & Business Hub','Industry & Opportunities','Communication & Reporting','Analytics & Transparency'];

function App() {
  return <main className="shell">
    <header><div><p className="eyebrow">GENERAL WINGATE POLYTECHNIC COLLEGE</p><h1>GW INNOVATE</h1><p className="sub">Build your future. Build technology. Build Ethiopia.</p></div><button className="profile">Institutional Leader ▾</button></header>
    <section className="hero"><div><p className="eyebrow">INSTITUTIONAL CONTROL CENTER</p><h2>One accountable system for innovation, projects and opportunity.</h2><p>GW INNOVATE remains the institutional master. Connected services may execute bounded work, but governance, approvals and evidence stay here.</p></div><div className="metric"><strong>15</strong><span>official systems</span></div><div className="metric"><strong>01</strong><span>active implementation slice</span></div></section>
    <section className="section-head"><div><p className="eyebrow">SYSTEM PORTFOLIO</p><h2>Institutional systems</h2></div><span className="badge">RBAC enforced in API</span></section>
    <section className="grid">{systems.map((name, i) => <article className={i < 4 ? 'card active' : 'card'} key={name}><span className="number">{String(i + 1).padStart(2,'0')}</span><h3>{name}</h3><p>{i < 4 ? 'Implemented slice · API connected' : 'Planned · native GW ownership'}</p><div className="bar"><i style={{width: i < 4 ? `${38 + i * 12}%` : '8%'}} /></div></article>)}</section>
    <footer><span>GW INNOVATE · Evidence-first institutional technology</span><span>API v0.1 · No fabricated institutional data</span></footer>
  </main>
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
