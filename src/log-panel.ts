import {day} from "./rules.js"
import {readLogs} from "./run-log.js"

type Entry={
 eventId:string,runId:string,day:string,occurredAt:number,level:"error"|"warn"|"info",
 code:string,source:string,reason:string,detail?:string,stack?:string,
 context?:{step?:string,mode?:string,heartbeatAt?:number,progressAt?:number,
  count?:number,repeats?:number,group?:string,trigger?:string}
}
type Query={account:string,from:string,to:string}
const levels={error:"错误",warn:"警告",info:"信息"}
const clock=new Intl.DateTimeFormat("zh-CN",{dateStyle:"short",timeStyle:"medium",timeZone:"Asia/Shanghai"})
const stamp=(ms?:number)=>ms?clock.format(ms):""
const pageSize=50

function context(entry:Entry){
 const c=entry.context||{}
 return [
  ["任务",entry.runId],["状态",entry.code],["触发条件",c.trigger],["模式",c.mode],
  ["搜索组合",c.group],["步骤",c.step],["心跳",stamp(c.heartbeatAt)],["进展",stamp(c.progressAt)],
  ["浏览",c.count],["重复",c.repeats],["详情",entry.detail],["调用栈",entry.stack]
 ].filter(([,v])=>v!=null&&v!=="").map(parts=>parts.join("  ")).join("\n")
}

function logRow(entry:Entry){
 const row=document.createElement("details")
 row.dataset.id=entry.eventId
 const summary=document.createElement("summary")
 const body=document.createElement("span")
 const header=document.createElement("span")
 header.className="logHeader"
 const badge=document.createElement("b")
 badge.className=entry.level
 badge.textContent=levels[entry.level]
 header.append(badge,stamp(entry.occurredAt)+" · "+entry.source)
 body.append(header,entry.reason)
 summary.append(body)
 const details=document.createElement("pre")
 details.textContent=context(entry)
 row.append(summary,details)
 return row
}

export function createLogPanel(account:()=>string,query:(params:Query)=>Promise<unknown>){
 const input=(id:string)=>document.getElementById(id) as HTMLInputElement
 const from=input("logFrom"),to=input("logTo"),level=input("logLevel"),keyword=input("logKeyword")
 const rows=document.getElementById("logRows")!
 const warning=input("logWarning"),status=input("logStatus"),download=input("logExport")
 const now=Date.now()
 from.value=day(now-6*86400000)
 to.value=day(now)
 let events:Entry[]=[],matches:Entry[]=[]
 let requestId=0,shown=0,scope="",loading=false

 function appendRows(limit:number){
  const fragment=document.createDocumentFragment()
  while(shown<Math.min(limit,matches.length))fragment.append(logRow(matches[shown++]))
  if(shown<matches.length){
   const more=document.createElement("button")
   more.textContent="显示更多（已展示 "+shown+" 条）"
   more.onclick=()=>{more.remove();appendRows(shown+pageSize)}
   fragment.append(more)
  }
  rows.append(fragment)
 }
 function render(preserve=false){
  const term=keyword.value.trim().toLowerCase()
  matches=events.filter(e=>{
   if(level.value==="issues"?e.level==="info":level.value!=="all"&&level.value!==e.level)return false
   return !term||[e.reason,e.source,context(e)].join(" ").toLowerCase().includes(term)
  })
  download.disabled=loading||!matches.length
  status.textContent=loading?"正在读取…":"匹配 "+matches.length+" / "+events.length+" 条"
  // Keep the same event in view if refreshing inserts newer entries at the top.
  const top=rows.scrollTop
  const viewport=rows.getBoundingClientRect().top
  const visible=preserve&&top>0?[...rows.querySelectorAll("details")].find(r=>r.getBoundingClientRect().bottom>viewport):null
  const offset=visible?.getBoundingClientRect().top
  const expanded=new Set(preserve?[...rows.querySelectorAll("details[open]")].map(r=>r.getAttribute("data-id")):[])
  const index=visible?matches.findIndex(e=>e.eventId===visible.dataset.id):-1
  const limit=preserve?Math.max(pageSize,shown,index+pageSize):pageSize
  shown=0
  rows.replaceChildren()
  if(!matches.length){
   const empty=document.createElement("p")
   empty.textContent=!events.length?"当前日期范围内暂无日志。":term?"没有匹配的日志，请调整关键词或级别。":"没有符合筛选条件的日志，可切换到全部级别查看。"
   rows.append(empty)
   return
  }
  appendRows(limit)
  for(const row of rows.querySelectorAll("details"))row.open=expanded.has(row.dataset.id)
  rows.scrollTop=preserve?top:0
  if(index>=0)rows.scrollTop+=rows.children[index].getBoundingClientRect().top-offset
 }
 async function refresh(){
  const id=++requestId
  const params={account:account(),from:from.value,to:to.value}
  const next=JSON.stringify(params)
  if(next!==scope){
   scope=next
   events=matches=[]
   shown=0
   rows.replaceChildren()
  }
  input("logAccount").textContent=params.account+" · 北京时间 · 最新在前"
  warning.textContent=""
  download.disabled=true
  loading=false
  if(!params.from||!params.to||params.from>params.to){
   status.textContent=""
   warning.textContent="请填写完整日期，开始日期不能晚于结束日期。"
   return
  }
  loading=true
  status.textContent="正在读取…"
  try{
   const result=await readLogs(params,query)
   if(id!==requestId||input("logPanel").hidden)return
   loading=false
   events=result.events
   warning.textContent=result.warning||""
   render(true)
  }catch(e){
   if(id!==requestId)return
   loading=false
   status.textContent="读取失败"
   warning.textContent=(events.length?"仍显示上次读取的日志。":"")+"无法读取日志，请重试。"+e.message
   download.disabled=!matches.length
  }
 }
 from.onchange=to.onchange=()=>refresh()
 level.onchange=keyword.oninput=()=>render()
 input("logRefresh").onclick=()=>refresh()
 download.onclick=()=>{
  if(loading||!matches.length)return
  try{
   const url=URL.createObjectURL(new Blob([JSON.stringify(matches,null,2)],{type:"application/json"}))
   const link=document.createElement("a")
   link.href=url
   link.download="运行日志_"+from.value+"_"+to.value+".json"
   link.click()
   setTimeout(()=>URL.revokeObjectURL(url),30000)
  }catch(e){warning.textContent="导出失败。"+e.message}
 }
 return refresh
}
