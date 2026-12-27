"use client";

import { useEffect, useState } from "react";
import {
  Activity, ArrowUpRight, BarChart3, Bell, CalendarDays, Calculator,
  ChevronDown, CircleHelp, Download, Filter, Flag,
  LayoutDashboard, LockKeyhole, Menu, Settings2, ShieldCheck,
  SlidersHorizontal, Target, X, RefreshCw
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
    { name: "Statistics calculator", icon: Calculator },
    { name: "Match centre", icon: Target },
    { name: "Team analytics", icon: BarChart3 }
  ]},
  { label: "OPERATIONS", items: [
    { name: "Data quality", icon: LockKeyhole }
  ]}
];

const competitions = [
  "Premier League", "La Liga", "Bundesliga", "Serie A", "Ligue 1",
  "UEFA Champions League", "UEFA Europa League", "UEFA Conference League",
  "Süper Lig", "Eredivisie", "Saudi Pro League"
];

const descriptions: Record<string, string> = {
  "Live centre": "Live scores and match status.",
  "Fixtures & results": "Scheduled and completed 2026/27 fixtures.",
  "Competitions": "Standings and competition-level performance.",
  "Teams": "Club directory and 2026/27 season statistics.",
  "Match centre": "Match events, starting lineups, substitutes, formations, shots and team statistics.",
  "Team analytics": "Team form, scoring, xG, chance creation and defensive metrics.",
  "Statistics calculator": "Calculate descriptive team scoring and expected-goals averages from match data.",
  "Data quality": "Provider freshness, missing fields and ingestion health."
};

function EmptyPanel({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-panel"><div className="empty-icon"><Activity size={18}/></div><p className="empty-title">{title}</p><p className="empty-copy">{detail}</p></div>;
}

function readMetricEntries(value: unknown): [string, string][] {
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const entries: [string, string][] = [];
    const visit = (object: Record<string, unknown>, prefix = "") => {
      for (const [key, item] of Object.entries(object)) {
        const label = [prefix, key].filter(Boolean).join(" · ");
        if (item && typeof item === "object" && !Array.isArray(item)) visit(item as Record<string, unknown>, label);
        else if (item !== null && item !== undefined) entries.push([label.replace(/([A-Z])/g, " $1").replace(/_/g, " "), String(item)]);
      }
    };
    visit(parsed);
    return entries.slice(0, 100);
  } catch { return []; }
}

function readEventPeople(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const personName = (entry: unknown) => entry && typeof entry === "object" && "name" in entry
      ? String((entry as { name?: unknown }).name || "") : "";
    return [personName(parsed.player), personName(parsed.sub_in_player), personName(parsed.sub_out_player), personName(parsed.assist)]
      .filter(Boolean).join(" · ");
  } catch { return ""; }
}

type MatchRecord = { $id: string; providerId?: string; competitionKey?: string; competitionName: string; homeTeamId?: string; awayTeamId?: string; homeTeamName?: string; awayTeamName?: string; kickoffAt?: string; status?: string; homeScore?: number; awayScore?: number; };
type MatchCentreDetails = { events: Record<string, unknown>[]; lineups: Record<string, unknown>[]; shots: Record<string, unknown>[]; teamStats: Record<string, unknown>[]; unavailable: string[]; };

interface StandingRow {
  teamId: string;
  teamName: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  homeGoalsFor: number;
  homeGoalsAgainst: number;
  awayGoalsFor: number;
  awayGoalsAgainst: number;
  goalDifference: number;
  points: number;
}

interface TeamAnalyticsRow {
  teamId: string; teamName: string; played: number; homePlayed: number; awayPlayed: number;
  goalsFor: number; goalsAgainst: number; homeGoalsFor: number; awayGoalsFor: number; homeGoalsAgainst: number; awayGoalsAgainst: number;
  xgTotal: number; xgMatches: number; homeXg: number; awayXg: number;
  goalsForPerMatch: number; goalsAgainstPerMatch: number;
  homeGoalsForPerMatch: number; awayGoalsForPerMatch: number; homeGoalsAgainstPerMatch: number; awayGoalsAgainstPerMatch: number;
  xgPerMatch: number | null; homeXgPerMatch: number | null; awayXgPerMatch: number | null;
}

type DashboardSummary = {
  season: string; competitions: number; matches: number; liveMatches: number;
  upcomingFixtures: number; completedMatches: number; teams: number;
  lastUpdatedAt: string | null;
};

type LeagueGoalTotals = { completedMatches: number; homeGoals: number; awayGoals: number; totalGoals: number; averageHomeGoals: number; averageAwayGoals: number };

