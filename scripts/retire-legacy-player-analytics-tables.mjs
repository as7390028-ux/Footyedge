import { Client, TablesDB, Query } from "node-appwrite";

const endpoint=process.env.APPWRITE_ENDPOINT||"https://sgp.cloud.appwrite.io/v1";
const projectId=process.env.APPWRITE_PROJECT_ID||"6b24fef5000f5d237cd9";
const databaseId=process.env.APPWRITE_DATABASE_ID||"football_lab";
const apiKey=process.env.APPWRITE_API_KEY;
const auditOnly=process.env.AUDIT_ONLY!=="false";
const confirmed=process.env.CONFIRM_DELETE_LEGACY_PLAYER_TABLES==="true";
const backupConfirmed=process.env.CONFIRM_BACKUP_COMPLETED==="true";
const retiredTables=[
  "player_match_stats",
  "player_season_stats",
  "player_physical_stats",
  "player_heatmap_cells",
  "player_action_stats",
  "players"
];

if(!apiKey) throw new Error("Missing APPWRITE_API_KEY.");
if(!auditOnly&&(!confirmed||!backupConfirmed)){
  throw new Error("Deletion blocked. Require CONFIRM_DELETE_LEGACY_PLAYER_TABLES=true and CONFIRM_BACKUP_COMPLETED=true after verifying a full database export.");
}
const client=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db=new TablesDB(client);
const listing=await db.listTables({databaseId,queries:[Query.limit(100)]});
const existing=new Set((listing.tables||[]).map(table=>table.$id));
const found=retiredTables.filter(id=>existing.has(id));
const missing=retiredTables.filter(id=>!existing.has(id));
console.log(JSON.stringify({databaseId,mode:auditOnly?"AUDIT_ONLY":"DELETE_CONFIRMED",found,missing},null,2));
if(auditOnly){
  console.log("Audit only: no tables or rows were changed. Export and verify a backup before running with both deletion confirmations.");
}else{
  for(const tableId of found){
    await db.deleteTable({databaseId,tableId});
    console.log("DELETED_LEGACY_PLAYER_TABLE "+tableId);
  }
  console.log("Legacy player analytics table retirement completed. The minimal players reference table, match_lineups, match_events and shots were not touched.");
}
