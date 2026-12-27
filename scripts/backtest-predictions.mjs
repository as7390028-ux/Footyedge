import { Client, Query, TablesDB } from "node-appwrite";

const endpoint=(process.env.APPWRITE_ENDPOINT||"https://sgp.cloud.appwrite.io/v1").trim();
const projectId=(process.env.APPWRITE_PROJECT_ID||"6b24fef5000f5d237cd9").trim();
const databaseId=(process.env.APPWRITE_DATABASE_ID||"").trim();
const apiKey=(process.env.APPWRITE_API_KEY||"").trim();
const matchesTableId=(process.env.APPWRITE_TABLE_MATCHES||"matches").trim();
const predictionsTableId=(process.env.APPWRITE_TABLE_PREDICTIONS||"prediction_runs").trim();
const ACTIVE_SEASON="2026/27";
const PAGE_SIZE=100;
if(!databaseId||!apiKey) throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");

const client=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db=new TablesDB(client);
type Row={ $id:string; matchId?:string; modelVersion?:string; probabilities?:string; expectedGoals?:string; generatedAt?:string; };
type Match={ providerId?:string; season?:string; status?:string; homeScore?:number; awayScore?:number; kickoffAt?:string; };
const finished=new Set(["finished","complete","completed","ft","aet","after extra time","pen","penalties","after penalties"]);
function parse(value?:string):Record<string,any>|null { if(!value)return null; try { const v=JSON.parse(value); return v&&typeof v==="object"?v:null; } catch{return null;} }
function clamp(p:number){return Math.min(1-1e-12,Math.max(1e-12,p));}
function mean(values:number[]){return values.length?values.reduce((a,b)=>a+b,0)/values.length:null;}
async function allRows(tableId:string):Promise<any[]>{
 const rows:any[]=[]; let cursor:string|undefined;
 while(true){
  const page=await db.listRows({databaseId,tableId,queries:[Query.limit(PAGE_SIZE),...(cursor?[Query.cursorAfter(cursor)]:[])]});
  const batch=(page.rows||[]) as any[]; rows.push(...batch);
  if(batch.length<PAGE_SIZE)break;
  cursor=batch[batch.length-1]?.$id;
  if(!cursor)throw new Error("Pagination cursor missing.");
 }
 return rows;
}
async function main(){
 const [predRows,matchRows]=await Promise.all([allRows(predictionsTableId),allRows(matchesTableId)]);
 const matchMap=new Map<string,Match>();
 for(const m of matchRows as Match[]) if(m.providerId&&m.season===ACTIVE_SEASON)matchMap.set(m.providerId,m);
 const evaluated:any[]=[]; let skipped=0;
 for(const row of predRows as Row[]){
  if(!row.matchId) {skipped++;continue;}
  const match=matchMap.get(row.matchId);
  if(!match||!finished.has((match.status||"").trim().toLowerCase())||
    !Number.isInteger(match.homeScore)||!Number.isInteger(match.awayScore)||
    (match.homeScore as number)<0||(match.awayScore as number)<0){skipped++;continue;}
  const p=parse(row.probabilities); const score=parse(row.expectedGoals);
  if(!p||![p.homeWin,p.draw,p.awayWin].every(v=>typeof v==="number"&&Number.isFinite(v))){skipped++;continue;}
  const sum=p.homeWin+p.draw+p.awayWin;
  if(sum<=0){skipped++;continue;}
  const probs=[p.homeWin/sum,p.draw/sum,p.awayWin/sum];
  const actual=(match.homeScore as number)>(match.awayScore as number)?0:(match.homeScore as number)===(match.awayScore as number)?1:2;
  const predicted=probs.indexOf(Math.max(...probs));
  const brier=probs.reduce((total,v,i)=>total+(v-(i===actual?1:0))**2,0);
  const outcomeLogLoss=-Math.log(clamp(probs[actual]));
  const totalGoals=(match.homeScore as number)+(match.awayScore as number);
  const btts=(match.homeScore as number)>0&&(match.awayScore as number)>0?1:0;
  const over25=totalGoals>=3?1:0;
  const bttsBrier=typeof p.bothTeamsToScore==="number"?(p.bothTeamsToScore-btts)**2:null;
  const over25Brier=typeof p.over25Goals==="number"?(p.over25Goals-over25)**2:null;
  const predictedScore=score?.mostLikelyScore;
  const exactScoreCorrect=predictedScore&&predictedScore.homeGoals===match.homeScore&&predictedScore.awayGoals===match.awayScore;
  const confidence=Math.max(...probs);
  evaluated.push({matchId:row.matchId,modelVersion:row.modelVersion||"unknown",actual,predicted,correct:actual===predicted,brier,logLoss:outcomeLogLoss,bttsBrier,over25Brier,exactScoreCorrect:!!exactScoreCorrect,confidence});
 }
 const bins=[0.3,0.4,0.5,0.6,0.7,0.8,0.9,1.000001].map((upper,i,arr)=>{
  const lower=i===0?0:arr[i-1];
  const group=evaluated.filter(x=>x.confidence>=lower&&x.confidence<upper);
  return {range:`${Math.round(lower*100)}-${Math.min(100,Math.round(upper*100))}%`,count:group.length,meanConfidence:mean(group.map(x=>x.confidence)),accuracy:mean(group.map(x=>x.correct?1:0))};
 }).filter(x=>x.count>0);
 const versions=[...new Set(evaluated.map(x=>x.modelVersion))];
 const report={status:"success",mode:"read-only",season:ACTIVE_SEASON,predictionRowsRead:predRows.length,matchRowsRead:matchRows.length,evaluatedPredictions:evaluated.length,skippedNotEvaluable:skipped,modelVersions:versions,metrics:{
  outcomeAccuracy:mean(evaluated.map(x=>x.correct?1:0)),
  multiclassBrierScore:mean(evaluated.map(x=>x.brier)),
  outcomeLogLoss:mean(evaluated.map(x=>x.logLoss)),
  bttsBrierScore:mean(evaluated.map(x=>x.bttsBrier).filter((x):x is number=>x!==null)),
  over25BrierScore:mean(evaluated.map(x=>x.over25Brier).filter((x):x is number=>x!==null)),
  exactScoreAccuracy:mean(evaluated.map(x=>x.exactScoreCorrect?1:0))
 },confidenceBins:bins};
 console.log("FOOTYEDGE_BACKTEST_REPORT",JSON.stringify(report,null,2));
 if(process.env.GITHUB_STEP_SUMMARY){
  const {appendFileSync}=await import("node:fs");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,[
   "# Footyedge historical prediction evaluation","",
   `- Season: ${ACTIVE_SEASON}`,`- Predictions evaluated: ${evaluated.length}`,`- Not yet evaluable / skipped: ${skipped}`,"",
   "| Metric | Result |","|---|---:|",
   ...Object.entries(report.metrics).map(([k,v])=>{ const percentage=k.includes("Accuracy"); return `| ${k} | ${v===null?"N/A":percentage?(v*100).toFixed(2)+"%":v.toFixed(4)} |`; }),
   "","## Confidence calibration","",
   "| Confidence range | Samples | Mean confidence | Actual accuracy |","|---|---:|---:|---:|",
   ...bins.map(b=>`| ${b.range} | ${b.count} | ${b.meanConfidence===null?"N/A":(b.meanConfidence*100).toFixed(1)+"%"} | ${b.accuracy===null?"N/A":(b.accuracy*100).toFixed(1)+"%"} |`)
  ].join("\n")+"\n");
 }
}
main().catch(error=>{console.error("BACKTEST_FATAL",error instanceof Error?error.message:error);process.exitCode=1;});
