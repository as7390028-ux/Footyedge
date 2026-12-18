"use client";

import { useMemo, useState } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, BarChart3, Bell, CalendarDays,
  ChevronDown, CircleHelp, Command, Download, Filter, Flag, Gauge,
  LayoutDashboard, LockKeyhole, Menu, Search, Settings2, ShieldCheck,
  SlidersHorizontal, Sparkles, Target, Users, X
} from "lucide-react";

const navGroups = [
  { label: "WORKSPACE", items: [
    { name: "Overview", icon: LayoutDashboard },
    { name: "Live centre", icon: Activity },
    { name: "Fixtures & results", icon: CalendarDays },
    { name: "Competitions", icon: Flag }
  ]},
  { label: "ANALYSIS", items: [
    { name: "Teams", icon: ShieldCheck },
    { name: "Players", icon: Users },
    { name: "Match centre", icon: Target },
    { name: "Player comparison", icon: SlidersHorizontal },
    { name: "Team analytics", icon: BarChart3 }
  ]},
  { label: "INTELLIGENCE", items: [
    { name: "Scouting", icon: Search },
    { name: "Forecast lab", icon: Gauge },
    { name: "Model performance", icon: Activity },
    { name: "Data quality", icon: LockKeyhole }
  ]}
];

const competitions = [
  "Premier League", "La Liga", "Bundesliga", "Serie A", "Ligue 1",
  "UEFA Champions League", "UEFA Europa League", "UEFA Conference League",
  "Süper Lig", "Eredivisie", "Saudi Pro League"
];

const descriptions: Record<string, string> = {
  "Live centre": "Live match tracking and event timelines.",
  "Fixtures & results": "Scheduled and completed 2026/27 fixtures.",
  "Competitions": "Standings and competition-level performance.",
  "Teams": "Team profiles, form and season analytics.",
  "Players": "Player profiles, performance and availability.",
  "Match centre": "Shot maps, xG, events, lineups and match statistics.",
  "Player comparison": "Compare player output across equivalent roles and minutes.",
  "Team analytics": "Possession, pressing, chance creation and defensive metrics.",
  "Scouting": "Search and shortlist players using transparent performance filters.",
  "Forecast lab": "Educational statistical match forecasts with uncertainty and model explanations.",
  "Model performance": "Calibration, accuracy, coverage and historical validation.",
  "Data quality": "Provider freshness, missing fields and ingestion health."
};

