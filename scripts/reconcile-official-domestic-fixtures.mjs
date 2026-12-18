import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = (process.env.PITCHAPI_BASE_URL || "https://api.pitchapi.dev/v1").replace(/\/+$/, "");
const KEY = process.env.PITCHAPI_API_KEY;
const TFF_URL = "https://www.tff.org/Default.aspx?hafta=22&pageId=198";
const SPL_PDF = "https://images.spl.com.sa/image/private/fl_attachment/prd/m54jmnwpd2embhoz8bvb.pdf";
const SEASON = "2026/2027";
const TARGETS = [
  { key: "super-lig", aliases: ["super lig", "trendyol super lig", "super lig"] , countries: ["tur", "turkiye", "turkey"] },
  { key: "saudi-pro-league", aliases: ["saudi pro league"], countries: ["ksa", "sau", "saudi arabia"] }
];
let requests = 0;

const norm = value => String(value ?? "").normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/\b(a s|as|fc|sc|club|football club)\b/g, " ")
  .replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();

const aliases = new Map([
  ["galatasaray", "galatasaray"], ["galatasaray a s", "galatasaray"],
  ["caykur rizespor", "caykur rizespor"], ["caykur rizespor a s", "caykur rizespor"], ["rizespor", "caykur rizespor"],
  ["gaziantep futbol kulubu", "gaziantep"], ["gaziantep futbol kulubu a s", "gaziantep"], ["gaziantep fk", "gaziantep"],
  ["istanbul basaksehir", "istanbul basaksehir"], ["istanbul basaksehir fk", "istanbul basaksehir"], ["basaksehir", "istanbul basaksehir"],
  ["genclerbirligi", "genclerbirligi"], ["goztepe", "goztepe"], ["konyaspor", "konyaspor"], ["t mosan konyaspor", "konyaspor"],
  ["corendon alanyaspor", "alanyaspor"], ["alanyaspor", "alanyaspor"],
  ["arca corum fk", "corum"], ["corum", "corum"],
  ["amed sportif faaliyetler", "amed"], ["amed spor", "amed"], ["amed", "amed"],
  ["erzurumspor fk", "erzurumspor"], ["erzurumspor", "erzurumspor"],
  ["kasimpasa", "kasimpasa"], ["kasimpasa a s", "kasimpasa"],
  ["fenerbahce", "fenerbahce"], ["fenerbahce a s", "fenerbahce"],
  ["besiktas", "besiktas"], ["besiktas a s", "besiktas"],
  ["eyupspor", "eyupspor"], ["samsunspor", "samsunspor"],
  ["trabzonspor", "trabzonspor"], ["kocaelispor", "kocaelispor"],
  ["al hilal", "al hilal"], ["al nassr", "al nassr"], ["al ahli", "al ahli"],
  ["al ittihad", "al ittihad"], ["al shabab", "al shabab"], ["al taawoun", "al taawoun"],
  ["al ettifaq", "al ettifaq"], ["al fateh", "al fateh"], ["al khaleej", "al khaleej"],
  ["al qadsiah", "al qadsiah"], ["al fayha", "al fayha"], ["al hazem", "al hazem"],
  ["al kholood", "al kholood"], ["al riyadh", "al riyadh"], ["abha", "abha"],
  ["al faisaly", "al faisaly"], ["diriyah", "diriyah"], ["neom", "neom"], ["neom sc", "neom"]
]);
const teamKey = name => aliases.get(norm(name)) || norm(name);

