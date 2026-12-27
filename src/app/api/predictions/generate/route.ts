import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Forecast generation is disabled in this football-statistics workspace.
 * This endpoint intentionally performs no Appwrite reads or writes.
 */
export async function POST() {
  return NextResponse.json(
    { ok: false, error: "Match forecasting is not available in this workspace." },
    { status: 410, headers: { "Cache-Control": "private, no-store" } }
  );
}
