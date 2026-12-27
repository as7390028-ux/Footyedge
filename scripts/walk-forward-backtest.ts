import { Client, Query, TablesDB } from "node-appwrite";
import { predictMatchFromResults, type CompletedMatch } from "../src/lib/predictions/team-goals";
import { ACTIVE_SEASON, ALLOWED_COMPETITIONS } from "../src/lib/competitions";
import { attachTeamMatchXg, type TeamMatchMetricRow } from "../src/lib/predictions/team-match-xg";

type MatchRow = {
  $id: string; providerId?: string; competitionKey?: string; season?: string;
  homeTeamId?: string; awayTeamId?: string; kickoffAt?: string; status?: string;
  homeScore?: number; awayScore?: number; homeXg?: number | null; awayXg?: number | null;
};
const endpoint=process.env.APPWRITE_ENDPOINT||"https://sgp.cloud.appwrite.io/v1";
const projectId=process.env.APPWRITE_PROJECT_ID||"6b24fef5000f5d237cd9";
const databaseId=process.env.APPWRITE_DATABASE_ID;
const apiKey=process.env.APPWRITE_API_KEY;
const matchesTableId=process.env.APPWRITE_TABLE_MATCHES||"matches";
const teamStatsTableId=process.env.APPWRITE_TABLE_TEAM_MATCH_STATS||"team_match_stats";
if(!databaseId||!apiKey) throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");
const client=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db=new TablesDB(client);
const finishedStatuses=new Set(["finished","match finished","played","ft","full time","after extra time","after penalties","complete","completed","aet","pen","penalties"]);
const normalize=(v:string)=>v.trim().toLowerCase().replace(/[\s_-]+/g," ");
async function listCompetitionMatches(key:string):Promise<MatchRow[]>{
 const rows:MatchRow[]=[];let cursor:string|undefined;
 while(true){
  const queries=[Query.equal("season",ACTIVE_SEASON),Query.equal("competitionKey",key),Query.limit(100),...(cursor?[Query.cursorAfter(cursor)]:[])];
  const page=await db.listRows({databaseId:databaseId!,tableId:matchesTableId,queries});
  const batch=(page.rows||[]) as unknown as MatchRow[];rows.push(...batch);
  if(batch.length<100)break;
  cursor=batch[batch.length-1]?.$id;if(!cursor)throw new Error("Pagination cursor missing.");
 }
 return rows;
}
async function listCompetitionTeamStats(key:string):Promise<TeamMatchMetricRow[]>{
 const rows:TeamMatchMetricRow[]=[];let cursor:string|undefined;
 while(true){
  const queries=[Query.equal("season",ACTIVE_SEASON),Query.equal("competitionKey",key),Query.limit(100),...(cursor?[Query.cursorAfter(cursor)]:[])];
  const page=await db.listRows({databaseId:databaseId!,tableId:teamStatsTableId,queries});
  const batch=(page.rows||[]) as unknown as Array<TeamMatchMetricRow & {$id?:string}>;rows.push(...batch);
  if(batch.length<100)break;
  cursor=batch[batch.length-1]?.$id;if(!cursor)throw new Error("Team stats pagination cursor missing.");
 }
 return rows;
}
const clamp=(v:number)=>Math.min(1-1e-15,Math.max(1e-15,v));
const mean=(a:number[])=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
async function main(){
 const all:MatchRow[]=[];
 const rowsByCompetition:Array<{competitionKey:string;rows:number}>=[];
 for(const competition of ALLOWED_COMPETITIONS){const batch=await listCompetitionMatches(competition.key);rowsByCompetition.push({competitionKey:competition.key,rows:batch.length});all.push(...batch);}
 const statusCounts:Record<string,number>={};for(const row of all){const status=normalize(row.status||"blank");statusCounts[status]=(statusCounts[status]||0)+1;}
 const seen=new Set<string>();
 const matches=enrichedAll.filter(m=>{
  const key=String(m.providerId||"");if(!key||seen.has(key))return false;seen.add(key);
  return m.season===ACTIVE_SEASON&&m.competitionKey&&m.homeTeamId&&m.awayTeamId&&m.homeTeamId!==m.awayTeamId&&
   Number.isFinite(Date.parse(m.kickoffAt||""))&&finishedStatuses.has(normalize(m.status||""))&&
   Number.isInteger(m.homeScore)&&Number.isInteger(m.awayScore)&&m.homeScore!>=0&&m.awayScore!>=0;
 }).sort((a,b)=>Date.parse(a.kickoffAt!)-Date.parse(b.kickoffAt!));
 const evaluated:Array<{competitionKey:string;actual:number;predicted:number;brier:number;logLoss:number;bttsBrier:number;over15Brier:number;over25Brier:number;over35Brier:number;exactScore:boolean;homeGoalsError:number;awayGoalsError:number;confidence:number}>=[];let insufficient=0;
 for(const target of matches){
  const cutoff=Date.parse(target.kickoffAt!);
  const history:CompletedMatch[]=matches.filter(m=>m.competitionKey===target.competitionKey&&Date.parse(m.kickoffAt!)<cutoff).map(m=>({
   competitionKey:m.competitionKey!,season:m.season!,kickoffAt:m.kickoffAt!,status:m.status!,
   homeTeamId:m.homeTeamId!,awayTeamId:m.awayTeamId!,homeScore:m.homeScore!,awayScore:m.awayScore!
  }));
  const prediction=predictMatchFromResults(history,{competitionKey:target.competitionKey!,season:ACTIVE_SEASON,homeTeamId:target.homeTeamId!,awayTeamId:target.awayTeamId!});
  if(!prediction){insufficient++;continue;}
  const p=prediction.forecast.probabilities;
  const actual=target.homeScore!>target.awayScore!?0:target.homeScore===target.awayScore?1:2;
  const probs=[p.homeWin,p.draw,p.awayWin];
  const brier=probs.reduce((s,v,i)=>s+(v-(i===actual?1:0))**2,0);
  const actualBtts=target.homeScore!>0&&target.awayScore!>0?1:0;
  const actualOver25=target.homeScore!+target.awayScore!>=3?1:0;
  const actualOver15=target.homeScore!+target.awayScore!>=2?1:0;
  const actualOver35=target.homeScore!+target.awayScore!>=4?1:0;
  const most=prediction.forecast.mostLikelyScore;
  evaluated.push({
   competitionKey:target.competitionKey!,
   actual,predicted:probs.indexOf(Math.max(...probs)),brier,
   logLoss:-Math.log(clamp(probs[actual])),
   bttsBrier:(p.bothTeamsToScore-actualBtts)**2,
   over15Brier:(p.over15Goals-actualOver15)**2,
   over25Brier:(p.over25Goals-actualOver25)**2,
   over35Brier:(p.over35Goals-actualOver35)**2,
   exactScore:most.homeGoals===target.homeScore&&most.awayGoals===target.awayScore,
   homeGoalsError:Math.abs(prediction.expectedHomeGoals-target.homeScore!),
   awayGoalsError:Math.abs(prediction.expectedAwayGoals-target.awayScore!),
   confidence:Math.max(...probs)
  });
 }
 const bins=Array.from({length:5},(_,i)=>{
  const lower=.4+i*.1,upper=lower+.1;
  const rows=evaluated.filter(r=>r.confidence>=lower&&(i===4?r.confidence<=1:r.confidence<upper));
  return {range:lower.toFixed(1)+"-"+upper.toFixed(1),matches:rows.length,accuracy:mean(rows.map(r=>Number(r.actual===r.predicted)))};
 });
 const byCompetition=ALLOWED_COMPETITIONS.map(c=>{
  const rows=evaluated.filter(r=>r.competitionKey===c.key);
  return {competitionKey:c.key,evaluated:rows.length,outcomeAccuracy:mean(rows.map(r=>Number(r.actual===r.predicted))),brier:mean(rows.map(r=>r.brier)),goalsMAE:mean(rows.flatMap(r=>[r.homeGoalsError,r.awayGoalsError]))};
 }).filter(r=>r.evaluated>0);
 const report={
  status:"success",mode:"read-only-walk-forward",season:ACTIVE_SEASON,model:"venue-split-xg-v2",
  rowsRead:all.length,teamStatsRowsRead:allStats.length,rowsByCompetition,statusCounts,sampleRows:enrichedAll.slice(0,6).map(m=>({providerId:m.providerId,competitionKey:m.competitionKey,season:m.season,status:m.status,kickoffAt:m.kickoffAt,homeScore:m.homeScore,awayScore:m.awayScore})),finishedMatchesAvailable:matches.length,finishedMatchesWithXg:matches.filter(m=>Number.isFinite(m.homeXg)&&Number.isFinite(m.awayXg)).length,evaluatedPredictions:evaluated.length,skippedInsufficientHistory:insufficient,
  metrics:{
   outcomeAccuracy:mean(evaluated.map(r=>Number(r.actual===r.predicted))),
   multiclassBrierScore:mean(evaluated.map(r=>r.brier)),
   outcomeLogLoss:mean(evaluated.map(r=>r.logLoss)),
   bttsBrierScore:mean(evaluated.map(r=>r.bttsBrier)),
   over15BrierScore:mean(evaluated.map(r=>r.over15Brier)),
   over25BrierScore:mean(evaluated.map(r=>r.over25Brier)),
   over35BrierScore:mean(evaluated.map(r=>r.over35Brier)),
   exactScoreAccuracy:mean(evaluated.map(r=>Number(r.exactScore))),
   goalsMeanAbsoluteError:mean(evaluated.flatMap(r=>[r.homeGoalsError,r.awayGoalsError]))
  },confidenceBins:bins,byCompetition,
  limitations:["Uses only 2026/27 completed matches available in Appwrite.","Reconstructs each forecast from earlier same-competition results only.","This is a walk-forward historical simulation, not a record of predictions actually published at the time."]
 };
 console.log("WALK_FORWARD_BACKTEST_REPORT "+JSON.stringify(report,null,2));
 if(process.env.GITHUB_STEP_SUMMARY){
  const {appendFileSync}=await import("node:fs");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,[
   "# Footyedge walk-forward backtest","",
   "- Mode: READ ONLY — no database writes or provider requests",
   "- Season: "+ACTIVE_SEASON,"- Finished matches available: "+matches.length,"- Finished matches with xG: "+matches.filter(m=>Number.isFinite(m.homeXg)&&Number.isFinite(m.awayXg)).length,"- Team-stat rows read: "+allStats.length,
   "- Evaluated: "+evaluated.length,"- Insufficient history: "+insufficient,"",
   "## Metrics","",
   "| Metric | Result |","|---|---:|",
   ...Object.entries(report.metrics).map(([k,v])=>"| "+k+" | "+(v===null?"—":typeof v==="number"?v.toFixed(4):String(v))+" |"),
   "","## Competition coverage","","| Competition | Evaluated | Outcome accuracy | Brier | Goals MAE |","|---|---:|---:|---:|---:|",
   ...byCompetition.map(r=>"| "+r.competitionKey+" | "+r.evaluated+" | "+(r.outcomeAccuracy===null?"—":r.outcomeAccuracy.toFixed(4))+" | "+(r.brier===null?"—":r.brier.toFixed(4))+" | "+(r.goalsMAE===null?"—":r.goalsMAE.toFixed(4))+" |")
  ].join("\\n")+"\\n");
 }
}
main().catch(e=>{console.error("WALK_FORWARD_BACKTEST_FATAL",e instanceof Error?e.message:e);process.exitCode=1;});
