// The injected reader sends only the failure. Derive task context here, never from a page snapshot.
type Level="error"|"warn"|"info"
type LogDetails={level?:Level,source?:string,trigger?:string,detail?:string,stack?:string}
const fallbackKey="jobpokeFailedEvents"
function cleanLog(value:unknown,limit=400){
 return String(value??"")
  .replace(/chrome-extension:\/\/[^/\s]+\//gi,"")
  .replace(/(?:https?|file|data|blob):\S+/gi,"[链接]")
  .replace(/\b(?:authorization|cookie|set-cookie)\s*[:=][^\r\n]*/gi,"[已隐藏]")
  .replace(/\b(?:bearer\s+|(?:token|access_token|password|secret|sessionid)\s*[:=]\s*)[^\s,;]+/gi,"[已隐藏]")
  .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,"[邮箱]")
  .replace(/\b1\d{10}\b/g,"[电话]").slice(0,limit)
}
function severity(code:string):Level{
 return code==="!"||code==="ERROR"?"error":code==="?"?"warn":"info"
}
export function logEntry(run:any,account:string,now:number,day:string,code:string,reason:string,extra:LogDetails={}){
 const context=run?{
  step:cleanLog(run.step),mode:run.mode,heartbeatAt:run.heartbeatAt,progressAt:run.progressAt,
  count:run.count,repeats:run.repeats,group:run.plan?.length?(run.index+1)+"/"+run.plan.length:undefined
 }:{}
 return {
  eventId:crypto.randomUUID(),accountKey:account,runId:run?.runId||"",occurredAt:now,day,code,
  level:extra.level||severity(code),source:cleanLog(extra.source||"任务状态",40),reason:cleanLog(reason),
  detail:cleanLog(extra.detail,600),stack:cleanLog(extra.stack,1600),
  context:{...context,trigger:cleanLog(extra.trigger,80)}
 }
}

// The failed transaction cannot be used to log its own error. Keep a small independent buffer.
async function readFallback():Promise<any[]>{
 if(!chrome.storage?.local)return []
 return (await chrome.storage.local.get(fallbackKey))[fallbackKey]||[]
}
export async function saveFailure(entry:ReturnType<typeof logEntry>){
 const items=await readFallback()
 await chrome.storage.local.set({[fallbackKey]:[entry,...items].slice(0,50)})
}
export async function clearFailures(account:string){
 const items=await readFallback()
 const remaining=items.filter(e=>e.accountKey!==account)
 if(remaining.length!==items.length)await chrome.storage.local.set({[fallbackKey]:remaining})
}

type LogQuery={account:string,from:string,to:string}
function logRange({account,from,to}:LogQuery){
 const start=Date.parse(from+"T00:00:00+08:00"),end=Date.parse(to+"T00:00:00+08:00")+86400000
 if(!account||!Number.isFinite(start)||!Number.isFinite(end)||start>=end)return
 return {start,end}
}
// Use the same whitelist for old rows, backup records and the JSON download.
function publicLog(e:any){
 const text=(value:unknown,limit?:number)=>typeof value==="string"?cleanLog(value,limit):""
 const timestamp=(value:number)=>Number.isFinite(value)&&Math.abs(value)<=8.64e15?value:undefined
 const c=e.context||{}
 const level:Level=["info","warn","error"].includes(e.level)?e.level:severity(e.code)
 return {
  eventId:text(e.eventId,128),runId:text(e.runId,128),occurredAt:e.occurredAt,
  day:new Date(e.occurredAt+28800000).toISOString().slice(0,10),
  code:text(e.code,40),level,source:text(e.source,40)||"任务状态",reason:text(e.reason),
  detail:text(e.detail,600),stack:text(e.stack,1600),
  context:{step:text(c.step),mode:text(c.mode),group:text(c.group),trigger:text(c.trigger,80),
   heartbeatAt:timestamp(c.heartbeatAt),progressAt:timestamp(c.progressAt),
   count:Number.isSafeInteger(c.count)?c.count:undefined,repeats:Number.isSafeInteger(c.repeats)?c.repeats:undefined}
 }
}
function validLog(e:any,range:{start:number,end:number}){
 return typeof e?.eventId==="string"&&!!e.eventId&&typeof e.code==="string"&&!!e.code&&
  typeof e.reason==="string"&&Number.isFinite(e.occurredAt)&&e.occurredAt>=range.start&&e.occurredAt<range.end
}

