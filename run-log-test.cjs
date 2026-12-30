// node run-log-test.cjs — 仅使用内存数据库和模拟扩展消息，不启动浏览器。
const assert=require("node:assert/strict")
const fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript")
const {indexedDB,IDBKeyRange,IDBFactory}=require("fake-indexeddb")
const today="2026-12-30"
let now=Date.parse(today+"T12:00:00+08:00"),receive,tabUpdated
class Clock extends Date{
 constructor(...args){super(...(args.length?args:[now]))}
 static now(){return now}
}
const noop=()=>{},listener={addListener:noop},memory={}
const chrome={
 runtime:{getURL:path=>"chrome-extension://test/"+path,onMessage:{addListener:fn=>receive=fn},onStartup:listener,onInstalled:listener},
 action:{setBadgeText:noop,setBadgeBackgroundColor:noop},notifications:{create:noop},
 alarms:{get:async()=>true,clear:noop,onAlarm:listener},tabs:{onRemoved:listener,onUpdated:{addListener:fn=>tabUpdated=fn}},
 storage:{local:{
  async get(key){return structuredClone(typeof key==="string"?{[key]:memory[key]}:{...key,...memory})},
  async set(values){Object.assign(memory,structuredClone(values))},
  async remove(key){for(const k of [].concat(key))delete memory[k]}
 }}
}
const context=vm.createContext({chrome,indexedDB,IDBKeyRange,console,Date:Clock,crypto:require("node:crypto"),URL,structuredClone})
const modules=new Map()
function load(name){
 if(modules.has(name))return modules.get(name)
 assert.match(name,/^\.\/[\w-]+\.js$/)
 const file=__dirname+"/src/"+name.slice(2,-3)+".ts"
 const compilerOptions={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
 const {outputText}=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions})
 const exports={}
 modules.set(name,exports)
 vm.runInContext("(function(exports,require){"+outputText+"\n})",context,{filename:file})(exports,load)
 return exports
}
load("./worker.js")
const panel={url:chrome.runtime.getURL("panel.html")}
const send=(m,sender=panel)=>new Promise(resolve=>assert.equal(receive(m,sender,resolve),true))
const page=(run,type,data={})=>send({type,id:run.binding,...data},{tab:{id:45},frameId:0})
const logs=async(account,day=today)=>(await send({type:"logs",account,from:day,to:day})).events
const resume=run=>({resume:true,runId:run.runId,binding:run.binding})
async function start(account){
 const cfg={account,cities:"杭州",words:"Java",floor:7000,years:3,target:5}
 const {run}=await send({type:"start",tab:45,cfg,continuous:false})
 assert.equal(run.state,"RUN")
 return run
}
async function addLegacy(run){
 const request=indexedDB.open("boss_job_helper")
 const db=await new Promise((ok,fail)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>fail(request.error)})
 const tx=db.transaction("events","readwrite")
 const legacy={eventId:"legacy",runId:run.runId,day:today,occurredAt:now,code:"RUN",reason:"旧记录"}
 tx.objectStore("events").add({...legacy,stack:"token=PRIVATE_VALUE",extra:"PRIVATE_VALUE",
  context:{step:"https://test.local/?token=PRIVATE_VALUE",progressAt:1e30}})
 tx.objectStore("events").add({...legacy,eventId:"invalid",reason:{bad:true}})
 await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=()=>fail(tx.error)})
 db.close()
}
async function checkCompatibility(){
 const {readLogs}=load("./run-log.js")
 const params={account:"A",from:today,to:today}
 const empty=await readLogs(params,async()=>({events:[]}))
 assert.equal(empty.events.length,0,"有效的空数组不应回退到本地数据")
 const valid={eventId:"remote",code:"!",reason:"服务异常",occurredAt:now}
 const partial=await readLogs(params,async()=>({events:[valid,null,{...valid,accountKey:"B"}]}))
 assert.equal(partial.events.length,1)
 assert.equal(partial.events[0].level,"error")
 assert.match(partial.warning,/跳过/)
 for(const response of [null,false,undefined,{run:{}},{events:{}},{events:[null]}]){
  const result=await readLogs(params,async()=>response)
  assert.match(result.warning,/直接读取本地记录/)
  assert.match(result.warning,/跳过 1 条损坏/)
  const legacy=result.events.find(e=>e.eventId==="legacy")
  assert.ok(legacy&&legacy.context.progressAt===undefined)
  assert.ok(result.events.some(e=>e.source==="后台任务"),"本地读取仍合并备用异常记录")
  assert.doesNotMatch(JSON.stringify(result.events),/PRIVATE_VALUE|accountKey/)
 }
 const other=await readLogs({...params,account:"B"},async()=>{throw Error("消息通道断开")})
 assert.ok(other.events.length&&!other.events.some(e=>e.eventId==="legacy"||e.source==="后台任务"))
 const earlier=await readLogs({...params,from:"2026-12-29",to:"2026-12-29"},async()=>null)
 assert.equal(earlier.events.length,0)
 // A failed lookup must not create an empty database, even without databases().
 const blank=new IDBFactory()
 try{
  for(const factory of [blank,{open:blank.open.bind(blank)}]){
   context.indexedDB=factory
   await assert.rejects(readLogs({...params,account:"B"},async()=>null),/无法读取本地数据库/)
   assert.equal((await blank.databases()).length,0)
  }
 }finally{context.indexedDB=indexedDB}
}
async function checkSettingsCompatibility(){
 const account="保留原配置"
 const cfg={account,cities:"杭州    上海 杭州",words:"Java",floor:7000,years:3,target:50}
 const begin=(options,previous)=>send({type:"start",tab:45,cfg:{...cfg,...options},continuous:false,
  ...previous&&resume(previous)})
 const {run}=await begin({})
 const job={jobKey:"first",title:"Java",company:"测试",city:"杭州",history:"未联系",
  salaryText:"13-18K",body:"Java开发",complete:true,source:"模拟页面",cleanUrl:""}
 await page(run,"batch",{jobs:[job]})
 const list=account=>send({type:"list",account,from:"2000-01-01",to:"2100-01-01"})
 assert.equal((await list("其他账号")).run,undefined)
 assert.ok((await send({type:"stop",cfg:{...cfg,account:"其他账号"}})).error)
 assert.equal((await list(account)).run.state,"RUN")
 await send({type:"pause",cfg})
 assert.ok((await begin({ceiling:6999})).error)
 const resumed=await begin({ceiling:null,cities:"杭州 上海",target:60},run)
 assert.equal(resumed.run.runId,run.runId)
 assert.equal(resumed.run.cfg.target,60)
 await send({type:"pause",cfg})
 assert.ok((await begin({ceiling:12000},resumed.run)).error,"修改薪资规则不能静默新建任务")
 assert.equal((await list(account)).runCount,1)
 const bounded=await begin({ceiling:12000})
 assert.notEqual(bounded.run.runId,run.runId)
 assert.equal(await page(bounded.run,"screen",{job}),"SKIP")
 await page(bounded.run,"batch",{jobs:[{...job,jobKey:"touch",salaryText:"12-18K"}]})
 const {rows}=await list(account)
 assert.equal(rows.find(row=>row.runId===run.runId).outcome,"符合")
 assert.equal(rows.find(row=>row.runId===bounded.run.runId&&row.jobKey==="first").outcome,"排除")
 assert.equal(rows.find(row=>row.jobKey==="touch").outcome,"符合")
 await send({type:"pause",cfg})
 assert.ok((await begin({},bounded.run)).error)
 const cleared=await begin({})
 assert.notEqual(cleared.run.runId,bounded.run.runId)
 assert.equal((await list(account)).count,3)
 await send({type:"stop",cfg})
}
async function checkResume(){
 const cfg={account:"模拟离页",cities:"杭州 苏州 上海",words:"Java MES",floor:7000,ceiling:12000,years:3,target:50}
 const task={type:"start",tab:45,origin:"https://www.zhipin.com",cfg,continuous:true}
 const visits=[],injections=[],calls=[]
 let receipt
 chrome.tabs.update=async(tab,{url})=>visits.push(url)
 chrome.scripting={executeScript:async({args})=>injections.push(args[1])}
 chrome.tabs.sendMessage=(tab,message)=>{
  calls.push(message.jobKey)
  return message.jobKey==="uncertain"?new Promise(resolve=>{receipt=resolve}):Promise.resolve("confirmed")
 }
 const {run:first}=await send(task)
 const inspect=()=>send({type:"list",account:cfg.account,from:first.day,to:first.day})
 const navigate=async(url=visits.at(-1))=>{
  tabUpdated(45,{status:"loading"},{url})
  tabUpdated(45,{status:"complete"},{url})
  return (await inspect()).run
 }
 const submit=(run,jobKey,recruiterKey=jobKey,recruiterAlias="alias-"+jobKey)=>page(run,"batch",{jobs:[{
  jobKey,recruiterKey,recruiterAlias,title:"Java",body:"Java开发",company:"模拟公司",city:"杭州",salaryText:"8-10K",
  source:"模拟页面",cleanUrl:"",complete:true,detail:true,history:"未联系"
 }]})
 await navigate()
 const away=await navigate(task.origin+"/web/geek/chat")
 assert.deepEqual([away.state,away.continuous],["!",true])
 assert.match(away.step,/离开职位搜索页/)
 assert.equal((await navigate()).state,"!","返回职位页不能自动继续")
 assert.equal(await submit(first,"stale"),false)
 const request={...task,...resume(away),confirmed:true}
 for(const override of [
  {confirmed:undefined},{confirmed:"true"},{continuous:false,confirmed:false},{continuous:undefined},
  {runId:undefined},{runId:"旧任务"},{binding:undefined},{binding:"旧页面"},{cfg:{...cfg,account:"其他账号"}}
 ])assert.ok((await send({...request,...override})).error,JSON.stringify(override))
 const unchanged=await inspect()
 assert.deepEqual([unchanged.runCount,unchanged.run.state,unchanged.run.continuous,unchanged.run.binding],[1,"!",true,first.binding])
 assert.deepEqual([visits.length,injections,calls],[1,[true],[]])

 const {run:again}=await send(request)
 assert.equal(again.runId,first.runId)
 assert.notEqual(again.binding,first.binding)
 await navigate()
 assert.equal(await submit(first,"stale"),false)
 await send({type:"pause",cfg})
 assert.ok((await send(request)).error,"同一任务上次绑定的确认已失效")
 const {run:screen}=await send({...task,...resume(again),continuous:false,confirmed:true})
 await navigate()
 assert.equal(await submit(screen,"screen-only"),"RUN")
 assert.equal(calls.length,0)
 await send({type:"pause",cfg})
 const enable={...task,...resume(screen)}
 assert.ok((await send(enable)).error,"仅筛选不能未经确认升级为自动打招呼")
 assert.equal((await inspect()).run.continuous,false)
 const {run:auto}=await send({...enable,confirmed:true})
 await navigate()
 assert.deepEqual(injections,[true,true,false,true])
 assert.equal(await submit(auto,"confirmed"),"WAIT")
 const mixed=await inspect()
 assert.deepEqual([mixed.rows.filter(row=>row.outcome==="符合").length,mixed.run.sent,mixed.today],[2,1,1])
 assert.deepEqual(calls,["confirmed"],"切换模式时不补发旧名单")
 const changes=(await logs(cfg.account,first.day)).filter(e=>e.context.trigger==="resume")
 assert.ok(changes.some(e=>e.context.mode==="仅筛选"&&e.detail.includes("切换")))
 assert.ok(changes.some(e=>e.context.mode===auto.mode&&e.detail.includes("切换")))

 assert.equal(await submit(auto,"uncertain"),"WAIT")
 await send({type:"pause",cfg})
 assert.ok((await send({...task,...resume(auto),confirmed:true})).error,"等待回执期间不能继续")
 receipt("unknown")
 await new Promise(resolve=>setImmediate(resolve))
 const paused=await inspect()
 assert.deepEqual([paused.run.state,paused.run.sent,paused.today,paused.run.pending],["II",1,2,undefined])
 assert.match(paused.rows.find(row=>row.jobKey==="uncertain").history,/发送结果未知/)
 assert.ok((await logs(cfg.account,first.day)).some(e=>e.level==="error"&&e.source==="发送回执"&&/发送结果未知/.test(e.reason)))
 const {run:back}=await send({...task,...resume(paused.run),confirmed:true})
 await navigate()
 assert.equal(await submit(back,"uncertain","different"),"RUN")
 assert.equal(await submit(back,"by-id","uncertain"),"RUN")
 assert.equal(await submit(back,"by-alias","new","alias-uncertain"),"RUN")
 assert.deepEqual(calls,["confirmed","uncertain"])
 assert.equal((await inspect()).today,2)
 await send({type:"pause",cfg})
 now+=86400000
 assert.ok((await send({...task,...resume(back),confirmed:true})).error,"跨日不继承旧授权")
 assert.equal((await inspect()).runCount,1)
}
async function check(){
 const first=await start("A")
 now+=100
 await addLegacy(first)
 now+=100
 const diagnostic={source:"reader",trigger:"scan",reason:"页面异常",stack:"Error: 页面异常\n at https://www.zhipin.com/job?token=PRIVATE_VALUE:1:2"}
 await page(first,"diagnostic",diagnostic)
 const events=await logs("A")
 assert.ok(events.some(e=>e.reason==="旧记录"&&e.level==="info"))
 const hashPanel={url:panel.url+"?view=history#logs",tab:{id:99}}
 const viaPanel=await send({type:"logs",account:"A",from:today,to:today},hashPanel)
 assert.ok(viaPanel.events.some(e=>e.eventId==="legacy"))
 assert.ok(events.some(e=>e.reason.includes("页面异常")&&e.stack))
 assert.doesNotMatch(JSON.stringify(events),/PRIVATE_VALUE/)
 assert.ok(events.every((e,i)=>!i||events[i-1].occurredAt>=e.occurredAt))
 const {run}=await send({type:"list",account:"A",from:today,to:today})
 for(const key of ["state","step","count","heartbeatAt","progressAt"])assert.equal(run[key],first[key])

 now=first.heartbeatAt+120001
 assert.ok(!(await logs("A")).some(e=>e.code==="?"),"阅读日志不触发超时")
 await page(first,"poll")
 assert.ok((await logs("A")).some(e=>e.code==="?"&&e.level==="warn"&&/心跳/.test(e.detail)))
 const second=await start("B")
 assert.equal(await page(first,"diagnostic",diagnostic),false)
 for(let i=0;i<3;i++){now+=100000;await page(second,"beat")}
 now++
 await page(second,"poll")
 const other=await logs("B")
 assert.ok(other.every(e=>e.runId===second.runId&&!e.reason.includes("页面异常")))
 assert.ok(other.some(e=>e.code==="?"&&e.level==="warn"&&/进展/.test(e.detail)))
 const third=await start("A")
 now++
 await send({type:"panelError",account:"A",reason:"测试面板例外",trigger:"刷新面板"})
 assert.ok((await logs("A")).some(e=>e.source==="扩展面板"&&e.level==="error"))
 // Simulate a background exception without touching the user's browser or storage.
 const originalConsole=context.console
 const errors=[]
 context.console={error:e=>errors.push(e)}
 chrome.action.setBadgeText=()=>{throw Error("后台例外 token=PRIVATE_VALUE")}
 await page(third,"beat")
 chrome.action.setBadgeText=noop
 const failure=await logs("A")
 assert.ok(failure.some(e=>e.source==="后台任务"&&e.reason.includes("后台例外")))
 assert.doesNotMatch(JSON.stringify(failure),/PRIVATE_VALUE/)
 const fallback=await load("./run-log.js").queryLogs(Promise.reject(Error("数据库不可用")),"A",today,today)
 assert.ok(fallback.warning&&fallback.events.length===1&&errors.length>=2)
 await checkCompatibility()
 context.console=originalConsole
 await page(third,"error",{source:"reader",reason:"未识别职位列表"})
 assert.ok((await logs("A")).some(e=>e.runId===third.runId&&e.code==="!"&&e.level==="error"))
 assert.equal((await logs("A","2026-12-29")).length,0)
 await send({type:"stop"})
 assert.equal((await send({type:"clear",account:"A",count:0,runs:2})).removed,0)
 assert.equal((await logs("A")).length,0)
 assert.equal((await logs("B")).length,other.length)
 now=Date.parse(today+"T23:59:59+08:00")
 const late=await start("B")
 now+=1000
 await page(late,"poll")
 assert.ok(!(await logs("B")).some(e=>e.runId===late.runId&&e.code==="OFF"))
 assert.ok((await logs("B","2026-12-31")).some(e=>e.runId===late.runId&&e.code==="OFF"))
 await checkSettingsCompatibility()
 await checkResume()
 console.log("Run log checks passed")
}
check().catch(e=>{console.error(e);process.exitCode=1})
