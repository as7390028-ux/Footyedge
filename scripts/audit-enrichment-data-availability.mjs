import { Client, Query, TablesDB } from "node-appwrite";

const endpoint=String(process.env.APPWRITE_ENDPOINT||"https://sgp.cloud.appwrite.io/v1").trim().replace(/^\\\\+/,"");
const projectId=String(process.env.APPWRITE_PROJECT_ID||"6b24fef5000f5d237cd9").trim().replace(/^\\\\+/,"");
const databaseId=String(process.env.APPWRITE_DATABASE_ID||"").trim().replace(/^\\\\+/,"");
const apiKey=String(process.env.APPWRITE_API_KEY||"").trim().replace(/^\\\\+/,"");
const season="2026/27", pageSize=100;
if(!databaseId||!apiKey) throw new Error("Missing Appwrite credentials.");
const client=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db=new TablesDB(client);
const tables=["match_advanced_metrics","passing_networks","match_period_stats","live_match_snapshots","match_events","match_lineups","shots"];
const matches=[];
let cursor=null;
while(true){
 const q=[Query.equal("season",season),Query.limit(pageSize)];
 if(cursor) q.push(Query.cursorAfter(cursor));
 const page=await db.listRows({databaseId,tableId:"matches",queries:q});
 matches.push(...(page.rows||[]));
 if((page.rows||[]).length<pageSize){break;}
 cursor=page.rows.at(-1)?.$id;if(!cursor)throw new Error("Missing matches cursor");
}
const finishedStatus=new Set(["finished","match finished","played","ft","full time","after extra time","after penalties"]);
const norm=v=>String(v??"").normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const finished=matches.filter(m=>finishedStatus.has(norm(m.status)));
const competitionByMatch=new Map();\nconst finishedMatchKeys=new Set();\nfor(const m of matches){\n const comp=String(m.competitionKey??m.competition??"unknown");\n for(const key of [m.providerId,m.$id,m.id]) if(key!==undefined&&key!==null&&String(key)) competitionByMatch.set(String(key),comp);\n if(finishedStatus.has(norm(m.status))) for(const key of [m.providerId,m.$id,m.id]) if(key!==undefined&&key!==null&&String(key)) finishedMatchKeys.add(String(key));\n}
const parse=v=>{if(v&&typeof v==="object")return v;if(typeof v==="string"){try{return JSON.parse(v)}catch{}}return null};
const report={status:"success",mode:"read-only",season,matchesRead:matches.length,finishedMatches:finished.length,finishedStatusCounts:[...matches.reduce((map,m)=>{const key=norm(m.status)||"(blank)";map.set(key,(map.get(key)||0)+1);return map;},new Map())].map(([status,count])=>({status,count})),tables:{}};
for(const tableId of tables){
 const cols=await db.listColumns({databaseId,tableId,queries:[Query.limit(100)]});
 const hasSeason=(cols.columns||[]).some(c=>c.key==="season");
 if(!hasSeason){report.tables[tableId]={error:"No season column; skipped safely",columns:(cols.columns||[]).map(c=>c.key)};continue;}
 const rows=[];let after=null;
 while(true){
  const q=[Query.equal("season",season),Query.limit(pageSize)];
  if(after)q.push(Query.cursorAfter(after));
  const page=await db.listRows({databaseId,tableId,queries:q});
  rows.push(...(page.rows||[]));
  if((page.rows||[]).length<pageSize){break;}
  after=page.rows.at(-1)?.$id;if(!after)throw new Error("Missing cursor for "+tableId);
 }
 const keyCounts=new Map(), competitionCounts=new Map();
 let malformed=0,empty=0,nonEmptyPayload=0,withNodes=0,withEdges=0,withMetrics=0,withEvents=0,withMatchLink=0,finishedLinked=0;
 for(const row of rows){
  const matchId=String(row.matchId??row.providerMatchId??row.entityId??"");
  if(matchId)withMatchLink++;
  const comp=competitionByMatch.get(matchId)||String(row.competitionKey??"unknown");
  const c=competitionCounts.get(comp)||{rows:0,finishedLinked:0};
  c.rows++;if(finishedStatus.has(norm(row.matchStatus??""))||finishedMatchKeys.has(matchId)){c.finishedLinked++;finishedLinked++;}
  competitionCounts.set(comp,c);
  let obj=null;
  for(const field of ["metrics","payload","eventsState","scoreState","nodes","edges","lineup","data"]){
   if(row[field]!==undefined&&row[field]!==null&&row[field]!==""){
    const parsed=parse(row[field]);if(parsed&&typeof parsed==="object"){obj=parsed;nonEmptyPayload++;break;}
   }
  }
  if(row.metrics!==undefined){const m=parse(row.metrics);if(!m)malformed++;else if(!Object.keys(m).length)empty++;}
  if(Array.isArray(parse(row.nodes))&&parse(row.nodes).length)withNodes++;
  if(Array.isArray(parse(row.edges))&&parse(row.edges).length)withEdges++;
  if(row.metrics!==undefined&&parse(row.metrics)&&Object.keys(parse(row.metrics)).length)withMetrics++;
  if(Array.isArray(parse(row.eventsState))&&parse(row.eventsState).length)withEvents++;
  const candidates=[row.metrics,row.payload,row.eventsState,row.lineup,row.nodes,row.edges];
  for(const candidate of candidates){const v=parse(candidate);if(v&&typeof v==="object"&&!Array.isArray(v)){for(const k of Object.keys(v))keyCounts.set(k,(keyCounts.get(k)||0)+1);}}
 }
 report.tables[tableId]={
  rows:rows.length,columns:(cols.columns||[]).map(c=>c.key),rowsWithMatchLink:withMatchLink,
  rowsLinkedToFinishedMatches:finishedLinked,nonEmptyStructuredPayloads:nonEmptyPayload,
  malformedMetrics:malformed,emptyMetrics:empty,rowsWithNonEmptyMetrics:withMetrics,
  rowsWithNodes:withNodes,rowsWithEdges:withEdges,rowsWithEvents:withEvents,
  topPayloadKeys:[...keyCounts].sort((a,b)=>b[1]-a[1]).slice(0,60).map(([key,count])=>({key,count})),
  byCompetition:[...competitionCounts].sort((a,b)=>a[0].localeCompare(b[0])).map(([competition,v])=>({competition,...v}))
 };
 console.log("ENRICHMENT_TABLE_AUDIT "+JSON.stringify({table:tableId,...report.tables[tableId]}));
}
console.log("ENRICHMENT_DATA_AVAILABILITY_REPORT "+JSON.stringify(report,null,2));
if(process.env.GITHUB_STEP_SUMMARY){
 const lines=["# Footyedge — Enrichment Data Availability Audit","","- Mode: READ ONLY — Appwrite listRows/listColumns only; no PitchAPI requests or database writes","- Season: "+season,"- Finished matches: "+finished.length,"","| Table | Rows | Finished-linked | Non-empty metrics | Nodes | Edges | Events | Malformed metrics |","|---|---:|---:|---:|---:|---:|---:|---:|"];
 for(const [name,v] of Object.entries(report.tables))lines.push("| "+name+" | "+(v.rows??"—")+" | "+(v.rowsLinkedToFinishedMatches??"—")+" | "+(v.rowsWithNonEmptyMetrics??"—")+" | "+(v.rowsWithNodes??"—")+" | "+(v.rowsWithEdges??"—")+" | "+(v.rowsWithEvents??"—")+" | "+(v.malformedMetrics??"—")+" |");
 const {appendFileSync}=await import("node:fs");appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join("\\n")+"\\n");
}
