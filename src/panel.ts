import {defaults,day,searches,salaryIssue,splitCities} from "./rules.js"
import {createCityPicker} from "./city-picker.js"
import {readLogs} from "./run-log.js"
import {observe,isJobPage} from "./reader.js"
import {createLogPanel} from "./log-panel.js"
class PanelNotice extends Error {}
const el=(id:string)=>document.getElementById(id) as HTMLInputElement
const show=(id:string,value:string)=>el(id).textContent=value
const time=(ms:number)=>ms?new Date(ms).toLocaleTimeString("zh-CN",{timeZone:"Asia/Shanghai"}):"—"
async function msg(type:string,data={}){
 const result=await chrome.runtime.sendMessage({type,...data})
 if(result?.error) throw new PanelNotice(result.error)
 return result
}
async function loadConfig(){
 const {cfg}=await chrome.storage.local.get("cfg")
 return {...defaults,...cfg,account:cfg?.account||defaults.account}
}
let cfg=await loadConfig()
const refreshLogs=createLogPanel(()=>cfg.account,query=>msg("logs",query))
let lastFailure="",lastFailureAt=0
function panelError(error:any,trigger:string){
 const reason=error?.message||String(error)
 show("error",reason)
 if(error instanceof PanelNotice)return
 const key=JSON.stringify([cfg.account,trigger,reason])
 if(key===lastFailure&&Date.now()-lastFailureAt<60000)return
 lastFailure=key
 lastFailureAt=Date.now()
 void msg("panelError",{account:cfg.account,reason,stack:error?.stack,trigger}).catch(()=>{})
}
let run:any,records:any,rows:any[]=[],page=1
let expanded=""
let cause:{outcome:string,label:string}|undefined
const unknownReceipt=(row:any)=>/^发送结果未知/.test(row.greetingStatus||row.history||"")
const manualCheck=(row:any)=>unknownReceipt(row)||row.outcome==="符合"&&(row.history==="未知"||!!row.contactIssue)
const noConfirmation=(row:any)=>row.outcome==="符合"&&(row.greetingStatus||row.history)!=="已确认发送"
const checkNote="沟通状态需人工核实，不自动联系"
function blockerLabels(row:any){
 // Old records mix decision reasons with supporting evidence. Only the first item is reliable.
 const blockers:string[]=row.blockers?.length?row.blockers:[row.reasons?.[0]||"原因未记录"]
 return new Set(blockers.map(reason=>reason.replace(/^列表初筛\s*·\s*/,"").split(/[：:]/)[0].trim()))
}
function filterByCause(query:any[]){
 const root=el("causes")
 root.replaceChildren()
 for(const outcome of ["待核实","排除"]){
  const items=query.filter(row=>row.outcome===outcome)
  if(!items.length&&cause?.outcome!==outcome)continue
  const counts=new Map<string,number>()
  if(cause?.outcome===outcome)counts.set(cause.label,0)
  for(const row of items){
   for(const label of blockerLabels(row))counts.set(label,(counts.get(label)||0)+1)
  }
  const line=document.createElement("div")
  const buttons=document.createElement("div")
  line.append(outcome+" "+items.length,buttons)
  for(const [label,count] of [...counts].sort((a,b)=>b[1]-a[1])){
   const button=document.createElement("button")
   const active=cause?.outcome===outcome&&cause.label===label
   button.textContent=label+" "+count
   button.setAttribute("aria-pressed",String(active))
   button.onclick=()=>{
    cause=active?undefined:{outcome,label}
    page=1
    drawRecords()
   }
   buttons.append(button)
  }
  root.append(line)
 }
 el("breakdown").hidden=!root.childElementCount
 return cause?query.filter(row=>row.outcome===cause.outcome&&blockerLabels(row).has(cause.label)):query
}
function drawTable(){
 const size=Number(el("size").value)
 const pages=Math.max(1,Math.ceil(rows.length/size))
 page=Math.min(pages,Math.max(1,page))
 show("pages","共 "+rows.length+" 条 · 第 "+page+" / "+pages+" 页")
 el("prev").disabled=page===1
 el("next").disabled=page===pages
 const body=document.querySelector<HTMLTableSectionElement>("#results")!
 body.replaceChildren()
 if(!rows.length){
  const empty=body.insertRow().insertCell()
  empty.colSpan=6
  empty.textContent="没有匹配的记录"
 }
 for(const row of rows.slice((page-1)*size,page*size)){
  const tr=body.insertRow()
  const job=tr.insertCell()
  const title=document.createElement(row.cleanUrl?"a":"strong")
  if(title instanceof HTMLAnchorElement){title.href=row.cleanUrl;title.target="_blank"}
  title.textContent=row.title
  const company=document.createElement("small")
  company.textContent=[row.company,row.recruiterName].filter(Boolean).join(" · ")
  job.append(title,company)
  if(manualCheck(row)){
   const note=document.createElement("small")
   note.className="manual"
   note.textContent=unknownReceipt(row)?"发送结果未知，请核对官网会话，不会重发":row.contactIssue?row.contactIssue+"，不自动联系":checkNote
   job.append(note)
  }
  for(const value of [row.city,row.salaryText,row.interview,row.selectedDay?"已选入":row.outcome]){
   tr.insertCell().textContent=value||"未获取"
  }
  const key=row.runId+"/"+row.jobKey
  const toggle=document.createElement("button")
  toggle.textContent=expanded===key?"收起":"详情"
  toggle.onclick=()=>{expanded=expanded===key?"":key;drawTable()}
  tr.insertCell().append(toggle)
  if(expanded===key){
   const cell=body.insertRow().insertCell()
   cell.colSpan=6
   cell.textContent=[row.day,"职位编号 "+row.jobKey,"任务 "+row.runId,row.screeningMode&&"判定时模式 "+row.screeningMode,row.history,row.contactIssue,
    row.recruiterAlias&&row.recruiterAlias===row.recruiterKey?"按公司和招聘者姓名去重":"",
    ...row.reasons,...row.sources,"重复 "+row.repeatCount+" 次"].filter(Boolean).join(" / ")
  }
 }
}
const editable=["floor","ceiling","years","target","words"]
for(const key of editable)el(key).value=cfg[key]??""
function settingsChanged(){
 show("saved","")
 show("settingsError","")
}
const preferences=document.querySelector<HTMLDetailsElement>("#preferences")!
preferences.addEventListener("input",settingsChanged)
const selectedCities=createCityPicker(cfg.cities,settingsChanged)
async function saveSettings(){
 settingsChanged()
 const current=await loadConfig()
 // Never silently switch the profile or overwrite edits from a different popup.
 if(["account","cities",...editable].some(key=>current[key]!==cfg[key])){
  throw new PanelNotice("配置已变更，请重新打开面板后再保存")
 }
 const next={...current}
 try{
  next.cities=selectedCities()
  next.words=el("words").value.trim()
  if(!next.words)throw Error("请填写职位关键词")
  next.floor=el("floor").valueAsNumber
  const max=el("ceiling")
  if(!max.value&&!max.validity.badInput)delete next.ceiling
  else next.ceiling=max.valueAsNumber
  const issue=salaryIssue(next.floor,next.ceiling)
  if(issue)throw Error(issue)
  next.years=el("years").valueAsNumber
  next.target=el("target").valueAsNumber
  if(!Number.isSafeInteger(next.years)||next.years<0)throw Error("经验年限应为非负整数")
  if(!Number.isSafeInteger(next.target)||next.target<1)throw Error("每日目标应为正整数")
  searches(next,"https://www.zhipin.com")
 }catch(e){
  preferences.open=true
  show("settingsError",e.message)
  el("settingsError").scrollIntoView({block:"nearest"})
  return false
 }
 await chrome.storage.local.set({cfg:next})
 cfg=next
 show("saved"," 已保存，下次开始生效")
 groups()
 return true
}
el("from").value=el("to").value=day()
function groups(){
 const plan=searches(cfg,"https://www.zhipin.com")
 show("groups",plan.length+" 个搜索组合 · 按顺序自动搜索")
 show("links","")
 for(const {city,word,url} of plan){
  const a=document.createElement("a")
  a.href=url
  a.target="_blank"
  a.textContent=city+" "+word
  el("links").append(a)
 }
}
function renderQueue(list:any[]){
 const queue=el("queue")
 queue.replaceChildren()
 for(const row of list){
  const article=document.createElement("article")
  const title=document.createElement(row.cleanUrl?"a":"strong")
  if(title instanceof HTMLAnchorElement){title.href=row.cleanUrl;title.target="_blank"}
  title.textContent=[row.selectedDay?"已选入":row.outcome,row.title,row.city,row.salaryText,row.interview].join(" · ")
  const reason=document.createElement("p")
  reason.textContent=[row.jobKey,row.company,...row.reasons,...(row.sources||[]),row.repeatCount?"重复 "+row.repeatCount:""].filter(Boolean).join(" / ")
  article.append(title,reason)
  queue.append(article)
 }
}
const interrupted=()=>["II","!","?"].includes(run?.state)
const canResume=()=>interrupted()&&run.day===day()&&run.accountKey===cfg.account&&
 !!run.runId&&!!run.binding&&typeof run.continuous==="boolean"
