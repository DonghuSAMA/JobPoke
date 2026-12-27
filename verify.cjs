const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const dir=require('node:path').resolve('outputs/dist')
const Excel=require("exceljs")
async function verify(){
 await require('./simulation.cjs')()
 const profile=require('node:path').resolve('work/browser-'+Date.now())
 const child=require('node:child_process').spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--remote-debugging-pipe','--remote-debugging-port=0','--enable-unsafe-extension-debugging'],
  {windowsHide:true,stdio:['ignore','ignore','ignore','pipe','pipe']})
 try{
 const endpoint=require('node:path').join(profile,'DevToolsActivePort')
 for(let i=0;i<100&&!require('fs').existsSync(endpoint);i++)await new Promise(resolve=>setTimeout(resolve,100))
 const port=require('fs').readFileSync(endpoint,'utf8').split('\n')[0]
 const instance=await chromium.connectOverCDP('http://127.0.0.1:'+port)
 const ctx=instance.contexts()[0]
 const page=await ctx.newPage()
 const session=await instance.newBrowserCDPSession()
 const browser=await session.send('Browser.getVersion')
 console.log(browser.product)
 const extension=await session.send('Extensions.loadUnpacked',{path:dir})
 page.setDefaultTimeout(5000)
 page.on('pageerror',e=>console.error(e.message))
 await page.goto('chrome-extension://'+extension.id+'/panel.html')
 const worker=ctx.serviceWorkers().find(w=>w.url().includes(extension.id))||await ctx.waitForEvent('serviceworker',{timeout:8000})
 await page.locator('#step').filter({hasText:'打开 BOSS'}).waitFor()
 await page.locator('body').screenshot({path:'work/home-preview.png'})
 await page.click('#manual summary')
 await page.click('#sample')
 await page.click('#try')
 await page.waitForSelector('#preview article')
 assert.match(await page.innerText('#preview'),/薪资上限达标/)
 const list=Array.from({length:52},(_,i)=>'id'+i+' | Java工程师 | =1+1 | 杭州 | 9-15K | 未联系 | 双休，Java接口开发，与客户确认方案，'+(i===51?'可视频面试':'仅限线下面试'))
 await page.fill('#input',[...list,list[0]].join('\n'))
 await page.click('#import')
 await page.getByText("已暂停",{exact:true}).waitFor()
 await page.reload()
 await page.getByText("已暂停",{exact:true}).waitFor()
 await page.click('#finish')
 await page.getByText("已完成",{exact:true}).waitFor()
 console.log(await page.innerText('#counts'),await page.innerText('#stats'))
 assert.match(await page.innerText('#stats'),/已选入 50/)
 await page.click('#data')
 assert.match(await page.locator('#results tr').first().innerText(),/线上/)
 await page.click('#next')
 assert.match(await page.innerText('#pages'),/第 2/)
 await page.fill('#keyword','id51')
 await page.locator('#pages').filter({hasText:'共 1 条'}).waitFor()
 await page.click('#results button')
 assert.match(await page.innerText('#results'),/客户/)
 await page.fill('#keyword','')
 await page.locator('#pages').filter({hasText:'共 52 条'}).waitFor()
 const promise=page.waitForEvent('download')
 await page.click('#excel')
 const file=await promise
 const book=new Excel.Workbook()
 await book.xlsx.readFile(await file.path())
 assert.equal(book.worksheets.length,3)
 assert.equal(book.worksheets[1].rowCount,53)
 assert.equal(book.worksheets[1].getCell('D2').value,'=1+1')
 await page.click('#clear')
 await page.waitForSelector('#confirmClear[open]')
 assert.match(await page.innerText('#scope'),/52 条/)
 await page.click('#cancelClear')
 assert.match(await page.innerText('#pages'),/共 52 条/)
 await page.click('#clear')
 await page.click('#deleteRecords')
 await page.locator('#pages').filter({hasText:'共 0 条'}).waitFor()
 await page.click('#control')
 assert.equal(await page.innerText('#selected'),'50 / 50')
 await page.click('#manual summary')
 await page.fill('#input',[
  'review1 | Java | A | 杭州 | 面议 | 未联系 | Java开发',
  'review2 | Java | B | 杭州 | 9-15K | 未知 | Java开发',
  'review3 | Java | C | 杭州 | 9-15K | 未联系 | 需5年经验，6年开发经验，单休'
 ].join('\n'))
 await page.click('#import')
 await page.locator('#outcomes').filter({hasText:/本轮符合 1\s+待核实 1\s+排除 1/}).waitFor()
 await page.click('#data')
 const experience=page.locator('#causes button').filter({hasText:'经验 1'})
 await experience.click()
 assert.match(await page.innerText('#pages'),/共 1 条/)
 await experience.click()
 await page.selectOption('#filter','需核实沟通')
 await page.waitForSelector('#results .manual')
 assert.match(await page.innerText('#results'),/不自动联系/)
 const fixture=await ctx.newPage()
 await fixture.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:
 '<h1>Java开发</h1><div class="job-area">杭州</div><span class="salary">9-15K</span><div class="job-sec-text">双休，Java接口开发，与客户确认方案</div><button class="btn-startchat">立即沟通</button>'}))
 await fixture.goto('https://www.zhipin.com/job_detail/test01.html')
 await fixture.evaluate(()=>{
  window.out=[]
  document.querySelector('h1').setAttribute('data-boss-id','hr1')
  document.querySelector('.job-area').className='job-location'
  const salary=document.querySelector('.salary')
  salary.title=salary.innerText
  salary.innerText='\ue001-\ue003K'
  window.chrome.runtime={onMessage:{addListener(fn){window.greet=fn},removeListener(){}},sendMessage:async data=>{window.out.push(data);return true}}
 })
 const reader=require('fs').readFileSync(dir+'/reader.js','utf8').replaceAll('export function','function')
 await fixture.addScriptTag({content:reader+';observe("demo")'})
 const batch=await fixture.evaluate(()=>window.out[0])
 assert.equal(batch.jobs[0].jobKey,"test01")
 assert.equal(batch.jobs[0].history,"未联系")
 assert.equal(batch.jobs[0].salaryText,'9-15K')
 const greeting=await fixture.evaluate(async()=>{
  let clicks=0
  document.querySelector('button').onclick=()=>{
   clicks++
   const toast=document.createElement('div')
   toast.className='toast'
   toast.innerText='打招呼成功'
   document.body.append(toast)
  }
  const go=()=>new Promise(resolve=>window.greet({id:'demo',type:'greet',jobKey:'test01',recruiterKey:'hr1'},null,resolve))
  return [await go(),await go(),clicks]
 })
 assert.deepEqual(greeting,['skipped','skipped',0])
 const urls=['https://zhipin.com/web/geek/jobs?ka=open_joblist','https://www.zhipin.com/web/geek/jobs?ka=open_joblist','https://www.zhipin.com/web/geek/job','https://www.zhipin.com/web/geek/chat','https://other.example/web/geek/jobs']
 assert.deepEqual(await page.evaluate(async urls=>urls.map((await import('./reader.js')).isJobPage),urls),[true,true,true,false,false])
 await fixture.evaluate(()=>{
  window.stopJobReader()
  history.replaceState(null,'','/web/geek/jobs?ka=open_joblist')
  document.body.innerHTML='<li class="job-card-wrapper" data-bossid="hr7"><a href="/job_detail/sample.html"><span class="job-name">Java开发</span></a><span class="salary">□□K</span><span class="job-pay">12–18K·13薪</span><span class="boss-name">王女士 · 招聘经理</span></li>'
  window.out=[]
  window.observe("list")
 })
 assert.equal(await fixture.evaluate(()=>window.out[0].jobs[0].jobKey),'sample')
 const listed=await fixture.evaluate(()=>window.out[0].jobs[0])
 assert.equal(listed.salaryText,'12-18K·13薪')
 assert.equal(listed.recruiterName,'王女士')
 assert.equal(listed.recruiterKey,'hr7')
 const combined=await fixture.evaluate(async()=>{
  window.stopJobReader()
  document.querySelector('.job-pay').textContent='Java全栈工程师（数字化 MES/PLM方向） 13−16K'
  window.out=[]
  window.observe('combined')
  return window.out[0].jobs[0].salaryText
 })
 assert.equal(combined,'13-16K')
 if(require('fs').existsSync('work/salary-test.json')){
  const actual=await fixture.evaluate(({reader,samples})=>{
   window.stopJobReader()
   const script=document.createElement('script')
   script.textContent=reader.replace('function visibleSalary(box)','window.pixelDigit=pixelDigit;function visibleSalary(box)')+';observe("actual")'
   document.body.append(script)
   return samples.map(window.pixelDigit)
  },{reader,samples:require('./work/salary-test.json')})
  console.log('Screenshot OCR',actual)
  assert.deepEqual(actual,['1','5','3','0','1','6'])
 }
 const warehouse=await page.evaluate(async job=>{
  const {judge}=await import('./rules.js')
  return ['使用ERP管理库存','负责Java接口开发'].map(body=>judge({...job,title:'仓库管理员（ERP）',body}).outcome)
 },batch.jobs[0])
 assert.deepEqual(warehouse,['排除','符合'])
 const glyphAudit=await fixture.evaluate(async reader=>{
  window.stopJobReader()
  const script=document.createElement('script')
  script.textContent=reader.replace('function visibleSalary(box)', 'window.testDigit=readDigit; function visibleSalary(box)')+';observe("glyph-test")'
  document.body.append(script)
  const node=document.querySelector('.job-pay')
  const result=[]
  for(const face of ['Arial','Calibri','Verdana','Times New Roman','Georgia','Consolas','Trebuchet MS','Cambria','Courier New','Garamond']){
   node.style.fontFamily=face
   const sample=Array.from('0123456789',digit=>{
    const value=window.testDigit(node,digit)
    return value===digit||value==='?'?value:'X'
   }).join('')
   result.push([face,sample])
  }
  return result
 },reader.replaceAll('return char;', 'return "?";'))
 console.log('Glyph audit',glyphAudit)
 assert.ok(glyphAudit.slice(0,4).every(([,sample])=>sample==='0123456789'))
 assert.ok(glyphAudit.every(([,sample])=>!sample.includes('X')))
 if(require('node:fs').existsSync('work/digit-test.ttf')){
  const samples=await fixture.evaluate(async bytes=>{
   window.stopJobReader()
   const face=new FontFace('FixtureDigits',Uint8Array.from(atob(bytes),ch=>ch.charCodeAt(0)))
   document.fonts.add(await face.load())
   const encode=s=>s.replace(/\d/g,d=>String.fromCharCode(0xe300+Number(d)))
   const samples=['13-16K','4-6K','7-9K','20-50K','8-12K·13薪']
   document.body.innerHTML=samples.map((value,i)=>'<li style="position:absolute;top:'+(2000+100*i)+'px" class="job-card-wrapper"><a href="/job_detail/test'+i+'.html"><span class="job-name">Java</span></a><span class="salary"><b style="font:20px FixtureDigits">'+encode(value)+'</b></span></li>').join('')
   window.out=[]
   window.observe('offscreen')
   return window.out[0].jobs.map(job=>job.salaryText)
  },require('node:fs').readFileSync('work/digit-test.ttf').toString('base64'))
  console.log('Offscreen salaries',samples)
  assert.deepEqual(samples,['13-16K','4-6K','7-9K','20-50K','8-12K·13薪'])
 }
 const audit=await page.evaluate(async job=>{
  const {judge}=await import('./rules.js')
  const cases=[
   ['13-16K','16-25K'],['13-16K·13薪','13000-16000元/月'],['6K+'],['5-6K'],
   ['12-6K'],['7K'],['6–10K'],['7000元/月'],['15K/小时'],['20-30万/年'],
   ['1.3-1.6万','13-16K'],['面议'],['9K','9K','参与2024年系统改造']
  ]
  return cases.map(([salaryText,detailSalary,body])=>judge({...job,salaryText,detailSalary,body:body||job.body}).outcome)
 },batch.jobs[0])
 assert.deepEqual(audit,['待核实','符合','待核实','排除','待核实','符合','符合','符合','待核实','待核实','符合','待核实','符合'])
 const relaxed=await page.evaluate(async job=>{
  const {judge}=await import('./rules.js')
  return ['仅对接内部部门，偶尔周六加班','开发职责未说明','第三方签约','非劳务派遣','纯运维','单休'].map(body=>judge({...job,body,salaryText:'6-10K'}).outcome)
 },batch.jobs[0])
 assert.deepEqual(relaxed,['符合','符合','排除','符合','排除','排除'])
 const checks=await page.evaluate(async job=>{
  const {judge}=await import('./rules.js')
  return ["","，日语 N2 必须","，外包开发","，需英语口语","，硕士优先","，每周六必须到岗","，3–5年","，5 年经验","，985院校","，仅劳务派遣"].map(extra=>judge({...job,body:job.body+extra}).outcome)
 },batch.jobs[0])
 assert.deepEqual(checks,["符合","排除","排除","排除","符合","排除","符合","排除","排除","排除"])
 const ruleCases=await page.evaluate(async job=>{
  const {judge}=await import('./rules.js')
  const results=[]
  for(const city of ['杭州•西湖区','杭州市西湖区','杭州西湖区','浙江省杭州市','杭州·西湖区·地铁附近']){
   results.push(judge({...job,city}).outcome)
  }
  for(const body of ['公司深耕制造业20年','5年工龄奖','1.5年以上开发经验','本科、硕士均可','公司拥有博士后工作站','无英语口语要求','有外包项目管理经验者优先','双休，无996','工作地点：滨江区']){
   results.push(judge({...job,body}).outcome)
  }
  for(const body of ['工作地点：南京鼓楼区','工作地点：杭州市或南京市','工作地点：上海']){
   results.push(judge({...job,body}).outcome)
  }
  for(const body of ['本科 5年及以上','需4年工作经验','五年及以上开发经验','外包岗位，有外包项目管理经验优先']){
   results.push(judge({...job,body}).outcome)
  }
  return [results,judge({...job,body:'至少5年经验（有Java经验优先）'}).outcome,
   judge({...job,city:'杭州',listedCity:'上海'}).outcome,judge({...job,history:'未知'}).outcome]
 },batch.jobs[0])
 assert.deepEqual(ruleCases,[[...Array(14).fill('符合'),...Array(3).fill('待核实'),...Array(4).fill('排除')],'排除','待核实','符合'])
 const source=require("node:fs").readFileSync(dir+"/worker.js","utf8")
 const rules=require("node:fs").readFileSync(dir+"/rules.js","utf8").replaceAll("export ","")
 const fakeChrome={action:{setBadgeText(){},setBadgeBackgroundColor(){}},alarms:{get(){return true},clear(){}},notifications:{create(){}}}
 const enqueue=new Function("chrome","indexedDB","crypto",rules+"\n"+reader+"\n"+source.slice(source.indexOf("const schema"),source.indexOf("chrome.runtime.onMessage"))+"\nreturn enqueue")(fakeChrome,require("fake-indexeddb").indexedDB,require("node:crypto"))
 const isolation=await (async job=>{
  const cfg={account:'测试账号',cities:'杭州',floor:7000,years:3,target:1}
  const first=await enqueue({type:'start',tab:300,cfg})
  const old={type:'batch',id:first.run.binding,jobs:[job]}
  const wrong=await enqueue(old,{tab:{id:301}})
  await enqueue({type:'lost',tab:300})
  const second=await enqueue({type:'start',tab:300,cfg,resume:true})
  const late=await enqueue(old,{tab:{id:300}})
  const accepted=await enqueue({...old,id:second.run.binding},{tab:{id:300}})
  const finished=await enqueue({type:'finish'})
  return [wrong,late,accepted,finished.run.count,finished.run.state]
 })(batch.jobs[0])
 assert.deepEqual(isolation,[false,false,true,1,"OK"])
 const calls=[]
 fakeChrome.tabs={sendMessage:async(tab,msg)=>{calls.push(msg);return 'confirmed'}}
 const cfg={account:'auto',cities:'杭州',floor:7000,years:3,target:5}
 const manual=await enqueue({type:'start',tab:42,cfg:{...cfg,account:'manual'}})
 await enqueue({type:'batch',id:manual.run.binding,jobs:[batch.jobs[0]]},{tab:{id:42}})
 assert.ok((await enqueue({type:'finish',auto:true,tab:42,jobKey:'test01'})).error)
 await enqueue({type:'stop'})
 assert.equal(calls.length,0)
 for(const jobKey of ['test01','test02']){
  const {run}=await enqueue({type:'start',tab:42,cfg,continuous:true})
  await enqueue({type:'batch',id:run.binding,jobs:[{...batch.jobs[0],jobKey}]},{tab:{id:42}})
  await enqueue({type:'stop'})
 }
 assert.equal(calls.length,1)
 const inspect=account=>enqueue({type:'list',account,from:'2000-01-01',to:'2100-01-01'})
 assert.equal((await inspect('auto')).today,1)
 const serial=await enqueue({type:'start',continuous:true,tab:43,cfg:{...cfg,account:'serial',target:2}})
 const post=fields=>enqueue({type:'batch',id:serial.run.binding,jobs:[{...batch.jobs[0],...fields}]},{tab:{id:43}})
 await post({jobKey:'missing',history:'未知'})
 await post({jobKey:'missing',history:'未联系',detail:false,complete:false,readError:'详情尚未稳定'})
 await post({jobKey:'nohr',recruiterKey:''})
 const saved=await inspect('serial')
 assert.equal(saved.today,0)
 const retained=saved.rows.find(r=>r.jobKey==='missing')
 assert.deepEqual([retained.outcome,retained.history,retained.complete,retained.readError],['符合','未知',true,undefined])
 const serialJob=async(key,salaryText)=>enqueue({type:'batch',id:serial.run.binding,jobs:[{...batch.jobs[0],jobKey:key,recruiterKey:key,salaryText}]},{tab:{id:43}})
 assert.equal(await serialJob("low","5-6K"),"RUN")
 assert.equal(await serialJob("one","8-10K"),"WAIT")
 await enqueue({type:'check'})
 await serialJob("one","8-10K")
 assert.equal((await inspect('serial')).rows.find(r=>r.jobKey==='one').history,'已确认发送')
 assert.equal(await serialJob("two","8-10K"),"WAIT")
 assert.equal((await enqueue({type:'check'})).run.state,"OK")
 assert.deepEqual(calls.map(c=>c.jobKey),["test01","one","two"])
 await require('./greeting-worker.cjs')(enqueue,fakeChrome,batch.jobs[0])
 const variants=await fixture.evaluate(async()=>{
  window.stopJobReader()
  history.replaceState(null,'','/web/geek/job')
  const results=[]
  for(const key of ['hidden','changed','folded','label','multiple','nested']){
   const description=key==='label'?'<h3>职位描述</h3><div class="new-format">Java开发</div>':
     '<div class="jd-content">Java开发'+(key==='folded'?' 展开全文':'')+'</div>'
   const content='<div class="job-detail-body">'+(key==='nested'?'<div class="job-detail-section"><div class="text">Java开发</div></div>':description)+'</div>'
   document.body.innerHTML='<li class="job-card-wrapper"><a href="/job_detail/'+key+'.html" class="job-name">Java开发</a><span class="job-area">杭州</span><span class="salary" hidden>1-2K</span><span class="salary">9-15K</span></li>'+
    '<div data-job-id="'+key+'" data-boss-id="hr"><button hidden class="btn-chat">继续沟通</button>'+
    '<button id="main" class="'+(key==='changed'?'other':'btn-chat')+'">立即沟通</button>'+
    (key==='multiple'?'<button class="btn-chat">立即沟通</button>':'')+content+
    '<div class="company-intro">公司介绍 <button>展开更多</button></div>'+
    '<div class="job-recommend"><li class="job-card-wrapper"><a href="/job_detail/other.html">推荐岗位</a><span class="salary">3-5K</span><button class="btn-chat">继续沟通</button></li></div></div>'
   let clicks=0
   document.querySelector('#main').onclick=()=>{
    clicks++
    document.body.insertAdjacentHTML('beforeend','<div class="toast">打招呼成功</div>')
   }
   const result=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('reader timeout '+key)),10000)
    window.chrome.runtime.sendMessage=async m=>{
     if(m.type==='error')reject(Error(m.reason))
     if(m.type!=='batch')return 'RUN'
     const job=m.jobs[0]
     if(job.readError)reject(Error(job.readError))
     const greet=()=>new Promise(done=>window.greet({id:key,type:'greet',jobKey:key,recruiterKey:'hr'},null,done))
     const status=key==='hidden'||key==='multiple'?[await greet(),await greet()]:[]
     clearTimeout(timer)
     resolve([job.history,job.complete,job.salaryText,job.detailSalary,clicks,status])
     return false
    }
    window.observe(key,true)
   })
   results.push(result)
   window.stopJobReader()
  }
  return results
 })
 assert.deepEqual(variants.map(v=>v.slice(0,2)),[['未联系',true],['未联系',true],['未联系',false],['未联系',true],['未知',true],['未联系',true]])
 assert.ok(variants.every(v=>v[2]==='9-15K'&&v[3]==='未找到薪资字段'))
 assert.deepEqual(variants[0].slice(4),[1,['confirmed','skipped']])
 assert.deepEqual(variants[4].slice(4),[0,['skipped','skipped']])
 await require('./greeting-reader.cjs')(fixture,enqueue,fakeChrome)
 await require('./greeting-dialog.cjs')(fixture)
 const sequence=await fixture.evaluate(async()=>{
  window.stopJobReader()
  const events=[]
  document.body.innerHTML=['a','b','c'].map(key=>'<li class="job-card-wrapper"><a href="/job_detail/'+key+'.html">Java</a></li>').join('')+'<div class="job-detail"></div>'
  document.body.insertAdjacentHTML('beforeend','<div class="login-dialog" hidden>登录</div><div id="captcha" style="display:none">验证</div>')
  document.body.insertAdjacentHTML('afterbegin','<div class="filter-item"><span>工作经验</span><label><input type="checkbox">3-5年</label><label><input type="checkbox">5-10年</label><button>确定</button></div>')
  document.querySelector('.filter-item button').onclick=()=>events.push('filter '+document.querySelector('input:checked').parentElement.innerText)
  document.body.insertAdjacentHTML('afterbegin','<div class="filter-item"><button id="pay">薪资待遇</button><li hidden>5-10K</li></div>')
  const pay=document.querySelector('#pay')
  pay.onclick=()=>events.push("unexpected salary click")
  for(const card of document.querySelectorAll("li.job-card-wrapper"))card.onclick=()=>{
   history.replaceState(null,'','/web/geek/job?city=101210100&query=Java')
   const key=card.querySelector('a').pathname.split('/').pop().split('.')[0]
   events.push('open '+key)
   const box=document.querySelector('.job-detail')
   box.dataset.jobId=key
   if(key==='a')box.dataset.jobId='wrong'
   box.innerHTML='<div class="job-sec-text">Java开发</div>'
   if(key==='b'){
    delete box.dataset.jobId
    card.classList.add('active')
    card.innerHTML='<a href="/job_detail/b.html" class="job-name">Java开发</a><span class="company-name">测试公司</span>'
    box.innerHTML='<h2>Java开发</h2><span class="company-name">测试公司</span><div class="job-desc">Java开发</div>'
   }
  }
  let waiting=false
  return new Promise(resolve=>{
   window.chrome.runtime.sendMessage=async m=>{
    if(m.type==='error')return resolve(m.reason)
    if(m.type==='batch'){
     const key=m.jobs[0].jobKey
     if(key==='a'&&!m.jobs[0].readError?.includes('岗位编号不一致'))return resolve("unsafe match")
     if(key!=='a'&&!m.jobs[0].complete)return resolve("missing details")
     if(key==='a')return 'RUN'
     if(key==='c'){resolve(events);return false}
     waiting=true
     events.push('send')
     return 'WAIT'
    }
    if(m.type==='poll'&&waiting){events.push('receipt');waiting=false}
    return 'RUN'
   }
   history.replaceState(null,'','/web/geek/jobs?city=101210100&query=Java')
   window.observe("sequence",true,{city:"杭州",code:"101210100",word:"Java",url:location.href,years:3})
   setTimeout(()=>resolve("timeout"),20000)
  })
 })
 assert.deepEqual(sequence,['filter 3-5年','open a','open b','send','receipt','open c'])
 const reasons=await fixture.evaluate(async()=>{
  const run=id=>new Promise(resolve=>{
   window.chrome.runtime.sendMessage=async msg=>{resolve(msg.reason);return false}
   window.observe(id,true)
  })
  document.querySelector('.login-dialog').hidden=false
  const login=await run('login')
  document.querySelector('#captcha').style.display='block'
  return [login,await run('verification')]
 })
 assert.match(reasons[0],/登录弹窗/)
 assert.match(reasons[1],/安全验证/)
 for(const pause of [true,false]){
  const {run}=await enqueue({type:"start",continuous:true,tab:44,cfg:{...cfg,account:"pause"+pause}})
  let resolveReceipt
  fakeChrome.tabs.sendMessage=()=>new Promise(resolve=>{resolveReceipt=resolve})
  const submit=key=>enqueue({type:"batch",id:run.binding,jobs:[{...batch.jobs[0],jobKey:key,recruiterKey:key}]},{tab:{id:44}})
  assert.equal(await submit("first"),"WAIT")
  if(pause)await enqueue({type:"pause"})
  resolveReceipt(pause?"confirmed":"unknown")
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(await submit("second"),false)
  const result=await enqueue({type:"check"})
  assert.equal(result.run.state,pause?"II":"!")
  assert.equal(result.run.count,1)
 }
 const urlsOpened=[]
 fakeChrome.tabs.update=async(tab,{url})=>{assert.equal(tab,45);urlsOpened.push(url)}
 const task={type:"start",tab:45,origin:"https://www.zhipin.com",cfg:{...cfg,account:"city",cities:"杭州 苏州 上海",words:"Java开发 MES"}}
 const first=(await enqueue(task)).run
 const bindings=[]
 fakeChrome.scripting={executeScript:async opts=>bindings.push(opts.args[0])}
 const reloadGroup=async()=>{
  await enqueue({type:"lost",tab:45,loading:true})
  const loaded=await enqueue({type:"loaded",tab:45,url:urlsOpened.at(-1)})
  assert.equal(loaded.run.state,"RUN")
 }
 await reloadGroup()
 await reloadGroup()
 assert.deepEqual(bindings,[first.binding,first.binding])
 assert.equal(first.plan.length,6)
 assert.ok(first.plan.every(g=>!new URL(g.url).searchParams.has("salary")))
 assert.deepEqual(first.plan.slice(0,4).map(g=>g.city+g.word),["杭州Java开发","苏州Java开发","上海Java开发","杭州MES"])
 await enqueue({type:"lost",tab:45,loading:true})
 const sender={tab:{id:45}}
 const screen=(body,salaryText)=>enqueue({type:"screen",id:first.binding,job:{...batch.jobs[0],jobKey:body+salaryText,body,salaryText,complete:false,detail:false}},sender)
 assert.equal(await screen("5-10年","13-20K"),"SKIP")
 assert.equal(await screen("3-5年","7-9K"),"RUN")
 assert.equal(await screen("本科","4-6K"),"SKIP")
 assert.equal(await screen("本科","面议"),"RUN")
 assert.equal(await screen("硕士","9-12K"),"SKIP")
 assert.equal(await screen("大专","6-10K"),"RUN")
 await enqueue({type:"end",id:first.binding},sender)
 await reloadGroup()
 assert.notEqual(bindings.at(-1),first.binding)
 assert.equal(await enqueue({type:"poll",id:first.binding},sender),false)
 await enqueue({type:"pause"})
 await enqueue({...task,resume:true})
 await reloadGroup()
 await enqueue({type:"lost",tab:45,loading:true})
 const away=await enqueue({type:"loaded",tab:45,url:"https://www.zhipin.com/web/geek/chat"})
 assert.equal(away.run.state,"!")
 assert.equal(bindings.length,4)
 assert.deepEqual(urlsOpened.map(url=>new URL(url).searchParams.get("city")),["101210100","101190400","101190400"])
 console.log("PASS",checks.length,isolation,urlsOpened.length)
 await instance.close()
 }finally{child.kill()}
}
verify().catch(e=>{console.error(e);process.exitCode=1})
