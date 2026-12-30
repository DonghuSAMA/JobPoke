const assert=require("node:assert/strict")

module.exports=async function testWorker(enqueue,fakeChrome,job){
 const tabs=fakeChrome.tabs
 const scripting=fakeChrome.scripting
 const calls=[]
 let reply="confirmed"
 fakeChrome.tabs={...tabs,sendMessage:async(tab,message,options)=>{
  calls.push({tab,message,options})
  return reply
 }}
 let run
 const start=async(account,target=5,options={})=>{
  await enqueue({type:"stop"})
  const cfg={account,cities:"杭州",words:"Java",floor:7000,years:3,target,...options}
  run=(await enqueue({type:"start",continuous:true,tab:98,cfg})).run
  assert.equal(run.state,"RUN")
 }
 const inspect=()=>enqueue({type:"list",account:run.accountKey,from:"2000-01-01",to:"2100-01-01"})
 const submit=(jobKey,recruiterKey,recruiterAlias,contactIssue="",frameId=0)=>
  enqueue({type:"batch",id:run.binding,jobs:[{...job,jobKey,recruiterKey,recruiterAlias,contactIssue}]},
   {tab:{id:98},frameId})
 try{
  await start("test-alias")
  assert.equal(await submit("frame","hr0","a","",1),false)
  assert.equal(await submit("unsafe","hr0","a","招聘者标识冲突"),"RUN")
  assert.equal((await inspect()).today,0)
  assert.equal(calls.length,0)
  assert.equal(await submit("id-first","hr1","alias-1"),"WAIT")
  assert.equal(calls[0].message.recruiterAlias,"alias-1")
  assert.equal(calls[0].options.frameId,0)
  assert.equal(await submit("by-alias","alias-1","alias-1"),"RUN")
  assert.equal(await submit("same-alias","hr2","alias-1"),"RUN")
  assert.equal(await submit("alias-first","alias-2","alias-2"),"WAIT")
  assert.equal(await submit("by-id","hr3","alias-2"),"RUN")
  assert.equal((await inspect()).today,2)
  assert.equal(calls.length,2)
  await start("test-other-account")
  assert.equal(await submit("id-first","hr1","alias-1"),"WAIT")
  assert.equal((await inspect()).run.sent,1)

  await start("test-skip",1)
  reply="skipped"
  assert.equal(await submit("changed","hr4","alias-4"),"WAIT")
  const skipped=await inspect()
  assert.deepEqual([skipped.today,skipped.run.total,skipped.run.state,skipped.run.sent||0],[0,0,"RUN",0])
  assert.match(skipped.rows[0].greetingStatus,/已跳过/)
  reply="confirmed"
  assert.equal(await submit("changed","hr4","alias-4"),"RUN")
  assert.equal(calls.length,4)
  assert.equal(await submit("different","alias-4","alias-4"),"WAIT")
  const sent=await inspect()
  assert.deepEqual([sent.today,sent.run.state,sent.run.sent],[1,"OK",1])

  await start("test-unknown")
  reply="unknown"
  assert.equal(await submit("uncertain","hr5","alias-5"),"WAIT")
  const unknown=await inspect()
  assert.deepEqual([unknown.today,unknown.run.state,unknown.run.sent||0],[1,"!",0])
  await start("test-unknown")
  assert.equal(await submit("new-job","alias-5","alias-5"),"RUN")
  assert.equal(await submit("uncertain","hr6","alias-6"),"RUN")
  assert.equal(calls.length,6)
  await start("test-recovery")
  reply="unknown"
  await submit("recover","hr7","alias-7")
  let probes=0
  fakeChrome.scripting={executeScript:async({args,target})=>{
   assert.equal(target.tabId,98)
   assert.deepEqual(args[3],{jobKey:"recover",recruiterKey:"hr7",recruiterAlias:"alias-7"})
   return [{result:++probes===1?"unknown":"confirmed"}]
  }}
  const recovery={type:"reconcile",account:run.accountKey,tab:98,runId:run.runId}
  await enqueue({...recovery,tab:97})
  assert.equal(probes,0)
  assert.equal((await enqueue(recovery)).run.state,"!")
  assert.equal((await enqueue(recovery)).run.state,"II")
  await enqueue(recovery)
  const recovered=await inspect()
  assert.deepEqual([probes,recovered.run.sent,recovered.today,recovered.rows[0].history,calls.length],[2,1,1,"已确认发送",7])
  await start("test-modal")
  reply="confirmedBlocked"
  await submit("blocked","hr8","alias-8")
  const blocked=await inspect()
  assert.deepEqual([blocked.run.state,blocked.run.sent,blocked.today],["!",1,1])
  assert.match(blocked.run.step,/弹窗未关闭/)

  await start("test-relevance",1,{ceiling:12000,words:"Java开发 MES ERP WMS"})
  const before=calls.length
  reply="confirmed"
  const decide=(jobKey,title,body)=>enqueue({type:"batch",id:run.binding,jobs:[{
   ...job,jobKey,title,body,source:"杭州 MES",tags:"3–5年\nMES开发",salaryText:"12–13K",detailSalary:"12-13K",
   recruiterKey:"shared-recruiter"
  }]},{tab:{id:98},frameId:0})
  assert.equal(await decide("gpu","售后维修工程师（GPU板卡维修）",
   "负责GPU板卡售后维修和RMA。不要求独立开发测试程序。加分项：ERP/WMS/MES/售后工单系统。"),"RUN")
  assert.equal(await decide("unclear","技术员","客户培训。加分项：\nMES实施和ERP开发"),"RUN")
  assert.equal(await decide("line","食品流水线组长","负责生产线排班，使用MES报工"),"RUN")
  const filtered=await inspect()
  assert.deepEqual([filtered.today,filtered.run.sent||0,calls.length],[0,0,before])
  assert.deepEqual(Object.fromEntries(filtered.rows.map(row=>[row.jobKey,row.outcome])),
   {gpu:"排除",unclear:"待核实",line:"排除"})
  assert.ok(filtered.rows.every(row=>!("body" in row)&&!("tags" in row)))
  assert.equal(await decide("real-mes","系统工程师","负责MES系统部署与上线"),"WAIT")
  const accepted=await inspect()
  assert.deepEqual([accepted.today,accepted.run.sent,accepted.run.state],[1,1,"OK"])
  assert.deepEqual(calls.slice(before).map(c=>c.message.jobKey),["real-mes"])
  console.log("Worker greeting checks passed")
 }finally{
  fakeChrome.tabs=tabs
  fakeChrome.scripting=scripting
  await enqueue({type:"stop"})
 }
}
