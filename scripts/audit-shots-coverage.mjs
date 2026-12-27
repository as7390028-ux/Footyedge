import { Client, Query, TablesDB } from "node-appwrite";

const endpoint=process.env.APPWRITE_ENDPOINT||"https://sgp.cloud.appwrite.io/v1";
const projectId=process.env.APPWRITE_PROJECT_ID||"6b24fef5000f5d237cd9";
const databaseId=process.env.APPWRITE_DATABASE_ID;
const apiKey=process.env.APPWRITE_API_KEY;
const tableId=process.env.APPWRITE_TABLE_SHOTS||"6b278fa8002bf933cb63";
const season="2026/27";
if(!databaseId||!apiKey)throw new Error("Missing Appwrite credentials.");
const db=new TablesDB(new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey));
const normalize=v=>String(v??"").trim().toLowerCase();
const finished=new Set(["finished","complete","completed","ft","aet","after extra time","pen","penalties","after penalties","match finished","played","full time"]);
async function readAll(table,filters=[]){
 const rows=[];let cursor;
 while(true){
  const queries=[...filters,Query.limit(100),...(cursor?[Query.cursorAfter(cursor)]:[])];
  const page=await db.listRows({databaseId,tableId:table,queries});
  const batch=page.rows||[];rows.push(...batch);
  if(batch.length<100)break;
  cursor=batch.at(-1)?.$id;if(!cursor)throw new Error("Missing pagination cursor for "+table);
 }
 return rows;
}
async function main(){
 const [columns,matches,shots]=await Promise.all([
  db.listColumns({databaseId,tableId,queries:[Query.limit(100)]}),
  readAll("matches",[Query.equal("season",season)]),
  readAll(tableId,[Query.equal("season",season)])
 ]);
 const matchByProvider=new Map(matches.filter(m=>m.providerId).map(m=>[String(m.providerId),m]));
 const matchByDocument=new Map(matches.map(m=>[String(m.$id),m]));
 const fields=["matchId","providerShotId","teamId","playerId","x","y","xg","xgot","outcome","bodyPart","minute","payload"];
 const counts=Object.fromEntries(fields.map(k=>[k,0]));
 const xgValues=[];const xgotValues=[];const matchIds=new Set();const linkedMatches=new Set();const finishedLinks=new Set();const byCompetition=new Map();let invalidXg=0,invalidXgot=0;
 for(const shot of shots){
  for(const key of fields)if(shot[key]!==undefined&&shot[key]!==null&&shot[key]!=="")counts[key]++;
  const id=String(shot.matchId??"");if(id){matchIds.add(id);const m=matchByProvider.get(id)||matchByDocument.get(id);if(m){linkedMatches.add(id);if(finished.has(normalize(m.status)))finishedLinks.add(id);}}
  const comp=String(shot.competitionKey??"unknown");const bucket=byCompetition.get(comp)||{shots:0,linkedMatches:new Set(),finishedMatches:new Set(),withXg:0,withXgot:0};bucket.shots++;
  if(id){const m=matchByProvider.get(id)||matchByDocument.get(id);if(m){bucket.linkedMatches.add(id);if(finished.has(normalize(m.status)))bucket.finishedMatches.add(id);}}
  const xg=shot.xg===null||shot.xg===undefined||shot.xg===""?null:Number(shot.xg);
  if(xg!==null){if(Number.isFinite(xg)&&xg>=0&&xg<=1.5){xgValues.push(xg);bucket.withXg++;}else invalidXg++;}
  const xgot=shot.xgot===null||shot.xgot===undefined||shot.xgot===""?null:Number(shot.xgot);
  if(xgot!==null){if(Number.isFinite(xgot)&&xgot>=0&&xgot<=1.5){xgotValues.push(xgot);bucket.withXgot++;}else invalidXgot++;}
 }
 const summary={status:"success",mode:"read-only",season,tableId,matchesRead:matches.length,finishedMatches:matches.filter(m=>finished.has(normalize(m.status))).length,shotsRead:shots.length,columns:(columns.columns||[]).map(c=>c.key),fieldCoverage:counts,distinctMatchIds:matchIds.size,distinctIdsLinkedToMatches:linkedMatches.size,distinctIdsLinkedToFinishedMatches:finishedLinks.size,shotsWithValidXg:xgValues.length,shotsWithValidXgot:xgotValues.length,invalidXg,invalidXgot,byCompetition:[...byCompetition].map(([competition,b])=>({competition,shots:b.shots,distinctMatches:b.linkedMatches.size,finishedMatches:b.finishedMatches.size,shotsWithXg:b.withXg,shotsWithXgot:b.withXgot}))};
 console.log("SHOTS_COVERAGE_REPORT "+JSON.stringify(summary,null,2));
 if(process.env.GITHUB_STEP_SUMMARY){const {appendFileSync}=await import("node:fs");const lines=["# Footyedge Shots Coverage Audit","","- Mode: READ ONLY — no database writes or provider calls","- Season: "+season,"- Shots: "+shots.length,"- Distinct matches linked: "+linkedMatches.size,"- Distinct finished matches linked: "+finishedLinks.size,"- Valid xG: "+xgValues.length,"- Valid xGOT: "+xgotValues.length,"","| Field | Populated rows |","|---|---:|",...Object.entries(counts).map(([k,v])=>"| "+k+" | "+v+" |"),"","| Competition | Shots | Matches linked | Finished matches | xG rows | xGOT rows |","|---|---:|---:|---:|---:|---:|",...summary.byCompetition.map(b=>"| "+b.competition+" | "+b.shots+" | "+b.distinctMatches+" | "+b.finishedMatches+" | "+b.shotsWithXg+" | "+b.shotsWithXgot+" |")];appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join("\n")+"\n");}
}
main().catch(error=>{console.error("SHOTS_COVERAGE_FATAL",error instanceof Error?error.stack:error);process.exitCode=1;});
