import {defaults,day,judge} from "./rules.js"
import {searches} from "./rules.js"
import {observe,isJobPage} from "./reader.js"
const el=(id:string)=>document.getElementById(id) as HTMLInputElement
const show=(id:string,value:string)=>el(id).textContent=value
const time=(ms:number)=>ms?new Date(ms).toLocaleTimeString("zh-CN",{timeZone:"Asia/Shanghai"}):"—"
async function msg(type:string,data={}){
 const result=await chrome.runtime.sendMessage({type,...data})
 if(result?.error) throw Error(result.error)
 return result
}
let cfg={...defaults,...(await chrome.storage.local.get("cfg")).cfg}
let run:any,records:any,rows:any[]=[],page=1
let expanded=""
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
   cell.textContent=[row.day,row.jobKey,row.history,...row.reasons,...row.sources,"重复 "+row.repeatCount+" 次"].join(" / ")
  }
 }
}
for(const key of Object.keys(defaults)) el(key).value=cfg[key]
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
function render(id:string,list:any[]){
 show(id,"")
 for(const row of list){
  const article=document.createElement("article")
  const title=document.createElement(row.cleanUrl?"a":"strong")
  if(title instanceof HTMLAnchorElement){title.href=row.cleanUrl;title.target="_blank"}
  title.textContent=[row.selectedDay?"已选入":row.outcome,row.title,row.city,row.salaryText,row.interview].join(" · ")
  const reason=document.createElement("p")
  reason.textContent=[row.jobKey,row.company,...row.reasons,...(row.sources||[]),row.repeatCount?"重复 "+row.repeatCount:""].filter(Boolean).join(" / ")
  article.append(title,reason)
  el(id).append(article)
 }
}
async function refresh(){
 records=await msg("list",{account:cfg.account,from:el("from").value,to:el("to").value})
 run=records.run
 const currentRows=records.rows.filter(row=>row.runId===run?.runId)
 const unresolved=currentRows.filter(row=>row.outcome==="待核实")
 const salaries=unresolved.filter(row=>row.reasons.some(reason=>/^薪资|区间跨/.test(reason)))
 const missingDetails=unresolved.filter(row=>row.readError||!row.complete)
 const missingId=currentRows.filter(row=>row.outcome==="符合"&&!row.recruiterKey&&row.cleanUrl)
 show("diagnostics",currentRows.length?"当前查询内本轮记录 "+currentRows.length+" · 薪资待核实 "+salaries.length+" · 详情未确认 "+missingDetails.length+" · 符合但缺招聘者标识 "+missingId.length:"")
 const labels={RUN:"运行中",WAIT:"等待回执",II:"已暂停",OFF:"未运行",OK:"已完成","!":"需要处理","?":"待检查"}
 show("state",labels[run?.state]||"未运行")
 show("seen",String(run?.count||0))
 show("selected",records.today+" / "+cfg.target)
 show("sent",String(run?.sent||0))
 show("criteria",cfg.cities+" · "+cfg.floor+" 元起 · "+cfg.years+" 年经验")
 const running=run?.state==="RUN"||run?.state==="WAIT"
 el("finish").disabled=run?.state==="WAIT"||!!run?.continuous
 el("continuous").disabled=running
 if(running)el("continuous").checked=!!run.continuous
 el("start").disabled=running
 show("start",running?(run.continuous?"连续处理中":"筛选中"):el("continuous").checked?"开始筛选并打招呼":"开始筛选")
 el("pause").disabled=!running
 el("resume").disabled=!["II","!","?"].includes(run?.state)
 el("start").hidden=running
 el("pause").hidden=!running
 el("resume").hidden=el("resume").disabled
 el("stop").hidden=!running&&el("resume").disabled
 el("finish").hidden=!run||el("finish").disabled||run.state==="OFF"
 const group=run?.plan?.[run.index]
 const progress=group?(run.index+1)+"/"+run.plan.length+" "+group.city+" "+group.word+" · ":""
 show("native",run?.filterStatus||"")
 const taskTitle=progress.slice(0,-3)||run?.accountKey
 show("step",run?.step==="已暂停"||running&&progress?taskTitle:run?.step||"打开 BOSS 职位列表，开始筛选")
 if(running&&progress)show("last",run.step+" · "+(run.last||""))
 show("counts","本轮浏览 "+(run?.count||0)+" · 初筛排除 "+(run?.screened||0)+" · 重复 "+(run?.repeats||0)+" · 目标 "+(run?.cfg.target||cfg.target))
 show("timing","心跳 "+time(run?.heartbeatAt)+"　进展 "+time(run?.progressAt)+"　保存 "+time(run?.savedAt))
 if(!running||!progress)show("last",run?.last||"")
 const filter=el("filter").value
 rows=records.rows.filter(j=>filter==="全部"||j.outcome===filter||filter==="重复"&&j.repeatCount||filter==="已选入"&&j.selectedDay)
 rows.sort((a,b)=>Number(!!b.selectedDay)-Number(!!a.selectedDay)||a.rank-b.rank||a.firstQueuedAt-b.firstQueuedAt)
 const keyword=el("keyword").value.trim().toLowerCase()
 if(keyword)rows=rows.filter(j=>[j.title,j.company,j.recruiterName,j.city,j.jobKey].join(" ").toLowerCase().includes(keyword))
 show("stats",["已选入","符合","待核实","排除"].map(label=>label+" "+rows.filter(j=>label==="已选入"?j.selectedDay:j.outcome===label).length).join("　"))
 drawTable()
 render("queue",records.queue)
}
function parse(strict=false){
 return el("input").value.trim().split(/\r?\n/).filter(Boolean).map((line,index)=>{
  let [jobKey,title,company,city,salaryText,history,...rest]=line.split(/[|｜]/).map(x=>x.trim())
  if(!rest.length&&!strict){
   jobKey="test"+index
   title="试筛"
   city=cfg.cities.split(/\s+/).find(c=>line.includes(c))||""
   salaryText=line.match(/\d+(?:\.\d+)?(?:[-~]\d+)?[kK万千]/)?.[0]||""
   history="未联系"
   rest=[line]
  }
  if(!/^[\w-]+$/.test(jobKey)||!title||!rest.join("").trim())throw Error("第 "+(index+1)+" 行格式不完整")
  return {jobKey,title,company,city,salaryText,history:["未联系","已联系"].includes(history)?history:"未知",body:rest.join(" "),complete:true,source:"手工录入",cleanUrl:""}
 })
}
async function action(id:string){
 const dialog=document.querySelector<HTMLDialogElement>("#confirmClear")!
 if(id==="cancelClear"){dialog.close();return}
 if(id==="clear"){
  await refresh()
  if(!el("stop").hidden||run?.pending)throw Error("请先在筛选操作页停止任务，再清理数据")
  if(!records.runCount&&!records.count)throw Error("当前账号暂无可清理的记录")
  dialog.dataset.snapshot=JSON.stringify({account:cfg.account,count:records.count,runs:records.runCount})
  show("scope",cfg.account+" · "+records.count+" 条岗位记录，"+records.runCount+" 个任务。范围包括当前查询之外的记录。")
  dialog.showModal()
  return
 }
 if(id==="deleteRecords"){
  dialog.close()
  const result=await msg("clear",JSON.parse(dialog.dataset.snapshot!))
  show("error","已清理 "+result.removed+" 条岗位记录")
  page=1
  return refresh()
 }
 if(id==="control"||id==="data"){
  el("settings").hidden=id==="data"
  el("records").hidden=id==="control"
  for(const tab of ["control","data"])el(tab).setAttribute("aria-pressed",String(tab===id))
  window.scrollTo(0,0)
  return refresh()
 }
 if(id==="next"||id==="prev"){
  page+=id==="next"?1:-1
  return drawTable()
 }
 if(["query","week","today"].includes(id))page=1
 show("error","")
 if(id==="save"||id==="start"||id==="resume"){
  const next={...cfg}
  for(const key of Object.keys(defaults)){
   const v=el(key).value.trim()
   if(!v)throw Error("请补全配置")
   next[key]=typeof defaults[key]==="number"?Number(v):v
  }
  if(![next.target,next.floor,next.years].every(n=>Number.isSafeInteger(n)&&n>=0)||!next.target)throw Error("请检查数字范围")
  searches(next,"https://www.zhipin.com")
  cfg=next
  await chrome.storage.local.set({cfg})
  show("saved"," 已保存，下次开始生效")
  groups()
 }
 if(id==="sample")el("input").value="demo01 | Java工程师 | 示例公司 | 杭州 | 9-15K | 未联系 | 双休，Java接口开发，与客户确认方案，可视频面试\n"+"demo02 | MES开发 | 示例公司 | 上海 | 6-10K | 未联系 | 双休，Java功能开发，客户现场调研"
 if(id==="try")render("preview",parse().map(j=>({...j,...judge(j,cfg)})))
 if(["start","resume","import"].includes(id)){
  const manual=id==="import"
  const jobs=manual?parse(true):[]
  if(manual&&(!jobs.length||jobs.some(j=>/^demo/.test(j.jobKey))))throw Error("请先填入真实岗位，示例仅用于试筛")
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
  if(!manual&&!isJobPage(tab.url||""))throw Error("请先打开 BOSS 直聘职位列表或详情页")
  if(["RUN","WAIT"].includes(run?.state))throw Error("请先暂停当前任务")
  const continuous=!manual&&el("continuous").checked
  if(continuous&&!/^\/web\/geek\/jobs?\/?$/.test(new URL(tab.url!).pathname))throw Error("连续模式请在职位列表页启动")
  const origin=!manual&&new URL(tab.url!).pathname.startsWith("/web/geek/job")?new URL(tab.url!).origin:""
  const result=await msg("start",{cfg,continuous,origin,tab:manual?-1:tab.id,resume:id!=="start"})
  if(result.run.state!=="RUN")return refresh()
  if(manual){
   await msg("batch",{jobs})
   await msg("pause")
  }else if(!origin){
   try{await chrome.scripting.executeScript({target:{tabId:tab.id!},func:observe,args:[result.run.binding,continuous]})}
   catch{await msg("error",{reason:"页面授权失效，请重新绑定"})}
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
for(const button of document.querySelectorAll("button"))button.onclick=()=>action(button.id).catch(e=>show("error",e.message))
for(const key of ["filter","size","from","to"])el(key).onchange=()=>{page=1;refresh()}
el("keyword").oninput=()=>{page=1;refresh()}
groups()
await refresh()
el("continuous").onchange=()=>refresh()
setInterval(()=>{if(["RUN","WAIT"].includes(run?.state))refresh()},4000)
navigator.storage.estimate().then(s=>show("space","扩展存储估算 "+(s.usage!/1048576).toFixed(2)+" MB / "+Math.round(s.quota!/1048576)+" MB")).catch(()=>show("space","容量未知"))
