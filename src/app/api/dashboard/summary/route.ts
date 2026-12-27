import { NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { ALLOWED_COMPETITIONS, ACTIVE_SEASON, isQuarantinedMatchId } from "@/lib/competitions";
import { getAuthenticatedMember, getTablesDB, resolveTableId } from "@/lib/appwrite/tablesdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type MatchRow = {
  $id: string;
  providerId?: string;
  season?: string;
  competitionKey?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  kickoffAt?: string;
  status?: string;
  $updatedAt?: string;
};

const normalizeStatus = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");
const LIVE_STATUSES = new Set(["live", "inplay", "1h", "2h", "ht", "halftime", "extratime", "penalties"]);
const UPCOMING_STATUSES = new Set(["scheduled", "upcoming", "notstarted", "ns", "fixture", "timed", "tbd", "pending"]);
const FINISHED_STATUSES = new Set(["finished", "played", "matchfinished", "fulltime", "ft", "completed", "aet", "afterextratime", "pen", "afterpenalties"]);

export async function GET() {
  const member = await getAuthenticatedMember();
  if (!member) return NextResponse.json({ ok: false, error: "Authentication and approved membership are required." }, { status: 401 });

  const matchesTableId = resolveTableId("matches");
  const predictionsTableId = resolveTableId("prediction_runs");
  if (!matchesTableId || !predictionsTableId) {
    return NextResponse.json({ ok: false, error: "Dashboard tables are not configured." }, { status: 500 });
  }

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const teamIds = new Set<string>();
    const matchIds = new Set<string>();
    const uniqueMatches = new Map<string, MatchRow>();
    const summary = {
      season: ACTIVE_SEASON,
      competitions: ALLOWED_COMPETITIONS.length,
      matches: 0,
      liveMatches: 0,
      upcomingFixtures: 0,
      completedMatches: 0,
      teams: 0,
      predictions: 0,
      lastUpdatedAt: null as string | null
    };

    for (const competition of ALLOWED_COMPETITIONS) {
      let cursor: string | undefined;
      while (true) {
        const queries = [
          Query.equal("season", ACTIVE_SEASON),
          Query.equal("competitionKey", competition.key),
          Query.limit(100),
          ...(cursor ? [Query.cursorAfter(cursor)] : [])
        ];
        const page = await tablesDB.listRows({ databaseId, tableId: matchesTableId, queries });
        const rows = (page.rows || []) as unknown as MatchRow[];
        for (const row of rows) {
          if (row.season !== ACTIVE_SEASON || row.competitionKey !== competition.key) continue;
          if (row.providerId && isQuarantinedMatchId(row.providerId)) continue;
          const identity = row.providerId || row.$id;
          const previous = uniqueMatches.get(identity);
          const updatedAt = Date.parse(row.$updatedAt || "");
          const previousUpdatedAt = Date.parse(previous?.$updatedAt || "");
          if (!previous ||
              (Number.isFinite(updatedAt) && (!Number.isFinite(previousUpdatedAt) || updatedAt > previousUpdatedAt)) ||
              (updatedAt === previousUpdatedAt && row.$id.localeCompare(previous.$id) > 0)) {
            uniqueMatches.set(identity, row);
          }
        }
        if (rows.length < 100) break;
        cursor = rows[rows.length - 1]?.$id;
        if (!cursor) throw new Error("Match pagination stopped because the last row had no ID.");
      }
    }

    for (const row of uniqueMatches.values()) {
      summary.matches += 1;
      if (row.providerId) matchIds.add(row.providerId);
      const status = normalizeStatus(row.status);
      if (LIVE_STATUSES.has(status)) summary.liveMatches += 1;
      if (UPCOMING_STATUSES.has(status) && row.kickoffAt && Date.parse(row.kickoffAt) > Date.now()) summary.upcomingFixtures += 1;
      if (FINISHED_STATUSES.has(status)) summary.completedMatches += 1;
      if (row.homeTeamId) teamIds.add(row.homeTeamId);
      if (row.awayTeamId) teamIds.add(row.awayTeamId);
      if (row.$updatedAt && (!summary.lastUpdatedAt || Date.parse(row.$updatedAt) > Date.parse(summary.lastUpdatedAt))) {
        summary.lastUpdatedAt = row.$updatedAt;
      }
    }

    summary.teams = teamIds.size;

    const activeMatchIds = [...matchIds];
    for (let index = 0; index < activeMatchIds.length; index += 100) {
      const batchIds = activeMatchIds.slice(index, index + 100);
      let predictionCursor: string | undefined;
      while (true) {
        const queries = [
          Query.equal("matchId", batchIds),
          Query.limit(100),
          ...(predictionCursor ? [Query.cursorAfter(predictionCursor)] : [])
        ];
        const page = await tablesDB.listRows({ databaseId, tableId: predictionsTableId, queries });
        const rows = page.rows || [];
        summary.predictions += rows.length;
        if (rows.length < 100) break;
        predictionCursor = rows[rows.length - 1]?.$id;
        if (!predictionCursor) throw new Error("Prediction pagination stopped because the last row had no ID.");
      }
    }

    return NextResponse.json({ ok: true, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load dashboard summary.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
