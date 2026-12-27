import {observe} from "./reader.js"
import {searches,prefilter} from "./rules.js"
import {judge,day,Job} from "./rules.js"
const schema={
 jobs:[["accountKey","jobKey"],"updatedAt"],
 decisions:[["runId","jobKey"],["accountKey","day","outcome"],"decidedAt"],
 greetings:[["accountKey","jobKey"],"operationId",["accountKey","recruiterKey"],["accountKey","status"]],
 runs:["runId",["accountKey","day"],"state"],
 events:["eventId",["runId","occurredAt"],"occurredAt"]
}
const database=new Promise<IDBDatabase>((resolve,reject)=>{
 const open=indexedDB.open("boss_job_helper",1)
 open.onupgradeneeded=()=>{
  for(const [name,[keyPath,...indexes]] of Object.entries(schema)){
   const store=open.result.createObjectStore(name,{keyPath})
   for(const index of indexes) store.createIndex(String(index),index,{unique:index==="operationId"})
  }
 }
 open.onsuccess=()=>resolve(open.result)
 open.onerror=()=>reject(open.error)
})
function request<T>(r:IDBRequest<T>):Promise<T>{
 return new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)})
}
const colors={RUN:"#05795e",OFF:"#65717c","!":"#b93835","II":"#c88c10",OK:"#06765e","?":"#da761e",WAIT:"#246cb7"}
async function badge(state:string,notice=""){
 await chrome.action.setBadgeText({text:state})
 await chrome.action.setBadgeBackgroundColor({color:colors[state]})
 if(notice) chrome.notifications.create("helper",{type:"basic",title:"求职助手",message:notice,iconUrl:"icon.png",silent:true},()=>void chrome.runtime.lastError)
}
const active=r=>r&&["RUN","WAIT"].includes(r.state)
async function handle(m:any,sender?:chrome.runtime.MessageSender){
 const db=await database
 const tx=db.transaction(Object.keys(schema),"readwrite")
 const done=new Promise<void>((ok,fail)=>{tx.oncomplete=()=>ok();tx.onabort=()=>fail(tx.error)})
 const store=(key:string)=>tx.objectStore(key)
 const runs=store("runs"), jobs=store("jobs"), decisions=store("decisions"),events=store("events")
 const now=Date.now(), today=day(now)
 const history=await request(runs.getAll())
 let r=history.sort((a,b)=>b.startedAt-a.startedAt)[0]
 let notice="",dirty=false
 const greetings=store("greetings")
 if(m.type==="clear"){
  if(active(r)||r?.pending||["II","!","?"].includes(r?.state))return {error:"请先停止任务，再清理记录"}
  const owned=history.filter(item=>item.accountKey===m.account)
  const ids=new Set(owned.map(item=>item.runId))
  const rows=(await request(decisions.getAll())).filter(row=>row.accountKey===m.account)
  if(rows.length!==m.count||owned.length!==m.runs)return {error:"数据已变化，请重新确认清理范围"}
  const allJobs=await request(jobs.getAll())
  const logs=await request(events.getAll())
  for(const row of rows)decisions.delete([row.runId,row.jobKey])
  for(const item of owned)runs.delete(item.runId)
  for(const log of logs)if(ids.has(log.runId))events.delete(log.eventId)
  for(const job of allJobs){
   if(job.accountKey!==m.account)continue
   const {accountKey,jobKey,selectedDay}=job
   if(selectedDay)jobs.put({accountKey,jobKey,selectedDay})
   else jobs.delete([accountKey,jobKey])
  }
  await done
  if(ids.has(r?.runId))await badge("OFF")
  return {removed:rows.length}
 }
 let pending:any
 let navigate=false,inject=false
 function openGroup(){
  r.filterStatus="正在核对网页筛选项"
  r.binding=crypto.randomUUID()
  r.navigating=true
  r.heartbeatAt=r.progressAt=now
  navigate=true
  state("RUN","正在切换搜索页")
 }
 function state(code:string,step:string,alert=false){
  r.state=code
  r.step=step
  dirty=true
  if(alert) notice=step
  if(["OK","OFF"].includes(code)) r.endedAt=now
  events.put({eventId:crypto.randomUUID(),runId:r.runId,day:r.day,occurredAt:now,code,reason:step,notifiedAt:alert?now:null})
 }
 if(sender?.tab && ((sender.frameId??0)!==0||sender.tab.id!==r?.tabId||m.id!==r?.binding||!["batch","beat","error","poll","end","screen","filters","pixels"].includes(m.type))) return false
 if(m.type==="pixels"){
  await done
  if(r?.state!=="RUN"||sender?.frameId!==0||!sender.tab||r.navigating||r.pending)return false
  return captureDigits(sender.tab,m).catch(()=>false)
 }
 if(m.type==="filters"&&r?.state==="RUN"){
  r.filterStatus=m.status
  dirty=true
 }
 if(active(r)){
  if(r.day!==today) state("OFF","已跨日，请重新启动")
  else if(m.type==="lost"&&m.tab===r.tabId&&m.loading&&r.plan&&!r.pending){
   if(!r.navigating){
    r.navigating=true
    state("RUN","等待原标签页加载完成")
   }
  }
  else if(m.type==="restart"||m.type==="lost"&&m.tab===r.tabId) state("!","专用页中断，请在职位页点击继续",true)
  else if(now-r.heartbeatAt>120000||now-r.progressAt>300000) state("?","长时间无进展，请检查职位页",true)
 }
 // Recover only the latest timed-out operation in this run, on the original tab.
 // Never start the reader or grant a fresh reservation during recovery.
 if(m.type==="reconcile"||m.type==="reconciled"){
  if(sender?.tab||r?.state!=="!"||!r.continuous||r.pending||r.runId!==m.runId||r.tabId!==m.tab||
     r.accountKey!==m.account||r.day!==today||!r.step?.startsWith("发送结果未知"))return {run:r}
  const op=(await request(greetings.getAll())).filter(g=>g.accountKey===r.accountKey&&g.runId===r.runId)
   .sort((a,b)=>b.startedAt-a.startedAt)[0]
  if(op?.status!=="unknown"||!op.recruiterKey)return {run:r}
  if(m.type==="reconcile"){
   await done
   const [result]=await chrome.scripting.executeScript({target:{tabId:r.tabId},func:observe,
    args:["receipt",false,null,{jobKey:op.jobKey,recruiterKey:op.recruiterKey,recruiterAlias:op.recruiterAlias||""}]}).catch(()=>[])
   if(result?.result!=="confirmed")return {run:r}
   return handle({...m,type:"reconciled",operationId:op.operationId})
  }
  if(op.operationId!==m.operationId)return {run:r}
  r.pending=op
  m={type:"receipt",operationId:op.operationId,status:"confirmed",recovered:true}
 }
 if(r?.pending&&(m.type==="restart"||m.type==="lost"&&m.tab===r.tabId||now-r.pending.startedAt>15000||m.type==="receipt")){
  const op=r.pending
  if(m.type==="receipt"&&m.operationId!==op.operationId)return false
  const reply=m.type==="receipt"?m.status:"unknown"
  op.status=reply==="confirmed"||reply==="confirmedBlocked"?"confirmed":reply==="skipped"?"skipped":"unknown"
  op.updatedAt=now
  const result={confirmed:"已确认发送",skipped:"页面变化，已跳过",unknown:"发送结果未知，请核对官网会话，不会重发"}[op.status]
  const row=await request(decisions.get([r.runId,op.jobKey]))
  // Only a pre-click refusal is safe to release. Uncertain clicks must stay deduplicated.
  if(op.status==="skipped"){
   greetings.delete([op.accountKey,op.jobKey])
   delete row.selectedDay
   r.total=Math.max(0,r.total-1)
  }else greetings.put(op)
  row.history=result
  row.greetingStatus=result
  decisions.put(row)
  jobs.put(row)
  delete r.pending
  dirty=true
  if(op.status==="confirmed")r.sent=(r.sent||0)+1
  if(m.recovered){
   const full=r.total>=r.cfg.target
   state(full?"OK":"II",full?"已核实上次发送，今日已达目标":"已核实上次发送，任务已暂停，可继续筛选")
  }else if(reply==="confirmedBlocked"&&active(r)){
   state("!","已确认发送，弹窗未关闭。请点「留在此页」后继续",true)
  }else if(r.continuous&&active(r)&&op.status==="skipped"){
   r.progressAt=now
   r.last=row.title+" · "+result
   state("RUN","页面变化，未点击，已释放名额并继续筛选")
  }else if(r.continuous&&active(r)&&op.status==="confirmed"){
   r.progressAt=now
   const full=r.total>=r.cfg.target
   state(full?"OK":"RUN","今日合格 "+r.total+" · 本轮已发 "+r.sent,full)
  }else if(active(r)||r.state==="!")state(op.status==="confirmed"?"OK":"!",result,true)
 }
 if(r?.pending&&["start","finish"].includes(m.type))return {error:"正在核实发送结果，请稍候"}
 if(m.type==="start"&&active(r))return {error:"已有运行任务，请先暂停"}
 if(m.type==="start"&&!active(r)){
  const sameRules=r&&Object.keys(m.cfg).every(key=>key==="target"||r.cfg[key]===m.cfg[key])
  if(m.resume&&sameRules&&r?.day===today&&["II","!","?"].includes(r.state)&&r.accountKey===m.cfg.account){
   r.tabId=m.tab
   r.cfg.target=m.cfg.target
  }else{
   const startedAt=Math.max(now,(r?.startedAt||0)+1)
   r={runId:crypto.randomUUID(),accountKey:m.cfg.account,day:today,cfg:m.cfg,tabId:m.tab,mode:"仅筛选",ruleVersion:"1.16",startedAt,count:0,repeats:0}
  }
  r.binding=crypto.randomUUID()
  r.continuous=m.continuous===true&&m.tab>=0
  r.mode=r.continuous?"连续筛选并打招呼":"仅筛选"
  r.total=(await request(jobs.getAll())).filter(j=>j.accountKey===r.accountKey&&j.selectedDay===today).length
  r.progressAt=r.heartbeatAt=now
  state("RUN","正在读取专用页")
  if(r.continuous&&r.total>=r.cfg.target)state("OK","今日合格已达目标")
  r.navigating=false
  if(m.origin&&["https://www.zhipin.com","https://zhipin.com"].includes(m.origin)&&r.state==="RUN"){
   r.plan=searches(r.cfg,m.origin)
   r.index=(r.index??0)%r.plan.length
   openGroup()
  }else delete r.plan
 }
 if(m.type==="loaded"&&r?.state==="RUN"&&r.plan&&r.navigating&&r.tabId===m.tab){
  r.navigating=false
  const url=m.url?new URL(m.url):null
  if(!url||url.origin!==new URL(r.plan[r.index].url).origin||!/^\/web\/geek\/jobs?\/?$/.test(url.pathname)){
   state("!","已离开职位搜索页，请返回原页后点击继续",true)
  }else{
   inject=true
   state("RUN","正在核对搜索条件")
  }
 }
 if(m.type==="pause"&&active(r)) state("II","已暂停")
 if(m.type==="stop"&&r) state("OFF","已停止")
 if(m.type==="error"&&active(r)) state("!",m.reason,true)
 if(r?.state==="RUN"&&m.type==="end"){
  if(r.plan&&r.index+1<r.plan.length){
   r.index++
   openGroup()
  }else if(r.continuous)state("OK","搜索结束 · 今日合格 "+r.total+" · 本轮已发 "+(r.sent||0),true)
  else state("II","搜索完成，请结算名单")
 }
 let initialReasons:string[]=[]
 if(r?.state==="RUN"&&m.type==="screen"){
  initialReasons=prefilter(m.job,r.cfg).reject
  if(initialReasons.length)m={type:"batch",jobs:[m.job]}
 }
 if(r?.state==="RUN"&&["beat","batch"].includes(m.type)){
  dirty=true
  r.heartbeatAt=now
  for(const job of (m.jobs||[]) as Job[]){
   const old=await request(jobs.get([r.accountKey,job.jobKey]))
   const previous=await request(decisions.get([r.runId,job.jobKey]))
   const {body,...snapshot}=job
   let row={...snapshot,...judge(job,r.cfg),binding:sender?.tab?r.binding:null,accountKey:r.accountKey,runId:r.runId,day:today,decidedAt:now,
    firstQueuedAt:old?.firstQueuedAt??now,selectedDay:old?.selectedDay,updatedAt:now,
    sources:[...new Set([...(previous?.sources||[]),job.source])],repeatCount:previous?previous.repeatCount+1:0}
   if(previous) r.repeats++
   if(!previous||!previous.complete&&job.complete){
    r.progressAt=now
    if(!previous) r.count++
   }
   if(previous?.complete&&(!job.complete||job.readError)){
    row={...previous,repeatCount:row.repeatCount,sources:row.sources}
   }else if(initialReasons.length){
    row.outcome="排除"
    row.blockers=row.reasons=initialReasons.map(reason=>"列表初筛 · "+reason)
    if(!previous)r.screened=(r.screened||0)+1
   }else if(job.readError){
    row.outcome="待核实"
    row.blockers=row.reasons=[job.readError]
    row.detail=row.complete=false
   }
   if(previous?.greetingStatus)Object.assign(row,{history:previous.greetingStatus,greetingStatus:previous.greetingStatus})
   jobs.put(row)
   decisions.put(row)
   r.last=row.title+" · "+row.outcome+" · "+row.reasons[0]
  }
  if(m.type==="batch") r.step=r.continuous?"逐条筛选 · 本轮已发 "+(r.sent||0):"正在筛选"
 }
 const fresh=m.type==="batch"&&m.jobs?.length===1?m.jobs[0]:null
 const instant=!initialReasons.length&&r?.continuous&&r.state==="RUN"&&!r.navigating&&!r.pending&&sender?.tab&&fresh?.detail&&
  fresh.complete&&!fresh.readError&&!fresh.contactIssue&&fresh.history==="未联系"&&!!fresh.recruiterKey
 if(instant)m={...m,auto:true,tab:r.tabId,jobKey:m.jobs[0].jobKey}
 if((instant||m.type==="finish"&&!r?.continuous)&&r?.day===today&&["RUN","II","?","!","OK"].includes(r.state)){
  if(m.cfg&&m.cfg.account!==r.accountKey)return {error:"请切回任务账号再结算"}
  if(m.cfg)r.cfg.target=m.cfg.target
  const pool=(await request(jobs.getAll())).filter(j=>j.accountKey===r.accountKey)
  let total=pool.filter(j=>j.selectedDay===today).length
  const candidates=pool.filter(j=>j.runId===r.runId&&!j.selectedDay&&j.outcome==="符合"&&(!instant||
   j.jobKey===m.jobKey&&j.binding===r.binding&&j.history==="未联系"&&!j.contactIssue&&!j.greetingStatus&&
   j.recruiterKey===fresh.recruiterKey&&j.recruiterAlias===fresh.recruiterAlias))
  candidates.sort((a,b)=>a.rank-b.rank||a.firstQueuedAt-b.firstQueuedAt||a.jobKey.localeCompare(b.jobKey))
  const auto=!!instant
  if(m.auto&&!auto)return {error:"仅筛选模式不会自动联系招聘者"}
  const selected=[]
  for(const j of candidates){
   if(total>=r.cfg.target) break
   // Keep existing IDs and compare aliases on both layouts, in the reservation transaction.
   if(auto&&(await request(greetings.get([r.accountKey,j.jobKey]))||
      await request(greetings.index("accountKey,recruiterKey").get([r.accountKey,j.recruiterKey]))||
      j.recruiterAlias&&(await request(greetings.getAll())).some(op=>op.accountKey===r.accountKey&&
       (op.recruiterAlias===j.recruiterAlias||op.recruiterKey===j.recruiterAlias)))){
    j.history="已跳过：岗位或招聘者已有沟通记录"
    jobs.put(j)
    decisions.put(j)
    continue
   }
   j.selectedDay=today
   selected.push(j)
   jobs.put(j)
   decisions.put(j)
   total++
  }
  r.remaining=candidates.filter(j=>!j.selectedDay).length
  r.total=total
  const summary="今日合格 "+total+"/"+r.cfg.target+" · 顺延 "+r.remaining
  const target=auto&&selected[0]
  if(target){
   pending={accountKey:r.accountKey,runId:r.runId,operationId:crypto.randomUUID(),jobKey:target.jobKey,
    recruiterKey:target.recruiterKey,recruiterAlias:target.recruiterAlias,startedAt:now,updatedAt:now,status:"pending"}
   greetings.add(pending)
   r.pending=pending
   state("WAIT","正在核实招呼结果")
  }else if(instant){
   if(total>=r.cfg.target)state("OK","已达目标 · 本轮已发 "+(r.sent||0),true)
  }else state("OK",summary+" · 仅筛选",true)
 }
 if(dirty){
  r.savedAt=now
  runs.put(r)
 }
 const data:any={run:r}
 if(m.type==="list"){
  const all=await request(decisions.getAll())
  data.rows=all.filter(j=>j.day>=m.from&&j.day<=m.to&&j.accountKey===m.account)
  for(const row of data.rows){
   if(row.day!==row.selectedDay)delete row.selectedDay
   const broken=/[\uE000-\uF8FF\uFFFD□\u{F0000}-\u{10FFFF}]/gu
   if(row.salaryText?.match(broken))row.salaryText="需重新读取"
   row.reasons=row.reasons.map(reason=>reason.replace(broken,"?"))
  }
  const accountJobs=(await request(jobs.getAll())).filter(j=>j.accountKey===m.account)
  data.queue=accountJobs.filter(j=>!j.selectedDay&&j.outcome==="符合"&&j.day<today)
  data.today=accountJobs.filter(j=>j.selectedDay===today).length
  data.count=all.filter(j=>j.accountKey===m.account).length
  data.runCount=history.filter(j=>j.accountKey===m.account).length
  data.runs=history.filter(j=>j.day>=m.from&&j.day<=m.to&&j.accountKey===m.account)
  data.events=(await request(events.getAll())).filter(e=>data.runs.some(t=>t.runId===e.runId))
 }
 await done
 if(navigate||inject){
  const group=r.plan[r.index]
  try{
   if(navigate)await chrome.tabs.update(r.tabId,{url:group.url})
   else await chrome.scripting.executeScript({target:{tabId:r.tabId},func:observe,args:[r.binding,r.continuous,{...group,years:r.cfg.years}]})
  }catch(error){
   const tab=await chrome.tabs.get(r.tabId).catch(()=>null)
   if(tab?.status!=="loading")enqueue({type:"error",id:r.binding,reason:"搜索页加载失败，请在原职位页点击继续"},{tab:{id:r.tabId} as chrome.tabs.Tab})
  }
 }
 if(pending){
  chrome.tabs.sendMessage(r.tabId,{type:"greet",id:r.binding,jobKey:pending.jobKey,
   recruiterKey:pending.recruiterKey,recruiterAlias:pending.recruiterAlias},{frameId:0})
   .then(status=>enqueue({type:"receipt",operationId:pending.operationId,status}))
   .catch(()=>enqueue({type:"receipt",operationId:pending.operationId,status:"unknown"}))
 }
 if(dirty){
  await badge(r.state,notice)
  if(active(r)){
   if(!await chrome.alarms.get("watch")) await chrome.alarms.create("watch",{periodInMinutes:1})
  }else await chrome.alarms.clear("watch")
 }
 if(sender?.tab&&initialReasons.length&&r.state==="RUN")return "SKIP"
 if(sender?.tab&&(r?.continuous||r?.plan))return active(r)?r.state:false
 return sender?.tab?!!active(r):data
}
async function captureDigits(tab:chrome.tabs.Tab,m:any){
 if(!Array.isArray(m.rects)||m.rects.length>10||!m.width||!m.height)return false
 const bound=async()=> (await chrome.tabs.query({active:true,windowId:tab.windowId}))[0]?.id===tab.id
 if(!await bound())return false
 const png=await chrome.tabs.captureVisibleTab(tab.windowId,{format:"png"})
 if(!await bound())return false
 const bitmap=await createImageBitmap(await (await fetch(png)).blob())
 try{
  const scale=bitmap.width/m.width
  if(Math.abs(scale*m.height-bitmap.height)>2)return false
  return m.rects.map(rect=>{
   const x=Math.round(rect.x*scale),y=Math.round(rect.y*scale)
   const width=Math.round(rect.right*scale)-x,height=Math.round(rect.bottom*scale)-y
   if(width<2||height<8||width>96||height>160||x<0||y<0||x+width>bitmap.width||y+height>bitmap.height)throw Error("数字位置无效")
   const ctx=new OffscreenCanvas(width,height).getContext("2d")!
   ctx.drawImage(bitmap,x,y,width,height,0,0,width,height)
   const data=ctx.getImageData(0,0,width,height).data
   const pixels=[]
   for(let i=0;i<data.length;i+=4)pixels.push(Math.round((data[i]+2*data[i+1]+data[i+2])/4))
   return {pixels,width,height}
  })
 }finally{bitmap.close()}
}
let chain=Promise.resolve<any>(null)
function enqueue(m:any,sender?:chrome.runtime.MessageSender){
 chain=chain.then(()=>handle(m,sender)).catch(async e=>{
  console.error(e)
  await badge("!","存储或任务异常，请检查容量并导出").catch(()=>{})
  return sender?.tab?false:{error:"保存失败，请检查扩展容量"}
 })
 return chain
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{
 const panel=s.url===chrome.runtime.getURL("panel.html")
 if(!panel&&!s.tab)return false
 enqueue(m,panel?undefined:s).then(reply)
 return true
})
chrome.alarms.onAlarm.addListener(()=>enqueue({type:"check"}))
chrome.runtime.onStartup.addListener(()=>enqueue({type:"restart"}))
chrome.runtime.onInstalled.addListener(()=>enqueue({type:"restart"}))
chrome.tabs.onRemoved.addListener(tab=>enqueue({type:"lost",tab}))
chrome.tabs.onUpdated.addListener((tab,info,page)=>{
 if(info.status==="loading"||info.discarded) enqueue({type:"lost",tab,loading:!info.discarded})
 if(info.status==="complete")enqueue({type:"loaded",tab,url:page.url})
})
