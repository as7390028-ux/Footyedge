import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_ONLY_TABLES, buildListQueries, canWrite, getAuthenticatedMember,
  getTablesDB, ID, resolveTableId, validateRecordScope, auditData
} from "@/lib/appwrite/tablesdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const recordSchema = z.record(z.string(), z.unknown());

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { ok: false, error: message },
    { status, headers: { "Cache-Control": "private, no-store" } }
  );
}

async function routeTable(params: Promise<{ table: string }>) {
  const { table } = await params;
  const tableId = resolveTableId(table);
  return tableId ? { table, tableId } : null;
}

export async function GET(request: NextRequest, context: { params: Promise<{ table: string }> }) {
  const member = await getAuthenticatedMember();
  if (!member) return jsonError("Authentication and approved membership are required.", 401);

  const target = await routeTable(context.params);
  if (!target) return jsonError("Unknown data table.", 404);
  if (ADMIN_ONLY_TABLES.has(target.table) && !canWrite(member.role)) {
    return jsonError("This data table is restricted to administrators.", 403);
  }

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const queries = buildListQueries(target.table, request.nextUrl.searchParams);
    const result = await tablesDB.listRows({ databaseId, tableId: target.tableId, queries });
    return NextResponse.json(
      { ok: true, rows: result.rows, total: result.total },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("Data table list request failed.", error);
    return jsonError("Unable to read records. Please try again.", 500);
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ table: string }> }) {
  const member = await getAuthenticatedMember();
  if (!member) return jsonError("Authentication and approved membership are required.", 401);
  if (!canWrite(member.role)) return jsonError("Only the owner or administrator can create records.", 403);

  const target = await routeTable(context.params);
  if (!target) return jsonError("Unknown data table.", 404);

  try {
    const raw = await request.text();
    if (raw.length > 64 * 1024) return jsonError("Request body exceeds the 64 KB limit.", 413);
    const parsed = recordSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return jsonError("Request body must be a JSON record.", 400);
    validateRecordScope(target.table, parsed.data);

    const { tablesDB, databaseId } = getTablesDB();
    const row = await tablesDB.createRow({
      databaseId,
      tableId: target.tableId,
      rowId: ID.unique(),
      data: parsed.data
    });
    auditData("create", target.table, row.$id, member);
    return NextResponse.json(
      { ok: true, row },
      { status: 201, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("Data table create request failed.", error);
    return jsonError("Unable to create the record. Check the submitted data and try again.", 400);
  }
}
