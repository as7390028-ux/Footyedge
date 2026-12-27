import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Match forecasting is disabled in this football-statistics workspace.
 * This endpoint intentionally does not read prediction records or query Appwrite.
 */
export async function GET() {
  return NextResponse.json(
    { ok: false, error: "Match forecasting is not available in this workspace." },
    { status: 410, headers: { "Cache-Control": "private, no-store" } }
  );
}