export async function queryLogs(database:Promise<IDBDatabase>,account:string,from:string,to:string){
 const range=logRange({account,from,to})
 if(!range)return {error:"请检查日志日期范围"}
 const {start,end}=range
 const warnings:string[]=[]
 const results:any[]=[]
 let databaseFailed=false
 try{
  const tx=(await database).transaction(["runs","events"],"readonly")
  const read=<T>(req:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{
   req.onsuccess=()=>resolve(req.result)
   req.onerror=()=>reject(req.error)
  })
  const store=tx.objectStore("events")
  const [runs,events]=await Promise.all([
   read(tx.objectStore("runs").getAll()),
   read(store.indexNames.contains("occurredAt")?
    store.index("occurredAt").getAll(IDBKeyRange.bound(start,end,false,true)):store.getAll())
  ])
  // Events from older versions only carry the run ID.
  const owned=new Set(runs.filter(r=>r?.accountKey===account&&typeof r.runId==="string"&&r.runId).map(r=>r.runId))
  for(const e of events){
   if(!e||(e.accountKey!==undefined?e.accountKey!==account:!owned.has(e.runId)))continue
   if(Number.isFinite(e.occurredAt)&&(e.occurredAt<start||e.occurredAt>=end))continue
   results.push(e)
  }
 }catch(e){
  console.error(e)
  databaseFailed=true
  warnings.push("本地数据库读取失败，仅显示备用错误记录")
 }
 try{
  const backup=await readFallback()
  if(!Array.isArray(backup))throw Error("备用记录格式错误")
  for(const e of backup){
   if(e?.accountKey===account&&(!Number.isFinite(e.occurredAt)||e.occurredAt>=start&&e.occurredAt<end))results.push(e)
  }
 }catch{warnings.push("备用错误记录读取失败")}
 const sequence=(e:any)=>Number.isSafeInteger(e.sequence)?e.sequence:0
 const events=results.filter(e=>validLog(e,range))
  .sort((a,b)=>b.occurredAt-a.occurredAt||sequence(b)-sequence(a)).map(publicLog)
 if(!events.length&&databaseFailed)return {error:"无法读取本地数据库，所选范围内也没有可用的备用日志"}
 if(!events.length&&results.length)return {error:"所选范围内的日志记录均无法解析"}
 if(events.length!==results.length)warnings.push("已跳过 "+(results.length-events.length)+" 条损坏的日志")
 return {events,warning:warnings.join("。")}
}

async function openExistingLogs(){
 const name="boss_job_helper"
 if(!indexedDB.databases||!(await indexedDB.databases()).some(db=>db.name===name))throw Error("无法确认本地日志数据库已存在")
 return new Promise<IDBDatabase>((resolve,reject)=>{
  // No version request or schema edits. Abort if the database disappeared between checks.
  const req=indexedDB.open(name)
  req.onupgradeneeded=()=>req.transaction.abort()
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>resolve(req.result)
 })
}

// A previous service worker can answer unknown messages with {run}, false or null.
// Never fall back to "list": that path also processes timeouts and receipts.
export async function readLogs(params:LogQuery,query:(params:LogQuery)=>Promise<any>){
 const range=logRange(params)
 if(!range)throw Error("请检查日志日期范围")
 let response:any
 try{response=await query(params)}catch{ /* The worker may be unavailable during an update. */ }
 if(Array.isArray(response?.events)&&!response.error){
  const entries=response.events.filter(e=>validLog(e,range)&&(e.accountKey===undefined||e.accountKey===params.account))
  if(entries.length||!response.events.length){
   const warning=typeof response.warning==="string"?cleanLog(response.warning):""
   const skipped=entries.length<response.events.length?"部分日志格式异常，已跳过":""
   return {events:entries.map(publicLog),warning:[warning,skipped].filter(Boolean).join("。")}
  }
 }
 const database=openExistingLogs()
 try{
  const local=await queryLogs(database,params.account,params.from,params.to)
  if(local.error)throw Error("后台未返回可用日志。"+local.error)
  return {events:local.events,warning:["后台未返回可用日志，已直接读取本地记录",local.warning].filter(Boolean).join("。")}
 }finally{
  const db=await database.catch(()=>null)
  db?.close()
 }
}