export default function DashboardPage() {
  const [fixtureMode, setFixtureMode] = useState<"upcoming" | "results">("upcoming");
  const [matchRecords, setMatchRecords] = useState<MatchRecord[]>([]);
  const [matchLoading, setMatchLoading] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchPage, setMatchPage] = useState(0);
  const [matchTotal, setMatchTotal] = useState(0);
  const [matchSearch, setMatchSearch] = useState("");
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [matchCentreDetails, setMatchCentreDetails] = useState<MatchCentreDetails | null>(null);
  const [matchCentreLoading, setMatchCentreLoading] = useState(false);
  const [matchCentreError, setMatchCentreError] = useState<string | null>(null);
  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [standingsError, setStandingsError] = useState<string | null>(null);
  const [teamAnalytics, setTeamAnalytics] = useState<TeamAnalyticsRow[]>([]);
  const [leagueGoalTotals, setLeagueGoalTotals] = useState<LeagueGoalTotals | null>(null);
  const [teamSearch, setTeamSearch] = useState("");
  const [teamAnalyticsLoading, setTeamAnalyticsLoading] = useState(false);
  const [teamAnalyticsError, setTeamAnalyticsError] = useState<string | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [calculatorMatches, setCalculatorMatches] = useState("10");
  const [calculatorGoalsFor, setCalculatorGoalsFor] = useState("15");
  const [calculatorGoalsAgainst, setCalculatorGoalsAgainst] = useState("12");
  const [calculatorXg, setCalculatorXg] = useState("14.2");
  const [calculatorTeamId, setCalculatorTeamId] = useState("");

  const [active, setActive] = useState("Overview");
  const [refreshVersion, setRefreshVersion] = useState(0);

  useEffect(() => {
    let mounted = true;
    const loadSummary = async () => {
      try {
        const response = await fetch("/api/dashboard/summary", { credentials: "same-origin", cache: "no-store" });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error(payload.error || "Dashboard data could not be loaded.");
        if (mounted) { setSummary(payload.summary as DashboardSummary); setSummaryError(null); }
      } catch (error) {
        if (mounted) setSummaryError(error instanceof Error ? error.message : "Dashboard data could not be loaded.");
      } finally {
        if (mounted) setSummaryLoading(false);
      }
    };
    void loadSummary();
    const interval = setInterval(loadSummary, 10 * 60 * 1000);
    return () => { mounted = false; clearInterval(interval); };
  }, [refreshVersion]);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [selectedCompetition, setSelectedCompetition] = useState("All approved competitions");
  const competitionKeys: Record<string, string> = {
    "Premier League": "premier-league", "La Liga": "la-liga",
    "Bundesliga": "bundesliga", "Serie A": "serie-a", "Ligue 1": "ligue-1",
    "UEFA Champions League": "uefa-champions-league",
    "UEFA Europa League": "uefa-europa-league",
    "UEFA Conference League": "uefa-conference-league",
    "Süper Lig": "super-lig", "Eredivisie": "eredivisie",
    "Saudi Pro League": "saudi-pro-league"
  };

  const selectedCompetitionKey = competitionKeys[selectedCompetition];
  const [showFilters, setShowFilters] = useState(false);
  const matchView = active === "Overview" ? "upcoming" : active === "Live centre" ? "live" : active === "Fixtures & results" ? fixtureMode : active === "Match centre" ? "all" : null;
  const selectedMatch = matchRecords.find(match => (match.providerId || match.$id) === selectedMatchId) || null;
  const filteredMatchRecords = matchRecords.filter(match => [match.homeTeamName, match.awayTeamName, match.competitionName, match.status].some(value => (value || "").toLocaleLowerCase().includes(matchSearch.trim().toLocaleLowerCase())));
  const filteredTeams = teamAnalytics.filter(team => team.teamName.toLocaleLowerCase().includes(teamSearch.trim().toLocaleLowerCase()));
  useEffect(() => {
    if (!matchView) return;
    let mounted = true;
    const loadMatches = async () => {
      setMatchLoading(true);
      setMatchError(null);
      try {
        const selectedKey = selectedCompetitionKey;
        const params = new URLSearchParams({ view: matchView, limit: "100", offset: String(matchPage * 100) });
        if (selectedKey) params.set("competitionKey", selectedKey);
        const response = await fetch("/api/dashboard/matches?" + params.toString(), { credentials: "same-origin", cache: "no-store" });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error(payload.error || "Match records could not be loaded.");
        if (mounted) {
          const nextMatches = Array.isArray(payload.matches) ? payload.matches as MatchRecord[] : [];
          setMatchRecords(nextMatches);
          setMatchTotal(Number(payload.total) || 0);
          setSelectedMatchId(current => current && nextMatches.some(match => (match.providerId || match.$id) === current) ? current : (nextMatches[0]?.providerId || nextMatches[0]?.$id || ""));
        }
      } catch (error) {
        if (mounted) setMatchError(error instanceof Error ? error.message : "Match records could not be loaded.");
      } finally {
        if (mounted) setMatchLoading(false);
      }
    };
    void loadMatches();
    const refreshInterval = setInterval(() => { void loadMatches(); }, 10 * 60 * 1000);
    return () => { mounted = false; clearInterval(refreshInterval); };
  }, [active, selectedCompetitionKey, fixtureMode, matchView, matchPage, refreshVersion]);


  useEffect(() => {
    if (active !== "Match centre" || !selectedMatchId || !selectedMatch?.competitionKey) return;
    let mounted = true;
    const loadDetails = async () => {
      setMatchCentreLoading(true);
      setMatchCentreError(null);
      try {
        const params = new URLSearchParams({ matchId: selectedMatchId, competitionKey: selectedMatch.competitionKey! });
        const response = await fetch("/api/dashboard/match-centre?" + params.toString(), { credentials: "same-origin", cache: "no-store" });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error(payload.error || "Match details could not be loaded.");
        if (mounted) setMatchCentreDetails({
          events: Array.isArray(payload.events) ? payload.events : [],
          lineups: Array.isArray(payload.lineups) ? payload.lineups : [],
          shots: Array.isArray(payload.shots) ? payload.shots : [],
          teamStats: Array.isArray(payload.teamStats) ? payload.teamStats : [],
          unavailable: Array.isArray(payload.unavailable) ? payload.unavailable : []
        });
      } catch (error) {
        if (mounted) setMatchCentreError(error instanceof Error ? error.message : "Match details could not be loaded.");
      } finally {
        if (mounted) setMatchCentreLoading(false);
      }
    };
    void loadDetails();
    const refreshInterval = setInterval(() => { void loadDetails(); }, 10 * 60 * 1000);
    return () => { mounted = false; clearInterval(refreshInterval); };
  }, [active, selectedMatchId, selectedMatch?.competitionKey, refreshVersion]);

  useEffect(() => {
    if (active !== "Competitions") return;
    let mounted = true;
    const loadStandings = async () => {
      setStandingsLoading(true);
      setStandingsError(null);
      try {
        const key = selectedCompetitionKey || "premier-league";
        const response = await fetch("/api/dashboard/standings?competitionKey=" + encodeURIComponent(key), { credentials: "same-origin", cache: "no-store" });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error(payload.error || "Standings could not be loaded.");
        if (mounted) setStandings(Array.isArray(payload.table) ? payload.table as StandingRow[] : []);
      } catch (error) {
        if (mounted) setStandingsError(error instanceof Error ? error.message : "Standings could not be loaded.");
      } finally {
        if (mounted) setStandingsLoading(false);
      }
    };
    void loadStandings();
    const refreshInterval = setInterval(() => { void loadStandings(); }, 10 * 60 * 1000);
    return () => { mounted = false; clearInterval(refreshInterval); };
  }, [active, selectedCompetitionKey, refreshVersion]);

  useEffect(() => {
    if (active !== "Team analytics" && active !== "Statistics calculator") return;
    let mounted = true;
    const loadTeamAnalytics = async () => {
      setTeamAnalyticsLoading(true);
      setTeamAnalyticsError(null);
      try {
        const params = selectedCompetitionKey ? "?competitionKey=" + encodeURIComponent(selectedCompetitionKey) : "";
        const response = await fetch("/api/dashboard/team-analytics" + params, { credentials: "same-origin", cache: "no-store" });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error(payload.error || "Team analytics could not be loaded.");
        if (mounted) { setTeamAnalytics(Array.isArray(payload.teams) ? payload.teams as TeamAnalyticsRow[] : []); setLeagueGoalTotals(payload.leagueTotals as LeagueGoalTotals || null); }
      } catch (error) {
        if (mounted) setTeamAnalyticsError(error instanceof Error ? error.message : "Team analytics could not be loaded.");
      } finally {
        if (mounted) setTeamAnalyticsLoading(false);
      }
    };
    void loadTeamAnalytics();
    const refreshInterval = setInterval(() => { void loadTeamAnalytics(); }, 10 * 60 * 1000);
    return () => { mounted = false; clearInterval(refreshInterval); };
  }, [active, selectedCompetitionKey, refreshVersion]);

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      {mobileOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside id="primary-navigation" aria-label="Primary navigation" className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="brand-row">
          <div className="brand-mark">F<span>.</span></div>
          <div><div className="brand-name">FOOTYEDGE</div><div className="brand-sub">FOOTBALL STATISTICS</div></div>
          <button className="icon-button mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={17}/></button>
        </div>
        <div className="workspace-switch"><div className="workspace-avatar">FE</div><div className="workspace-meta"><strong>Private workspace</strong><span>2026/27 season</span></div><ChevronDown size={14}/></div>
        <nav className="side-nav">
          {navGroups.map((group) => <div className="nav-group" key={group.label}>
            <div className="nav-label">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              return <button key={item.name} className={`nav-item ${active === item.name ? "nav-active" : ""}`} aria-current={active === item.name ? "page" : undefined} onClick={() => {setActive(item.name);setMobileOpen(false);}}>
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

      <main className="main-area" id="main-content" tabIndex={-1}>
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation" aria-controls="primary-navigation" aria-expanded={mobileOpen}><Menu size={19}/></button><div className="breadcrumb">Workspace <span>/</span> <strong>{active}</strong></div></div>
          <div className="topbar-actions"><div className="season-pill"><span/>2026/27 SEASON</div><button className="icon-button" aria-label="Help"><CircleHelp size={17}/></button><button className="icon-button notification-button" aria-label="Notifications"><Bell size={17}/></button><div className="top-avatar">A</div></div>
        </header>

        <div className="content-wrap">
          <div className="page-heading">
            <div><div className="eyebrow">FOOTBALL STATISTICS PLATFORM <span>•</span> 2026/27</div><h1>{active === "Overview" ? "Command centre" : active}</h1><p>{active === "Overview" ? "Live scores, upcoming fixtures, team statistics and verified results." : descriptions[active] || "Manage your private Footyedge workspace."}</p></div>
            <div className="heading-actions"><button className="secondary-button" onClick={() => { setSummaryLoading(true); setMatchPage(0); setRefreshVersion(version => version + 1); }}><RefreshCw size={15}/> Refresh data</button><button className="secondary-button" onClick={() => setShowFilters(!showFilters)}><Filter size={15}/> Filters</button><button className="primary-button" onClick={() => setActive(active === "Overview" ? "Competitions" : "Live centre")}>{active === "Overview" ? <Flag size={15}/> : <Activity size={15}/>} {active === "Overview" ? "View league table" : "View live centre"}</button></div>
          </div>

          {showFilters && <div className="filter-bar"><div className="filter-title"><SlidersHorizontal size={15}/> DATA FILTERS</div><select value={selectedCompetition} onChange={(e) => { setSelectedCompetition(e.target.value); setMatchPage(0); }}><option>All approved competitions</option>{competitions.map(c => <option key={c}>{c}</option>)}</select><span>Season locked to 2026/27</span></div>}

          {matchView ? <section className="panel full-panel">
            <div className="panel-header"><div><div className="panel-kicker">{active === "Match centre" ? "MATCH CENTRE SELECTION" : "LIVE DATABASE MATCH RECORDS"}</div><h2>{active === "Match centre" ? "Select a match" : active === "Live centre" ? "Live matches" : active === "Overview" || fixtureMode === "upcoming" ? "Upcoming fixtures" : "Completed results"}</h2><p>{active === "Match centre" ? "Choose any listed 2026/27 match to inspect events, lineups, shots and team statistics." : "Verified 2026/27 records from the approved competitions."}</p></div><div className="heading-actions"><a className="secondary-button" href={selectedCompetitionKey ? "/api/dashboard/report?competitionKey=" + encodeURIComponent(selectedCompetitionKey) : "/api/dashboard/report"}><Download size={15}/> Export match report</a><span className="count-pill" role="status" aria-live="polite" aria-atomic="true">{filteredMatchRecords.length} SHOWN</span></div></div>
            {matchRecords.length > 0 && <label className="team-search-label">SEARCH THIS PAGE<input className="team-search-input" type="search" aria-label="Search matches on this page" maxLength={100} value={matchSearch} onChange={event => setMatchSearch(event.target.value)} placeholder="Search teams, competition or status on this page" /></label>}
            {active === "Fixtures & results" && <div className="match-view-tabs"><button className={fixtureMode === "upcoming" ? "match-tab-active" : ""} onClick={() => { setFixtureMode("upcoming"); setMatchPage(0); }}>Upcoming fixtures</button><button className={fixtureMode === "results" ? "match-tab-active" : ""} onClick={() => { setFixtureMode("results"); setMatchPage(0); }}>Completed results</button></div>}
            {matchLoading && <div className="empty-panel"><p className="empty-copy">Loading match records…</p></div>}
            {matchError && <div className="status-alert status-alert-error">{matchError}</div>}
            {!matchLoading && !matchError && matchRecords.length === 0 && <EmptyPanel title="No matching records" detail={active === "Match centre" ? "No 2026/27 matches are available to select." : active === "Live centre" ? "No matches currently have a recognised live status." : active === "Overview" || fixtureMode === "upcoming" ? "No upcoming fixtures match this filter. Completed Conference League matchdays are not treated as upcoming fixtures." : "No completed match results match this filter."}/>}
            {matchRecords.length > 0 && filteredMatchRecords.length === 0 && <EmptyPanel title="No matches found" detail="Try another team name, competition or match status."/>}
            {filteredMatchRecords.length > 0 && <div className="match-list">{filteredMatchRecords.map((match) => <div className={`match-row ${active === "Match centre" && selectedMatchId === (match.providerId || match.$id) ? "match-row-selected" : ""}`} key={match.$id} onClick={active === "Match centre" ? () => setSelectedMatchId(match.providerId || match.$id) : undefined} role={active === "Match centre" ? "button" : undefined} aria-label={active === "Match centre" ? `Open match centre for ${match.homeTeamName || "home team"} versus ${match.awayTeamName || "away team"}, ${match.competitionName}` : undefined} aria-pressed={active === "Match centre" ? selectedMatchId === (match.providerId || match.$id) : undefined} tabIndex={active === "Match centre" ? 0 : undefined} onKeyDown={active === "Match centre" ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedMatchId(match.providerId || match.$id); } } : undefined}>
              <div className="match-meta"><span>{match.competitionName}</span><span>{match.kickoffAt ? new Date(match.kickoffAt).toLocaleString() : "Kickoff unavailable"}</span></div>
              <div className="match-teams"><strong>{match.homeTeamName || match.homeTeamId || "Home team"}</strong><span className="match-score">{Number.isInteger(match.homeScore) ? match.homeScore : "—"} : {Number.isInteger(match.awayScore) ? match.awayScore : "—"}</span><strong>{match.awayTeamName || match.awayTeamId || "Away team"}</strong></div>
              <div className="match-status">{(match.status || "Status unavailable").replace(/_/g, " ").toUpperCase()}</div>
            </div>)}</div>}
            {matchTotal > 100 && <div className="match-pagination">
              <span>Showing {matchPage * 100 + 1}–{Math.min((matchPage + 1) * 100, matchTotal)} of {matchTotal.toLocaleString()} matches</span>
              <div><button type="button" disabled={matchPage === 0 || matchLoading} onClick={() => setMatchPage(page => Math.max(0, page - 1))}>Previous</button><span>Page {matchPage + 1} / {Math.ceil(matchTotal / 100)}</span><button type="button" disabled={(matchPage + 1) * 100 >= matchTotal || matchLoading} onClick={() => setMatchPage(page => page + 1)}>Next</button></div>
            </div>}
            {active === "Match centre" && <section className="panel match-detail-panel">
              <div className="panel-header"><div><div className="panel-kicker">SELECTED MATCH</div><h2>{selectedMatch ? selectedMatch.homeTeamName + " vs " + selectedMatch.awayTeamName : "Choose a match"}</h2><p>{selectedMatch ? selectedMatch.competitionName + " · " + (selectedMatch.kickoffAt ? new Date(selectedMatch.kickoffAt).toLocaleString() : "Kickoff unavailable") : "Select a match above to inspect its match data."}</p></div><span className="count-pill">{selectedMatch?.status || "NO MATCH"}</span></div>
              {matchCentreLoading && <div className="empty-panel"><p className="empty-copy">Loading events, lineups, shots and team statistics…</p></div>}
              {matchCentreError && <div className="status-alert status-alert-error">{matchCentreError}</div>}
              {!matchCentreLoading && !matchCentreError && matchCentreDetails && <div className="match-detail-grid">
                {([{key:"events",label:"MATCH EVENTS"},{key:"lineups",label:"STARTING LINEUPS & SUBSTITUTES"},{key:"shots",label:"SHOT DATA"},{key:"teamStats",label:"TEAM STATISTICS"}] as const).map(section => {
                  const rows = matchCentreDetails[section.key];
                  return <article className="panel match-detail-card" key={section.key}><div className="panel-header"><div><div className="panel-kicker">{section.label}</div><h2>{section.key === "lineups" ? rows.filter(row => row.isStarting === true).length + " STARTERS · " + rows.filter(row => row.isStarting !== true).length + " SUBS" : rows.length + " RECORDS"}</h2></div></div>
                    {rows.length === 0 ? <p className="data-note">No records returned for this match.</p> : section.key === "lineups" ? <div className="lineup-team-groups">{[...new Set(rows.map(row => String(row.teamId || "")).filter(Boolean))].map(teamId => <div className="lineup-team-group" key={teamId}>
                      <h3>{teamId === selectedMatch?.homeTeamId ? selectedMatch.homeTeamName : teamId === selectedMatch?.awayTeamId ? selectedMatch.awayTeamName : teamId}</h3>
                      <div className="match-detail-records">{rows.filter(row => String(row.teamId || "") === teamId).map((row,index) => <article className="match-detail-entry lineup-player" key={String(row.$id || row.playerId || index)}>
                        <strong>{String(row.playerName || row.playerId || "Player")}</strong>
                        <div className="match-detail-fields"><span><b>{row.isStarting === true ? "STARTING XI" : "SUBSTITUTE"}</b></span>{row.shirtNumber !== undefined && <span><b>NO.</b> {String(row.shirtNumber)}</span>}{row.position !== undefined && row.position !== null && <span><b>POSITION</b> {String(row.position)}</span>}{row.formation !== undefined && row.formation !== null && <span><b>FORMATION</b> {String(row.formation)}</span>}{row.lineupStatus !== undefined && row.lineupStatus !== null && <span><b>STATUS</b> {String(row.lineupStatus)}</span>}</div>
                      </article>)}</div>
                    </div>)}</div> : section.key === "teamStats" ? <div className="match-detail-records">{rows.map((row,index) => <article className="match-detail-entry" key={String(row.$id || index)}>
                      <strong>{row.teamId === selectedMatch?.homeTeamId ? (selectedMatch?.homeTeamName || "Home team") : row.teamId === selectedMatch?.awayTeamId ? (selectedMatch?.awayTeamName || "Away team") : String(row.teamId || "Team statistics")}</strong>
                      <div className="match-detail-fields">{readMetricEntries(row.metrics).map(([key,value]) => <span key={key}><b>{key}</b> {value}</span>)}</div>
                      <details><summary>View complete record</summary><pre>{JSON.stringify(row, null, 2)}</pre></details>
                    </article>)}</div> : section.key === "events" ? <div className="match-timeline">{rows.map((row,index) => <article className="match-timeline-event" key={String(row.$id || index)}>
                      <span className="match-event-minute">{String(row.minute ?? "—")}{row.extraMinute ? "+" + String(row.extraMinute) : ""}&apos;</span>
                      <div><strong>{String(row.type || "Match event").replace(/_/g," ")}</strong><p>{readEventPeople(row.payload) || String(row.playerId || row.relatedPlayerId || "")}</p><small>{row.teamId === selectedMatch?.homeTeamId ? (selectedMatch?.homeTeamName || "Home team") : row.teamId === selectedMatch?.awayTeamId ? (selectedMatch?.awayTeamName || "Away team") : String(row.teamId || "")}</small></div>
                      {row.x !== undefined && row.y !== undefined && <span className="match-event-coordinates">{String(row.x)}, {String(row.y)}</span>}
                    </article>)}</div> : section.key === "shots" ? <div className="match-detail-records">{rows.map((row,index) => <article className="match-detail-entry" key={String(row.$id || index)}>
                      <strong>{String(row.playerName || row.playerId || "Shot " + (index + 1))}</strong>
                      <div className="match-detail-fields"><span><b>MINUTE</b> {String(row.minute ?? "—")}</span>{typeof row.teamId === "string" && row.teamId.length > 0 && <span><b>TEAM</b> {row.teamId === selectedMatch?.homeTeamId ? String(selectedMatch?.homeTeamName || "Home team") : row.teamId === selectedMatch?.awayTeamId ? String(selectedMatch?.awayTeamName || "Away team") : String(row.teamId)}</span>}{row.xg !== undefined && <span><b>xG</b> {String(row.xg)}</span>}{row.xgot !== undefined && <span><b>xGOT</b> {String(row.xgot)}</span>}{typeof row.outcome === "string" && row.outcome.length > 0 && <span><b>OUTCOME</b> {row.outcome}</span>}{typeof row.bodyPart === "string" && row.bodyPart.length > 0 && <span><b>SHOT TYPE</b> {row.bodyPart}</span>}{row.x !== undefined && row.y !== undefined && <span><b>COORDINATES</b> {String(row.x)}, {String(row.y)}</span>}</div>
                      <details><summary>View complete record</summary><pre>{JSON.stringify(row, null, 2)}</pre></details>
                    </article>)}</div> : <div className="match-detail-records">{rows.map((row,index) => <article className="match-detail-entry" key={String(row.$id || index)}>
                      <strong>{String(row.playerName || row.type || "Record " + (index + 1))}</strong>
                      <div className="match-detail-fields">{Object.entries(row).filter(([key,value]) => !["$id","season","competitionKey","matchId","payload"].includes(key) && value !== null && value !== undefined && typeof value !== "object").map(([key,value]) => <span key={key}><b>{key.replace(/([A-Z])/g," $1")}</b> {String(value)}</span>)}</div>
                      <details><summary>View complete record</summary><pre>{JSON.stringify(row, null, 2)}</pre></details>
                    </article>)}</div>}
                  </article>;
                })}
              </div>}
              {matchCentreDetails?.unavailable.length ? <p className="data-note">Some tables could not be queried: {matchCentreDetails.unavailable.join(", ")}.</p> : null}
            </section>}
          </section> : active === "Overview" ? <>
            <section className="stat-grid">
              <article className="stat-card"><div className="stat-top"><span>LIVE MATCHES</span><Activity size={16}/></div><div className="stat-value">{summaryLoading ? "…" : summary ? summary.liveMatches.toLocaleString() : "—"}</div><div className="stat-foot"><span className="muted-status">Current live status</span></div></article>
              <article className="stat-card"><div className="stat-top"><span>UPCOMING FIXTURES</span><CalendarDays size={16}/></div><div className="stat-value">{summaryLoading ? "…" : summary ? summary.upcomingFixtures.toLocaleString() : "—"}</div><div className="stat-foot"><span className="muted-status">Scheduled in 2026/27</span></div></article>
              <article className="stat-card"><div className="stat-top"><span>TEAMS COVERED</span><ShieldCheck size={16}/></div><div className="stat-value">{summaryLoading ? "…" : summary ? summary.teams.toLocaleString() : "—"}</div><div className="stat-foot"><span className="muted-status">Distinct teams in match records</span></div></article>
              <article className="stat-card"><div className="stat-top"><span>MATCH RECORDS</span><Flag size={16}/></div><div className="stat-value">{summaryLoading ? "…" : summary ? summary.matches.toLocaleString() : "—"}</div><div className="stat-foot"><span className="muted-status">{summary?.completedMatches.toLocaleString() ?? "—"} completed</span></div></article>
              
            </section>
            {summaryError && <div className="status-alert status-alert-error">Dashboard data unavailable: {summaryError}</div>}
            {summary && <div className="data-refresh-note"><span className="connection-dot"/> Appwrite connected · {summary.competitions} approved competitions · refreshed every 10 minutes{summary.lastUpdatedAt ? " · latest match update " + new Date(summary.lastUpdatedAt).toLocaleString() : ""}</div>}

            <section className="overview-grid">
              <article className="panel panel-main"><div className="panel-header"><div><div className="panel-kicker">MATCH CENTRE</div><h2>Match activity</h2><p>Live and scheduled coverage across approved competitions.</p></div><button className="text-button" onClick={() => setActive("Live centre")}>View live centre <ArrowUpRight size={14}/></button></div><div className="activity-summary"><div><strong>{summary?.upcomingFixtures.toLocaleString() ?? "—"}</strong><span>Upcoming fixtures</span></div><div><strong>{summary?.completedMatches.toLocaleString() ?? "—"}</strong><span>Completed results</span></div><div><strong>{summary?.matches.toLocaleString() ?? "—"}</strong><span>Total match records</span></div></div></article>
              <article className="panel"><div className="panel-header"><div><div className="panel-kicker">COMPETITION SCOPE</div><h2>Approved coverage</h2><p>Production data allowlist.</p></div><Flag size={17}/></div><div className="competition-list">{competitions.map((c,i)=><div className="competition-row" key={c}><span className="competition-index">{String(i+1).padStart(2,"0")}</span><span>{c}</span><span className="scope-check">IN SCOPE</span></div>)}</div></article>
            </section>

            <section className="lower-grid">
              <article className="panel"><div className="panel-header"><div><div className="panel-kicker">DATA OPERATIONS</div><h2>Ingestion health</h2><p>Provider requests, processing and data quality.</p></div><BarChart3 size={17}/></div><div className="health-row"><div><span className="health-label">PitchAPI provider status</span><strong>Not checked by dashboard</strong></div><span className="health-badge">UNKNOWN</span></div><div className="health-row"><div><span className="health-label">Appwrite TablesDB</span><strong>{summary ? "Connected · summary loaded" : "Connection not confirmed"}</strong></div><span className="health-badge">{summary ? "CONNECTED" : "UNKNOWN"}</span></div><div className="health-row"><div><span className="health-label">Latest match update</span><strong>{summary?.lastUpdatedAt ? new Date(summary.lastUpdatedAt).toLocaleString() : "Not available"}</strong></div><span className="health-badge">{summary?.lastUpdatedAt ? "AVAILABLE" : "UNKNOWN"}</span></div></article>
              <article className="panel"><div className="panel-header"><div><div className="panel-kicker">COMPETITION COVERAGE</div><h2>Season scope</h2><p>Approved competitions and verified club coverage.</p></div><Flag size={17}/></div><div className="activity-summary"><div><strong>{summary?.competitions ?? "—"}</strong><span>Approved competitions</span></div><div><strong>{summary?.teams ?? "—"}</strong><span>Teams in match records</span></div><div><strong>{summary?.matches ?? "—"}</strong><span>Season matches</span></div></div></article>
            </section>
          </> : active === "Teams" ? <section className="panel full-panel">
            <div className="panel-header"><div><div className="panel-kicker">APPROVED 2026/27 CLUBS</div><h2>Teams directory</h2><p>Teams are listed from verified season match records. Team analytics contains detailed home/away performance.</p></div><span className="count-pill">{teamAnalytics.length} TEAMS</span></div>
            {teamAnalyticsLoading && <div className="empty-panel"><p className="empty-copy">Loading teams…</p></div>}
            {teamAnalyticsError && <div className="status-alert status-alert-error">{teamAnalyticsError}</div>}
            {!teamAnalyticsLoading && !teamAnalyticsError && teamAnalytics.length === 0 && <EmptyPanel title="No verified teams available" detail="The directory will populate when approved 2026/27 match records are available."/>}
            <label className="team-search-label">SEARCH TEAMS<input aria-label="Search teams" type="search" maxLength={100} value={teamSearch} onChange={event => setTeamSearch(event.target.value)} placeholder="Search by club name" className="team-search-input" /></label>{teamAnalytics.length > 0 && <p className="data-note" role="status" aria-live="polite" aria-atomic="true">{filteredTeams.length} of {teamAnalytics.length} teams shown.</p>}{teamAnalytics.length > 0 && (filteredTeams.length > 0 ? <div className="standings-wrap"><table className="standings-table"><thead><tr><th>TEAM</th><th>MATCHES</th><th>HOME · AWAY</th><th>GOALS FOR</th><th>GOALS AGAINST</th><th>GOALS / MATCH</th></tr></thead><tbody>{filteredTeams.map(team => <tr key={team.teamId}><td><strong>{team.teamName}</strong></td><td>{team.played}</td><td>{team.homePlayed} · {team.awayPlayed}</td><td>{team.goalsFor}</td><td>{team.goalsAgainst}</td><td>{team.goalsForPerMatch.toFixed(2)}</td></tr>)}</tbody></table></div> : <EmptyPanel title="No matching teams" detail="Try another club name or clear the search field."/>)}
            <p className="data-note">Directory entries are derived from season match data; no player scouting profiles are included.</p>
            </section> : active === "Team analytics" ? <section className="panel full-panel">
            <div className="panel-header"><div><div className="panel-kicker">2026/27 TEAM PERFORMANCE</div><h2>Team analytics</h2><p>Completed-match goals and available expected-goals data, with home and away splits.</p></div><span className="count-pill">{teamAnalytics.length} TEAMS</span></div>
            {teamAnalyticsLoading && <div className="empty-panel"><p className="empty-copy">Calculating team statistics…</p></div>}
            {teamAnalyticsError && <div className="status-alert status-alert-error">{teamAnalyticsError}</div>}
            {!teamAnalyticsLoading && !teamAnalyticsError && teamAnalytics.length === 0 && <EmptyPanel title="No team statistics available" detail="Team analytics will appear when completed match scores and team-level statistics are available."/>}
            <label className="team-search-label">SELECT LEAGUE<select aria-label="Select league for team statistics" className="team-search-input" value={selectedCompetition} onChange={event => setSelectedCompetition(event.target.value)}><option value="All approved competitions">All 11 competitions</option>{competitions.map(competition => <option key={competition} value={competition}>{competition}</option>)}</select></label>{leagueGoalTotals && <div className="stat-grid analytics-league-totals"><article className="stat-card"><div className="stat-top"><span>LEAGUE HOME GOALS</span></div><div className="stat-value">{leagueGoalTotals.homeGoals.toLocaleString()}</div><div className="stat-foot">{leagueGoalTotals.averageHomeGoals.toFixed(2)} per completed match</div></article><article className="stat-card"><div className="stat-top"><span>LEAGUE AWAY GOALS</span></div><div className="stat-value">{leagueGoalTotals.awayGoals.toLocaleString()}</div><div className="stat-foot">{leagueGoalTotals.averageAwayGoals.toFixed(2)} per completed match</div></article><article className="stat-card"><div className="stat-top"><span>TOTAL LEAGUE GOALS</span></div><div className="stat-value">{leagueGoalTotals.totalGoals.toLocaleString()}</div><div className="stat-foot">{leagueGoalTotals.completedMatches.toLocaleString()} completed matches</div></article></div>}<label className="team-search-label">FILTER BY TEAM<input aria-label="Filter team analytics" type="search" value={teamSearch} onChange={event => setTeamSearch(event.target.value)} placeholder="Type a club name" className="team-search-input" /></label>{teamAnalytics.length > 0 && (filteredTeams.length > 0 ? <div className="standings-wrap"><table className="standings-table"><thead><tr><th>#</th><th>TEAM</th><th>P</th><th>GF</th><th>GA</th><th>HOME GF</th><th>HOME GA</th><th>AWAY GF</th><th>AWAY GA</th><th>TOTAL xG</th><th>xG/Match</th><th>HOME xG</th><th>AWAY xG</th></tr></thead><tbody>{filteredTeams.map((team,index)=><tr key={team.teamId}><td>{index+1}</td><td><strong>{team.teamName}</strong></td><td>{team.played}</td><td>{team.goalsFor}</td><td>{team.goalsAgainst}</td><td>{team.homeGoalsFor}</td><td>{team.homeGoalsAgainst}</td><td>{team.awayGoalsFor}</td><td>{team.awayGoalsAgainst}</td><td>{team.xgMatches ? team.xgTotal.toFixed(2) : "—"}</td><td>{team.xgPerMatch === null ? "—" : team.xgPerMatch.toFixed(2)}</td><td>{team.homeXgPerMatch === null ? "—" : team.homeXgPerMatch.toFixed(2)}</td><td>{team.awayXgPerMatch === null ? "—" : team.awayXgPerMatch.toFixed(2)}</td></tr>)}</tbody></table></div> : <EmptyPanel title="No matching teams" detail="Try another club name or clear the search field."/>)}
            <p className="data-note">Home/away goals for and against use completed scores. xG totals and averages use available full-match team statistics only; a dash means unavailable, not zero. “All 11 competitions” combines the approved competitions for 2026/27.</p>
          </section> : active === "Statistics calculator" ? <section className="panel full-panel">
            <div className="panel-header"><div><div className="panel-kicker">DESCRIPTIVE TEAM MODEL</div><h2>Football statistics calculator</h2><p>Load a team’s completed-match totals or enter your own figures to calculate descriptive scoring and xG averages.</p></div><span className="count-pill">NO OUTCOME FORECASTS</span></div>
            <label className="calculator-field calculator-team-picker">LOAD REAL TEAM TOTALS<select className="team-search-input" value={calculatorTeamId} onChange={event => { const team = teamAnalytics.find(item => item.teamId === event.target.value); setCalculatorTeamId(event.target.value); if (team) { setCalculatorMatches(String(team.played)); setCalculatorGoalsFor(String(team.goalsFor)); setCalculatorGoalsAgainst(String(team.goalsAgainst)); setCalculatorXg(team.xgMatches > 0 ? String(team.xgTotal) : ""); } }}><option value="">Manual entry</option>{teamAnalytics.map(team => <option key={team.teamId} value={team.teamId}>{team.teamName}</option>)}</select></label>
            {teamAnalyticsLoading && <p className="data-note" role="status">Loading team totals…</p>}
            {teamAnalyticsError && <div className="status-alert status-alert-error" role="status">{teamAnalyticsError}</div>}
            <div className="calculator-grid">
              <label className="calculator-field">MATCHES PLAYED<input className="team-search-input" type="number" min="1" max="1000" step="1" inputMode="numeric" value={calculatorMatches} onChange={event => setCalculatorMatches(event.target.value)} /></label>
              <label className="calculator-field">GOALS SCORED<input className="team-search-input" type="number" min="0" max="10000" step="1" inputMode="decimal" value={calculatorGoalsFor} onChange={event => setCalculatorGoalsFor(event.target.value)} /></label>
              <label className="calculator-field">GOALS CONCEDED<input className="team-search-input" type="number" min="0" max="10000" step="1" inputMode="decimal" value={calculatorGoalsAgainst} onChange={event => setCalculatorGoalsAgainst(event.target.value)} /></label>
              <label className="calculator-field">TOTAL xG (OPTIONAL)<input className="team-search-input" type="number" min="0" max="100000" step="0.01" inputMode="decimal" value={calculatorXg} onChange={event => setCalculatorXg(event.target.value)} /></label>
            </div>
            {(() => {
              const played = Number(calculatorMatches);
              const scored = Number(calculatorGoalsFor);
              const conceded = Number(calculatorGoalsAgainst);
              const xg = Number(calculatorXg);
              const valid = calculatorMatches.trim() !== "" && calculatorGoalsFor.trim() !== "" && calculatorGoalsAgainst.trim() !== "" && Number.isInteger(played) && played > 0 && played <= 1000 && Number.isFinite(scored) && scored >= 0 && Number.isFinite(conceded) && conceded >= 0 && (calculatorXg.trim() === "" || (Number.isFinite(xg) && xg >= 0));
              return valid ? <><div className="stat-grid calculator-results">
                <article className="stat-card"><div className="stat-top"><span>GOALS PER MATCH</span></div><div className="stat-value">{(scored / played).toFixed(2)}</div></article>
                <article className="stat-card"><div className="stat-top"><span>CONCEDED PER MATCH</span></div><div className="stat-value">{(conceded / played).toFixed(2)}</div></article>
                <article className="stat-card"><div className="stat-top"><span>GOAL DIFFERENCE</span></div><div className="stat-value">{(scored - conceded) > 0 ? "+" : ""}{(scored - conceded).toFixed(0)}</div></article>
                <article className="stat-card"><div className="stat-top"><span>xG PER MATCH</span></div><div className="stat-value">{calculatorXg.trim() === "" ? "—" : (xg / played).toFixed(2)}</div></article>
              </div><p className="data-note">These are descriptive averages from the totals you enter, not predictions of future matches.</p></> : <div className="status-alert status-alert-error" role="alert">Enter a positive whole number of matches and valid non-negative totals to calculate statistics.</div>;
            })()}
            <button className="secondary-button" onClick={() => {setCalculatorMatches("10");setCalculatorGoalsFor("15");setCalculatorGoalsAgainst("12");setCalculatorXg("14.2");}}>Reset calculator</button>
          </section> : active === "Competitions" ? <section className="panel full-panel"><div className="panel-header"><div><div className="panel-kicker">2026/27 LEAGUE TABLE</div><h2>{selectedCompetition === "All approved competitions" ? "Premier League" : selectedCompetition}</h2><p>Calculated from completed, verified match scores. Three points for a win.</p><label className="team-search-label">SELECT COMPETITION<select className="team-search-input" value={selectedCompetition === "All approved competitions" ? "Premier League" : selectedCompetition} onChange={event => setSelectedCompetition(event.target.value)}>{competitions.map(competition => <option key={competition} value={competition}>{competition}</option>)}</select></label></div><span className="count-pill">{standings.length} TEAMS</span></div>
            {standingsLoading && <div className="empty-panel"><p className="empty-copy">Calculating standings…</p></div>}
            {standingsError && <div className="status-alert status-alert-error">{standingsError}</div>}
            {!standingsLoading && !standingsError && standings.length === 0 && <EmptyPanel title="No completed results yet" detail="The table will populate when completed 2026/27 match scores are available for this competition."/>}
            {standings.length > 0 && <div className="standings-wrap"><table className="standings-table"><thead><tr><th>#</th><th>TEAM</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>HOME GF</th><th>HOME GA</th><th>AWAY GF</th><th>AWAY GA</th><th>GD</th><th>PTS</th></tr></thead><tbody>{standings.map((team,index)=><tr key={team.teamId}><td>{index+1}</td><td><strong>{team.teamName}</strong></td><td>{team.played}</td><td>{team.won}</td><td>{team.drawn}</td><td>{team.lost}</td><td>{team.goalsFor}</td><td>{team.goalsAgainst}</td><td>{team.homeGoalsFor}</td><td>{team.homeGoalsAgainst}</td><td>{team.awayGoalsFor}</td><td>{team.awayGoalsAgainst}</td><td>{team.goalDifference > 0 ? "+" : ""}{team.goalDifference}</td><td><strong>{team.points}</strong></td></tr>)}</tbody></table></div>}
          </section> : active === "Data quality" ? <section className="panel full-panel">
            <div className="panel-header"><div><div className="panel-kicker">SEASON DATA MONITORING</div><h2>Data quality</h2><p>Live dashboard indicators from the approved 2026/27 summary endpoint.</p></div><span className="count-pill">{summary ? "SUMMARY AVAILABLE" : "AWAITING DATA"}</span></div>
            <div className="stat-grid">
            <article className="stat-card"><div className="stat-top"><span>ALL MATCH RECORDS</span><Activity size={16}/></div><div className="stat-value">{summary?.matches.toLocaleString() ?? "—"}</div><div className="stat-foot"><span className="muted-status">Summary-reported records</span></div></article>
            <article className="stat-card"><div className="stat-top"><span>COMPLETED</span><ShieldCheck size={16}/></div><div className="stat-value">{summary?.completedMatches.toLocaleString() ?? "—"}</div><div className="stat-foot"><span className="muted-status">Completed match records</span></div></article>
            <article className="stat-card"><div className="stat-top"><span>UPCOMING</span><CalendarDays size={16}/></div><div className="stat-value">{summary?.upcomingFixtures.toLocaleString() ?? "—"}</div><div className="stat-foot"><span className="muted-status">Scheduled fixtures</span></div></article>
            <article className="stat-card"><div className="stat-top"><span>LIVE</span><Activity size={16}/></div><div className="stat-value">{summary?.liveMatches.toLocaleString() ?? "—"}</div><div className="stat-foot"><span className="muted-status">Currently marked live</span></div></article>
            </div>
            <div className="health-row"><div><span className="health-label">Summary endpoint</span><strong>{summaryError || (summary ? "Successfully returned dashboard summary" : "Not yet confirmed")}</strong></div><span className="health-badge">{summary ? "AVAILABLE" : "UNKNOWN"}</span></div>
            <div className="health-row"><div><span className="health-label">Latest recorded update</span><strong>{summary?.lastUpdatedAt ? new Date(summary.lastUpdatedAt).toLocaleString() : "Timestamp unavailable"}</strong></div><span className="health-badge">{summary?.lastUpdatedAt ? "TIMESTAMPED" : "UNKNOWN"}</span></div>
            <div className="health-row"><div><span className="health-label">Season scope</span><strong>{summary?.season || "2026/27 configured"}</strong></div><span className="health-badge">RESTRICTED</span></div>
            <p className="data-note">These indicators report only fields supplied by the dashboard summary. Provider freshness, missing-table coverage and per-competition reconciliation still require dedicated validation; unavailable values are not treated as zero.</p>
            </section> : <section className="panel full-panel"><div className="panel-header"><div><div className="panel-kicker">FOOTYEDGE MODULE</div><h2>{active}</h2><p>{descriptions[active] || "Workspace configuration and access controls."}</p></div><span className="count-pill">2026/27 ONLY</span></div><EmptyPanel title={"Module awaiting verified data"} detail={"This module will populate when the approved 2026/27 PitchAPI data has been imported, validated and stored. No placeholder statistics are being fabricated."}/></section>}

          <footer className="footer-note"><span>FOOTYEDGE <b>·</b> PRIVATE ANALYTICS</span><span><LockKeyhole size={12}/> ACCESS RESTRICTED <b>·</b> DATA SCOPE: 2026/27</span></footer>
        </div>
      </main>
    </div>
  );
}