function EmptyPanel({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-panel"><div className="empty-icon"><Activity size={18}/></div><p className="empty-title">{title}</p><p className="empty-copy">{detail}</p></div>;
}

export default function DashboardPage() {
  const [active, setActive] = useState("Overview");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedCompetition, setSelectedCompetition] = useState("All approved competitions");
  const [showFilters, setShowFilters] = useState(false);

  const filteredCompetitions = useMemo(
    () => competitions.filter((item) => item.toLowerCase().includes(query.toLowerCase())),
    [query]
  );

  return (
    <div className="app-shell">
      {mobileOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="brand-row">
          <div className="brand-mark">F<span>.</span></div>
          <div><div className="brand-name">FOOTBALL LAB</div><div className="brand-sub">PERFORMANCE INTELLIGENCE</div></div>
          <button className="icon-button mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={17}/></button>
        </div>
        <div className="workspace-switch"><div className="workspace-avatar">FL</div><div className="workspace-meta"><strong>Private workspace</strong><span>2026/27 season</span></div><ChevronDown size={14}/></div>
        <nav className="side-nav">
          {navGroups.map((group) => <div className="nav-group" key={group.label}>
            <div className="nav-label">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              return <button key={item.name} className={`nav-item ${active === item.name ? "nav-active" : ""}`} onClick={() => {setActive(item.name);setMobileOpen(false);}}>
                <Icon size={16}/><span>{item.name}</span>{item.name === "Live centre" && <i className="live-dot"/>}
              </button>;
            })}
          </div>)}
        </nav>
        <div className="sidebar-bottom">
          <button className={`nav-item ${active === "Settings" ? "nav-active" : ""}`} onClick={() => setActive("Settings")}><Settings2 size={16}/>Settings</button>
          <div className="access-card"><div className="access-icon"><LockKeyhole size={15}/></div><div><strong>Private access</strong><span>Invitation-only environment</span></div></div>
          <div className="user-row"><div className="user-avatar">A</div><div className="user-meta"><strong>Workspace member</strong><span>Access-controlled account</span></div><ChevronDown size={14}/></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={19}/></button><div className="breadcrumb">Workspace <span>/</span> <strong>{active}</strong></div></div>
          <div className="topbar-actions"><div className="season-pill"><span/>2026/27 SEASON</div><button className="icon-button" aria-label="Help"><CircleHelp size={17}/></button><button className="icon-button notification-button" aria-label="Notifications"><Bell size={17}/></button><div className="top-avatar">A</div></div>
        </header>

        <div className="content-wrap">
          <div className="page-heading">
            <div><div className="eyebrow">FOOTBALL INTELLIGENCE PLATFORM <span>•</span> 2026/27</div><h1>{active === "Overview" ? "Command centre" : active}</h1><p>{active === "Overview" ? "A unified view of match activity, performance and data health." : descriptions[active] || "Manage your private Football Lab workspace."}</p></div>
            <div className="heading-actions"><button className="secondary-button" onClick={() => setShowFilters(!showFilters)}><Filter size={15}/> Filters</button><button className="primary-button" onClick={() => setActive("Match centre")}><Command size={15}/> Open match centre</button></div>
          </div>

          {showFilters && <div className="filter-bar"><div className="filter-title"><SlidersHorizontal size={15}/> DATA FILTERS</div><select value={selectedCompetition} onChange={(e) => setSelectedCompetition(e.target.value)}><option>All approved competitions</option>{competitions.map(c => <option key={c}>{c}</option>)}</select><span>Season locked to 2026/27</span></div>}

          {active === "Overview" ? <>
            <section className="stat-grid">
              <article className="stat-card"><div className="stat-top"><span>LIVE MATCHES</span><Activity size={16}/></div><div className="stat-value">—</div><div className="stat-foot"><span className="muted-status">Awaiting provider sync</span></div></article>
              <article className="stat-card"><div className="stat-top"><span>FIXTURES INDEXED</span><CalendarDays size={16}/></div><div className="stat-value">—</div><div className="stat-foot"><span className="muted-status">No production data connected</span></div></article>
              <article className="stat-card"><div className="stat-top"><span>TEAMS COVERED</span><ShieldCheck size={16}/></div><div className="stat-value">—</div><div className="stat-foot"><span className="muted-status">Awaiting approved feed</span></div></article>
              <article className="stat-card"><div className="stat-top"><span>DATA FRESHNESS</span><Gauge size={16}/></div><div className="stat-value stat-value-small">NOT SYNCED</div><div className="stat-foot"><span className="muted-status">Last successful sync: —</span></div></article>
            </section>

            <section className="overview-grid">
              <article className="panel panel-main"><div className="panel-header"><div><div className="panel-kicker">MATCH INTELLIGENCE</div><h2>Match activity</h2><p>Live and scheduled coverage across approved competitions.</p></div><button className="text-button" onClick={() => setActive("Live centre")}>View live centre <ArrowUpRight size={14}/></button></div><EmptyPanel title="No match feed connected" detail="Live scores and fixture records will appear here after the PitchAPI connection, season mapping and database import are verified."/></article>
              <article className="panel"><div className="panel-header"><div><div className="panel-kicker">COMPETITION SCOPE</div><h2>Approved coverage</h2><p>Production data allowlist.</p></div><Flag size={17}/></div><div className="competition-list">{competitions.map((c,i)=><div className="competition-row" key={c}><span className="competition-index">{String(i+1).padStart(2,"0")}</span><span>{c}</span><span className="scope-check">IN SCOPE</span></div>)}</div></article>
            </section>

            <section className="lower-grid">
              <article className="panel"><div className="panel-header"><div><div className="panel-kicker">DATA OPERATIONS</div><h2>Ingestion health</h2><p>Provider requests, processing and data quality.</p></div><BarChart3 size={17}/></div><div className="health-row"><div><span className="health-label">PitchAPI connection</span><strong>Not verified</strong></div><span className="health-badge">PENDING</span></div><div className="health-row"><div><span className="health-label">Appwrite TablesDB</span><strong>Not configured</strong></div><span className="health-badge">PENDING</span></div><div className="health-row"><div><span className="health-label">Last import</span><strong>—</strong></div><span className="health-badge">NO DATA</span></div></article>
              <article className="panel"><div className="panel-header"><div><div className="panel-kicker">MODEL LAB</div><h2>Forecast monitoring</h2><p>Transparent, non-wagering statistical forecasts.</p></div><Sparkles size={17}/></div><EmptyPanel title="Model not yet calibrated" detail="Forecasts remain disabled until a verified dataset and validation baseline are available."/></article>
            </section>
          </> : active === "Competitions" ? <section className="panel full-panel"><div className="panel-header"><div><div className="panel-kicker">2026/27 PRODUCTION SCOPE</div><h2>Approved competitions</h2><p>Only these competitions may be imported and displayed.</p></div><span className="count-pill">11 COMPETITIONS</span></div><div className="competition-grid">{filteredCompetitions.map((c,i)=><div className="competition-tile" key={c}><span>{String(i+1).padStart(2,"0")}</span><strong>{c}</strong><small>2026/27 · Approved</small></div>)}</div></section> : <section className="panel full-panel"><div className="panel-header"><div><div className="panel-kicker">FOOTBALL LAB MODULE</div><h2>{active}</h2><p>{descriptions[active] || "Workspace configuration and access controls."}</p></div><span className="count-pill">2026/27 ONLY</span></div><EmptyPanel title={active === "Forecast lab" ? "Forecasting is not enabled yet" : "Module awaiting verified data"} detail={active === "Forecast lab" ? "No predictions are shown until the model is trained and independently validated on an approved dataset. Outputs will include uncertainty and calibration information." : "This module will populate when the approved 2026/27 PitchAPI data has been imported, validated and stored. No placeholder match or player statistics are being fabricated."}/></section>}

          <footer className="footer-note"><span>FOOTBALL LAB <b>·</b> PRIVATE ANALYTICS</span><span><LockKeyhole size={12}/> ACCESS RESTRICTED <b>·</b> DATA SCOPE: 2026/27</span></footer>
        </div>
      </main>
    </div>
  );
}