async function getJson(path) {
  requests++;
  const response = await fetch(BASE + path, {
    headers: { "X-API-KEY": KEY, Accept: "application/json" },
    signal: AbortSignal.timeout(25000)
  });
  const body = await response.json();
  if (!response.ok) throw new Error("PitchAPI HTTP " + response.status + " at " + path);
  return body;
}
function getRows(body) {
  const rows = body?.data?.matches ?? body?.data;
  if (!Array.isArray(rows)) throw new Error("Unexpected PitchAPI matches response.");
  return rows;
}
function findTeam(match, side) {
  const team = match?.[side + "_team"] ?? match?.[side + "Team"] ?? {};
  return team.name ?? team.short_name ?? "UNKNOWN";
}
function parseTffHtml(html) {
  const decode = value => value.replace(/<br\\s*\\/?>/gi," ").replace(/<[^>]+>/g," ")
    .replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/&#39;|&apos;/gi,"\'")
    .replace(/&quot;/gi,\'"\').replace(/&#(\\d+);/g,(_,n)=>String.fromCodePoint(Number(n)))
    .replace(/\\s+/g," ").trim();
  const clean = html.replace(/<script\\b[\\s\\S]*?<\\/script>/gi," ").replace(/<style\\b[\\s\\S]*?<\\/style>/gi," ");
  const headingText = decode(clean.slice(0,Math.max(0,clean.search(/<table\\b/i))));
  if (!/Trendyol\\s+S[üu]per\\s+Lig\\s+2026.{0,10}2027\\s+Sezonu\\s+Fikst[üu]r\\s+Listesi/i.test(decode(clean))) {
    throw new Error("TFF response does not identify the 2026/27 Süper Lig fixture list; refusing to parse another season.");
  }
  const turkishTeams = new Set(["galatasaray","caykur rizespor","gaziantep","istanbul basaksehir","genclerbirligi","goztepe","konyaspor","alanyaspor","corum","amed","erzurumspor","kasimpasa","fenerbahce","besiktas","eyupspor","samsunspor","trabzonspor","kocaelispor"]);
  const fixtures = [];
  let week = null;
  for (const row of clean.matchAll(/<tr\\b[^>]*>([\\s\\S]*?)<\\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<t[dh]\\b[^>]*>([\\s\\S]*?)<\\/t[dh]>/gi)].map(cell=>decode(cell[1]));
    const rowText = cells.join(" ");
    const heading = rowText.match(/(?:^|\\b)(\\d{1,2})\\s*\\.?\\s*Hafta\\b/i);
    if (heading) week = Number(heading[1]);
    if (!week) continue;
    const teamCells = cells.map(value=>({value,key:teamKey(value)})).filter(item=>turkishTeams.has(item.key));
    if (teamCells.length < 2) continue;
    const home = teamCells[0].value, away = teamCells[1].value;
    if (teamKey(home)===teamKey(away)) continue;
    fixtures.push({week,home,away,key:teamKey(home)+" -> "+teamKey(away)});
  }
  const unique = new Map();
  for (const fixture of fixtures) unique.set(fixture.key,fixture);
  const result = [...unique.values()];
  if (result.length !== 306) {
    const fallbackText = decode(clean);
    const snippets = (fallbackText.match(/.{0,80}(?:Hafta|GALATASARAY|FENERBAHCE).{0,100}/gi)||[]).slice(0,8);
    throw new Error("TFF parser expected 306 unique official fixtures; parsed "+result.length+" ("+fixtures.length+" raw). Response heading: "+headingText.slice(0,220)+"; snippets: "+JSON.stringify(snippets));
  }
  const weeks = new Set(result.map(f=>f.week));
  if (weeks.size!==34 || [...weeks].some(w=>!Number.isInteger(w)||w<1||w>34)) throw new Error("TFF parser did not recover all 34 matchweeks.");
  return result;
}
function parseSplPdf() {
  const dir = mkdtempSync(join(tmpdir(), "football-lab-spl-"));
  const pdf = join(dir, "spl.pdf"), txt = join(dir, "spl.txt");
  try {
    execFileSync("curl", ["-fsSL", SPL_PDF, "-o", pdf], { stdio: "pipe" });
    execFileSync("pdftotext", ["-layout", pdf, txt], { stdio: "pipe" });
    const lines = readFileSync(txt, "utf8").split(/\r?\n/);
    const fixtures = [];
    for (const line of lines) {
      const m = line.match(/^\s*(\d{2,3})\s+(.+?)\s+[×x]\s+(.+?)\s+\d{1,2}:\d{2}\b/i);
      if (!m) continue;
      const home = m[2].trim(), away = m[3].trim();
      fixtures.push({ number: Number(m[1]), home, away, key: teamKey(home) + " -> " + teamKey(away) });
    }
    const unique = [...new Map(fixtures.map(f => [f.number, f])).values()];
    if (unique.length !== 85) {
      throw new Error("SPL official revised PDF expected 85 fixture rows (81 in MW13-21 plus 4 postponed); parsed " +
        unique.length + ". Refusing partial or malformed source.");
    }
    return unique;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function reconcile(competition, official, providerRows) {
  const groups = new Map();
  for (const row of providerRows) {
    const key = teamKey(findTeam(row, "home")) + " -> " + teamKey(findTeam(row, "away"));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({
      id: String(row.id),
      kickoff: row.time_utc ?? row.kickoff_at ?? row.date ?? null,
      status: row.status ?? null
    });
  }
  const officialKeys = new Set(official.map(f => f.key));
  const missing = official.filter(f => !(groups.get(f.key)?.length));
  const duplicateOfficial = official.filter(f => (groups.get(f.key)?.length ?? 0) > 1)
    .map(f => ({ fixture: f.home + " vs " + f.away, providerCandidates: groups.get(f.key) }));
  const unmatchedProvider = [...groups.entries()].filter(([key]) => !officialKeys.has(key))
    .map(([key, rows]) => ({ pair: key, rows }));
  return {
    competition,
    officialFixturesParsed: official.length,
    providerRows: providerRows.length,
    officialFixturesMissingFromProvider: missing.length,
    officialPairsWithMultipleProviderCandidates: duplicateOfficial.length,
    providerDirectionalPairsNotInOfficialSource: unmatchedProvider.length,
    missing: missing.slice(0, 30),
    duplicateOfficial: duplicateOfficial.slice(0, 50),
    unmatchedProvider: unmatchedProvider.slice(0, 50)
  };
}

async function main() {
  if (!KEY) throw new Error("Missing PITCHAPI_API_KEY.");
  console.log("Official domestic fixture reconciliation — read-only; no Appwrite connection.");
  const [tffResponse, splOfficial] = await Promise.all([
    fetch(TFF_URL, { headers: { "User-Agent": "FootballLab/1.0 official fixture validation", Accept: "text/html" }, signal: AbortSignal.timeout(25000) }),
    Promise.resolve(parseSplPdf())
  ]);
  if (!tffResponse.ok) throw new Error("TFF official fixture page returned HTTP " + tffResponse.status);
  const tffFixtures = parseTffHtml(await tffResponse.text());

  const catalogueBody = await getJson("/leagues");
  const catalogue = catalogueBody?.data?.leagues;
  if (!Array.isArray(catalogue)) throw new Error("Unexpected PitchAPI league catalogue.");
  const mappings = TARGETS.map(target => {
    const candidates = catalogue.filter(item => target.aliases.includes(norm(item.name)) &&
      target.countries.map(norm).includes(norm(item.country_code ?? item.country)));
    if (candidates.length !== 1) throw new Error("PitchAPI league mapping ambiguous/missing for " + target.key);
    const league = candidates[0];
    const seasons = (league.seasons ?? []).map(s => String(typeof s === "string" ? s : s?.name ?? s?.season ?? s?.id));
    if (!seasons.includes(SEASON)) throw new Error("PitchAPI season 2026/27 not verified for " + target.key);
    return { target, league };
  });
  const results = await Promise.all(mappings.map(async ({ target, league }) => {
    const body = await getJson("/leagues/" + encodeURIComponent(league.id) +
      "/matches?season=" + encodeURIComponent(SEASON) + "&status=all");
    return { target, rows: getRows(body) };
  }));
  const turkey = results.find(r => r.target.key === "super-lig");
  const saudi = results.find(r => r.target.key === "saudi-pro-league");
  const report = {
    season: "2026/27",
    sources: { turkey: TFF_URL, saudi: SPL_PDF },
    turkey: reconcile("super-lig", tffFixtures, turkey.rows),
    saudi: reconcile("saudi-pro-league", splOfficial, saudi.rows),
    note: "Saudi official PDF only publishes MW13-21 and four postponed rows; remaining Saudi pairings are intentionally not guessed. Duplicate provider candidates are reported, never auto-deleted."
  };
  console.log("OFFICIAL_DOMESTIC_RECONCILIATION " + JSON.stringify(report, null, 2));
  console.log("PitchAPI requests attempted: " + requests + ". No Appwrite reads or writes.");
  const turkeyBad = report.turkey.officialFixturesMissingFromProvider > 0 ||
    report.turkey.providerPairsWithMultipleProviderCandidates > 0 ||
    report.turkey.providerDirectionalPairsNotInOfficialSource > 0;
  const saudiBad = report.saudi.officialFixturesMissingFromProvider > 0;
  if (turkeyBad || saudiBad) throw new Error("Official-source reconciliation has unresolved rows. No data was changed.");
}
main().catch(error => {
  console.error(error instanceof Error ? error.message : "Official domestic reconciliation failed.");
  console.error("PitchAPI requests attempted: " + requests + ". No Appwrite reads or writes.");
  process.exit(1);
});
