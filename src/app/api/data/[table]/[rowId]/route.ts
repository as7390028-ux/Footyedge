import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_ONLY_TABLES, canWrite, getAuthenticatedMember, getTablesDB,
  resolveTableId, validateRecordScope, auditData
} from "@/lib/appwrite/tablesdb";
import { isQuarantinedMatchId } from "@/lib/competitions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const recordSchema = z.record(z.string(), z.unknown());

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { ok: false, error: message },
    { status, headers: { "Cache-Control": "private, no-store" } }
  );
}

async function routeTarget(params: Promise<{ table: string; rowId: string }>) {
  const { table, rowId } = await params;
  const tableId = resolveTableId(table);
  return tableId ? { table, tableId, rowId } : null;
}

export async function GET(_request: NextRequest, context: { params: Promise<{ table: string; rowId: string }> }) {
  const member = await getAuthenticatedMember();
  if (!member) return jsonError("Authentication and approved membership are required.", 401);
  const target = await routeTarget(context.params);
  if (!target) return jsonError("Unknown data table.", 404);
  if (ADMIN_ONLY_TABLES.has(target.table) && !canWrite(member.role)) {
    return jsonError("This data table is restricted to administrators.", 403);
  }

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const row = await tablesDB.getRow({ databaseId, tableId: target.tableId, rowId: target.rowId });
    const applicationFields = Object.fromEntries(
      Object.entries(row).filter(([key]) => !key.startsWith("$"))
    );
    validateRecordScope(target.table, applicationFields);
    if (row.competitionKey === "super-lig" || row.competitionKey === "saudi-pro-league") {
      return jsonError("This competition is temporarily quarantined pending official 2026/27 fixture reconciliation.", 423);
    }
    const relatedMatchId = typeof row.providerId === "string" ? row.providerId :
      typeof row.matchId === "string" ? row.matchId :
      row.entityType === "match-endpoint" && typeof row.entityId === "string" ? row.entityId : null;
    if (relatedMatchId && isQuarantinedMatchId(relatedMatchId)) {
      return jsonError("This provider match is explicitly excluded from production data.", 423);
    }
    return NextResponse.json(
      { ok: true, row },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("Data record read request failed.", error);
    return jsonError("Record not found or unavailable.", 404);
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ table: string; rowId: string }> }) {
  const member = await getAuthenticatedMember();
  if (!member) return jsonError("Authentication and approved membership are required.", 401);
  if (!canWrite(member.role)) return jsonError("Only the owner or administrator can update records.", 403);

  const target = await routeTarget(context.params);
  if (!target) return jsonError("Unknown data table.", 404);

  try {
    const raw = await request.text();
    if (raw.length > 64 * 1024) return jsonError("Request body exceeds the 64 KB limit.", 413);
    const parsed = recordSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || Object.keys(parsed.data).length === 0) {
      return jsonError("Request body must be a non-empty JSON record.", 400);
    }

    const { tablesDB, databaseId } = getTablesDB();
    const existing = await tablesDB.getRow({
      databaseId, tableId: target.tableId, rowId: target.rowId
    });
    const merged = { ...existing, ...parsed.data };
    const applicationFields = Object.fromEntries(
      Object.entries(merged).filter(([key]) => !key.startsWith("$"))
    );
    validateRecordScope(target.table, applicationFields);

    const row = await tablesDB.updateRow({
      databaseId, tableId: target.tableId, rowId: target.rowId, data: parsed.data
    });
    auditData("update", target.table, row.$id, member);
    return NextResponse.json(
      { ok: true, row },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("Data record update request failed.", error);
    return jsonError("Unable to update the record. Check the submitted data and try again.", 400);
  }
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ table: string; rowId: string }> }) {
  const member = await getAuthenticatedMember();
  if (!member) return jsonError("Authentication and approved membership are required.", 401);
  if (member.role !== "owner") return jsonError("Only the platform owner can delete records.", 403);

  const target = await routeTarget(context.params);
  if (!target) return jsonError("Unknown data table.", 404);

  try {
    const { tablesDB, databaseId } = getTablesDB();
    await tablesDB.deleteRow({ databaseId, tableId: target.tableId, rowId: target.rowId });
    auditData("delete", target.table, target.rowId, member);
    return NextResponse.json(
      { ok: true, deleted: target.rowId },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("Data record delete request failed.", error);
    return jsonError("Record not found or could not be deleted.", 404);
  }
}