let modeKey=""
function modeControls(){
 const running=["RUN","WAIT"].includes(run?.state)
 const paused=canResume()
 // The checkbox is a draft for this binding only. An ended run never authorizes a new one.
 const key=running||paused?[run.runId,run.binding,run.state].join("/"):"new"
 const box=el("continuous")
 if(running||key!==modeKey)box.checked=(running||paused)&&run.continuous===true
 modeKey=key
 box.disabled=running||!!run?.pending
 show("modeHint",paused?"中断前为"+(run.continuous?"自动打招呼":"仅筛选")+(run.pending?"，正在核实回执":""):
  "开启后会联系真实招聘者")
 el("start").hidden=running||paused
 el("start").disabled=running||paused||!!run?.pending
 show("start",box.checked?"开始筛选并打招呼":"开始筛选")
 el("pause").hidden=!running
 el("resume").hidden=!paused
 el("resume").disabled=!paused||!!run?.pending
 show("resume",box.checked?"继续筛选并打招呼":"继续仅筛选")
 el("stop").hidden=!running&&!interrupted()
 el("finish").disabled=!!run?.pending||!!run?.continuous
 el("finish").hidden=!run||el("finish").disabled||run.state==="OFF"||run.day!==day()
}
async function confirmResume(automatic:boolean){
 const dialog=document.querySelector<HTMLDialogElement>("#confirmResume")!
 show("resumeTitle",automatic?"确认继续并自动打招呼？":"确认改为仅筛选？")
 show("resumeNote","上次模式为"+(run.continuous?"自动打招呼":"仅筛选")+"。"+(automatic?
  "继续后会联系符合条件的真实招聘者。今日入选 "+records.today+"，每日目标 "+el("target").value+"。":
  "继续后不会自动联系招聘者。仅筛选的岗位需要手动结算。"))
 show("approveResume",automatic?"确认继续并打招呼":"确认仅筛选")
 dialog.returnValue=""
 dialog.showModal()
 await new Promise<void>(resolve=>dialog.addEventListener("close",()=>resolve(),{once:true}))
 return dialog.returnValue==="confirm"
}
async function refresh(){
 records=await msg("list",{account:cfg.account,from:el("from").value,to:el("to").value})
 run=records.run
 const currentRows=records.rows.filter(row=>row.runId===run?.runId)
 const matches=currentRows.filter(row=>row.outcome==="符合")
 const unresolved=currentRows.filter(row=>row.outcome==="待核实")
 const excluded=currentRows.filter(row=>row.outcome==="排除")
 const needsSettlement=run?.day===day()&&!run.continuous&&["RUN","II","!","?"].includes(run.state)&&matches.some(row=>!row.selectedDay)
 const totals="本轮符合 "+matches.length+"　待核实 "+unresolved.length+"　排除 "+excluded.length
 show("outcomes",currentRows.length?totals+(needsSettlement?"　仅筛选尚未结算，完成后点「结算名单」":""):run?.count?"当前账号和日期范围内没有本轮记录":"")
 const salaries=unresolved.filter(row=>row.reasons.some(reason=>/^薪资|区间跨/.test(reason)))
 const missingDetails=unresolved.filter(row=>row.readError||!row.complete)
 const missingId=currentRows.filter(row=>row.outcome==="符合"&&!row.recruiterKey&&row.cleanUrl)
 const issues=new Map<string,number>()
 for(const row of matches){
  for(const issue of row.contactIssue?.split("、")||[])issues.set(issue,(issues.get(issue)||0)+1)
 }
 const detail=[...issues].sort((a,b)=>b[1]-a[1]).map(([reason,n])=>reason+" "+n)
 show("diagnostics",currentRows.length?["本轮记录 "+currentRows.length,"薪资待核实 "+salaries.length,"详情未确认 "+missingDetails.length,
  "本轮符合无确认记录 "+matches.filter(noConfirmation).length,"发送结果未知 "+currentRows.filter(unknownReceipt).length,
  "符合但沟通状态未知 "+matches.filter(row=>row.history==="未知").length,"符合但缺招聘者标识 "+missingId.length,
  "按公司和姓名识别 "+matches.filter(row=>row.recruiterAlias&&row.recruiterKey===row.recruiterAlias).length,...detail].join(" · "):"")
 const labels={RUN:"运行中",WAIT:"等待回执",II:"已暂停",OFF:"未运行",OK:"已完成","!":"需要处理","?":"待检查"}
 show("state",labels[run?.state]||"未运行")
 show("seen",String(run?.count||0))
 show("selected",records.today+" / "+cfg.target)
 show("sent",String(run?.sent||0))
 const salary=cfg.ceiling?cfg.floor+"–"+cfg.ceiling+" 元/月":"月薪上限至少 "+cfg.floor+" 元"
 show("criteria",splitCities(cfg.cities).join("、")+" · "+salary+" · "+cfg.years+" 年经验")
 const running=run?.state==="RUN"||run?.state==="WAIT"
 el("checkEntry").hidden=running
 if(running)el("probeResult").hidden=true
 modeControls()
 const group=run?.plan?.[run.index]
 const progress=group?(run.index+1)+"/"+run.plan.length+" "+group.city+" "+group.word+" · ":""
 show("native",run?.filterStatus||"")
 const taskTitle=progress.slice(0,-3)||run?.accountKey
 show("step",run?.step==="已暂停"||running&&progress?taskTitle:run?.step||"打开 BOSS 职位列表，开始筛选")
 if(running&&progress)show("last",run.step+" · "+(run.last||""))
 show("counts","本轮浏览 "+(run?.count||0)+" · 初筛排除 "+(run?.screened||0)+" · 重复 "+(run?.repeats||0)+" · 目标 "+(run?.cfg.target||cfg.target))
 show("timing","心跳 "+time(run?.heartbeatAt)+"　进展 "+time(run?.progressAt)+"　保存 "+time(run?.savedAt))
 if(!running||!progress)show("last",run?.last||"")
 drawRecords()
 renderQueue(records.queue)
}
function drawRecords(){
 const filter=el("filter").value
 rows=records.rows.filter(j=>filter==="全部"||j.outcome===filter||filter==="重复"&&j.repeatCount||filter==="已选入"&&j.selectedDay||
  filter==="需核实沟通"&&manualCheck(j)||filter==="本轮符合无确认记录"&&j.runId===run?.runId&&noConfirmation(j))
 rows.sort((a,b)=>Number(!!b.selectedDay)-Number(!!a.selectedDay)||a.rank-b.rank||a.firstQueuedAt-b.firstQueuedAt)
 const keyword=el("keyword").value.trim().toLowerCase()
 if(keyword)rows=rows.filter(j=>[j.title,j.company,j.recruiterName,j.city,j.jobKey].join(" ").toLowerCase().includes(keyword))
 rows=filterByCause(rows)
 show("stats",["已选入","符合","待核实","排除"].map(label=>label+" "+rows.filter(j=>label==="已选入"?j.selectedDay:j.outcome===label).length).join("　"))
 drawTable()
}
async function action(id:string){
 if(id==="probe"){
  show("error","")
  el("probeResult").hidden=true
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
  if(!isJobPage(tab.url||"")||!new URL(tab.url!).pathname.startsWith("/web/geek/job"))throw new PanelNotice("请打开 BOSS 职位列表并选中一个职位")
  const [probe]=await chrome.scripting.executeScript({target:{tabId:tab.id!},func:observe,args:["probe",false,null,true]})
  show("probeResult",probe?.result||"无法检测，请刷新职位列表后重试")
  el("probeResult").hidden=false
  return
 }
 const dialog=document.querySelector<HTMLDialogElement>("#confirmClear")!
 if(id==="cancelClear"){dialog.close();return}
 if(id==="clear"){
  await refresh()
  if(!el("stop").hidden||run?.pending)throw new PanelNotice("请先在筛选操作页停止任务，再清理数据")
  if(!records.runCount&&!records.count){
   const logs=await readLogs({account:cfg.account,from:"1970-01-01",to:day()},params=>msg("logs",params))
   if(!logs.events.length)throw new PanelNotice(logs.warning||"当前账号暂无可清理的记录")
  }
  dialog.dataset.snapshot=JSON.stringify({account:cfg.account,count:records.count,runs:records.runCount})
  show("scope",cfg.account+" · "+records.count+" 条岗位记录，"+records.runCount+" 个任务。范围包括当前查询之外的记录。")
  dialog.showModal()
  return
 }
 if(id==="deleteRecords"){
  dialog.close()
  const result=await msg("clear",JSON.parse(dialog.dataset.snapshot!))
  show("error","已清理 "+result.removed+" 条岗位记录"+(result.warning?"，"+result.warning:""))
  cause=undefined
  page=1
  return refresh()
 }
 if(id==="control"||id==="data"||id==="logs"){
  el("settings").hidden=id!=="control"
  el("records").hidden=id!=="data"
  el("logPanel").hidden=id!=="logs"
  for(const tab of ["control","data","logs"])el(tab).setAttribute("aria-pressed",String(tab===id))
  window.scrollTo(0,0)
  show("error","")
  return id==="logs"?refreshLogs():refresh()
 }
 if(id==="next"||id==="prev"){
  page+=id==="next"?1:-1
  return drawTable()
 }
 if(["query","week","today"].includes(id))page=1
 if(["week","today","start","resume","save"].includes(id))cause=undefined
 show("error","")
 if(id==="save"&&!await saveSettings())return
 if(id==="start"||id==="resume"){
  if(["RUN","WAIT"].includes(run?.state))throw new PanelNotice("请先暂停当前任务")
  const resume=id==="resume"
  if(resume!==canResume()||run?.pending)throw new PanelNotice("请重新打开面板核对任务状态")
  const continuous=el("continuous").checked
  const previous=resume?{runId:run.runId,binding:run.binding}:undefined
  const confirmed=resume&&(run.continuous||continuous)
  if(confirmed&&!await confirmResume(continuous))return
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
  if(tab?.id==null||!isJobPage(tab.url||""))throw new PanelNotice("请先打开 BOSS 直聘职位列表或详情页")
  const url=new URL(tab.url!)
  if(continuous&&!/^\/web\/geek\/jobs?\/?$/.test(url.pathname))throw new PanelNotice("连续模式请在职位列表页启动")
  if(!await saveSettings())return
  const origin=url.pathname.startsWith("/web/geek/job")?url.origin:""
  const result=await msg("start",{cfg,continuous,origin,tab:tab.id,resume,...previous,confirmed})
  if(result.run.state!=="RUN")return refresh()
  if(!origin){
   try{await chrome.scripting.executeScript({target:{tabId:tab.id!},func:observe,args:[result.run.binding,continuous]})}
   catch(e){await msg("error",{reason:"页面授权失效，请重新绑定",source:"页面加载",
    trigger:"executeScript",detail:String(e),stack:e?.stack})}
  }
  el("from").value=el("to").value=day()
 }
 if(["pause","stop","finish"].includes(id))await msg(id,{cfg})
 if(id==="today"||id==="week"){
  el("to").value=day()
  el("from").value=day(Date.now()-(id==="week"?6:0)*86400000)
 }
 await refresh()
 if(id==="excel"){
  const module=await import("./export.js")
  await module.download(records,rows)
 }
}
for(const button of document.querySelectorAll<HTMLButtonElement>("button[id]:not(#logPanel button,#confirmResume button)"))button.onclick=()=>action(button.id).catch(e=>panelError(e,button.id))
const update=()=>refresh().catch(e=>panelError(e,"刷新面板"))
for(const key of ["filter","size","from","to"])el(key).onchange=()=>{if(key!=="size")cause=undefined;page=1;update()}
el("keyword").oninput=()=>{page=1;update()}
try{groups()}catch(e){show("settingsError",e.message)}
try{
 await refresh()
 if(run?.continuous&&run.state==="!"&&run.accountKey===cfg.account&&run.step?.startsWith("发送结果未知")){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
  if(tab?.id===run.tabId&&isJobPage(tab.url||"")){
   const result=await msg("reconcile",{runId:run.runId,account:cfg.account,tab:tab.id})
   if(result.run?.state!=="!")await refresh()
  }
 }
}catch(e){panelError(e,"打开面板")}
el("continuous").onchange=modeControls
setInterval(()=>{if(el("logPanel").hidden&&(run?.pending||["RUN","WAIT"].includes(run?.state)))update()},4000)
navigator.storage.estimate().then(s=>show("space","扩展存储估算 "+(s.usage!/1048576).toFixed(2)+" MB / "+Math.round(s.quota!/1048576)+" MB")).catch(()=>show("space","容量未知"))
