const assert=require('node:assert/strict')

// The fixture is an intercepted HTML document. Both extension message directions are mocked.
module.exports=async function testReader(fixture,enqueue,fakeChrome){
 const tabs=fakeChrome.tabs
 const account="reader-worker"
 const cfg={account,cities:"杭州",words:"Java",floor:7000,ceiling:12000,years:3,target:2}
 const {run}=await enqueue({type:'start',continuous:true,tab:97,cfg})
 const calls=[],navigations=[]
 const onNavigation=frame=>{if(frame===fixture.mainFrame())navigations.push(frame.url())}
 try{
  fakeChrome.tabs={...tabs,sendMessage:async(tab,message)=>{
   assert.equal(tab,97)
   calls.push(message.jobKey)
   return fixture.evaluate(msg=>new Promise(done=>{
    if(msg.jobKey==='changed')document.querySelector('.boss-name').innerText='另一位女士'
    window.greet(msg,null,done)
   }),message)
  }}
  await fixture.exposeFunction('routeJobPoke',message=>enqueue(message,{tab:{id:97},frameId:0}))
  await fixture.evaluate(()=>{
   window.stopJobReader()
   history.replaceState(null,'','/web/geek/job')
  })
  fixture.on('framenavigated',onNavigation)
  const result=await fixture.evaluate(async binding=>{
   // Two separate listings with matching labels, plus a second link to the first ID.
   const keys=['changed','lowA','lowB','lowA','alias','same','known']
   const clicks=[],cardClicks=[]
   document.body.innerHTML='<ul>'+keys.map((key,i)=>{
    const low=key.startsWith('low')
    return '<li class="job-card-wrapper"><a class="job-name" href="/job_detail/'+key+'.html?slot='+i+'">'+
     (low?'ERP/MES运行维护员':'Java工程师')+'</a><span class="company-name">测试公司</span><span class="job-area">杭州</span>'+
     '<span class="salary">'+(low?'5–6K':'8-12K')+'</span></li>'
   }).join('')+'</ul><div class="job-detail-box"></div>'
   const panel=document.querySelector('.job-detail-box')
   function open(key){
    panel.innerHTML='<div class="job-detail-body" data-job-id="'+key+'"><div class="job-sec-text">Java开发，双休</div></div>'+
     '<div class="job-recommend"><button class="btn-chat" data-boss-id="other">继续沟通</button></div>'
    const render=()=>{
     const known=key==='known'
     const id=key==='alias'||key==='changed'?'':' data-encrypt-boss-id="'+key+'HR"'
     panel.insertAdjacentHTML('afterbegin','<div class="boss-info"'+id+'><span class="boss-name">'+(known?'陈先生':'张女士')+' · 人事</span></div>'+
      '<div class="job-detail-header"><a class="renamed" href="javascript:;"><span class="btn-chat">立即 沟通</span></a></div>')
     const button=panel.querySelector('.renamed')
     button.onclick=e=>{
      e.preventDefault()
      clicks.push(key)
      button.innerText='继续沟通'
      panel.insertAdjacentHTML('beforeend','<div class="toast">招呼语已发送！</div>')
     }
    }
    if(key==='known')setTimeout(render,1300)
    else render()
   }
   for(const [i,card] of [...document.querySelectorAll('li')].entries())card.onclick=()=>{
    cardClicks.push(keys[i])
    open(keys[i])
   }
   open('changed')
   const detect=()=>window.observe('probe',false,null,true)
   const employer=document.querySelector('li .company-name')
   employer.className='info-public'
   employer.innerHTML='<a href="/gongsi/example.html" class="name">测试科技</a>'
   panel.querySelector('.boss-name').innerText='梁飞 刚刚活跃'
   const named=detect()
   employer.innerHTML='<span class="name">某500强上市公司</span>'
   panel.querySelector('.boss-name').innerText='柴女士 3日内活跃'
   const hiddenCompany=detect()
   employer.className='company-name'
   employer.innerText='测试公司'
   panel.querySelector('.boss-name').innerText='张女士'
   const entry=panel.querySelector('.renamed')
   entry.href='/web/geek/chat'
   const navigation=detect()
   entry.href='javascript:void(0)'
   entry.setAttribute('aria-disabled','true')
   const disabled=detect()
   entry.removeAttribute('aria-disabled')
   entry.innerText='继续沟通'
   const existing=detect()
   entry.innerHTML='<span class="btn-chat">立即沟通</span>'
   panel.querySelector('.boss-info').dataset.bossId='first'
   entry.dataset.bossId='second'
   const conflict=detect()
   delete panel.querySelector('.boss-info').dataset.bossId
   delete entry.dataset.bossId
   panel.querySelector('.boss-name').innerText='HR'
   const anonymous=detect()
   panel.querySelector('.boss-name').innerText='张女士'
   const probe=window.observe('probe',false,null,true)
   const afterProbe=clicks.length
   return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('greeting flow timeout '+JSON.stringify(clicks))),22000)
    window.chrome.runtime.sendMessage=async msg=>{
     if(msg.type==='error')reject(Error(msg.reason))
     const state=await window.routeJobPoke(msg)
     if(!state||msg.type==='end'){
      clearTimeout(timeout)
      resolve({probe,afterProbe,clicks,cardClicks,navigation,disabled,existing,conflict,anonymous,named,hiddenCompany})
     }
     return state
    }
    window.observe(binding,true)
   })
  },run.binding)
  assert.match(result.probe,/公司和招聘者姓名.*沟通入口可用/)
  assert.match(result.named,/沟通入口可用.*公司 测试科技.*招聘者 梁飞$/)
  assert.match(result.hiddenCompany,/缺少可核对的公司名称.*招聘者 柴女士$/)
  assert.match(result.navigation,/跳转链接/)
  assert.match(result.disabled,/不可用/)
  assert.match(result.existing,/已有会话/)
  assert.match(result.conflict,/编号冲突/)
  assert.match(result.anonymous,/缺少可核对的招聘者姓名/)
  assert.equal(result.afterProbe,0)
  assert.deepEqual(navigations,[])
  assert.deepEqual(result.cardClicks,['alias','same','known'])
  assert.deepEqual(result.clicks,['alias','known'])
  assert.deepEqual(calls,['changed','alias','known'])
  const saved=await enqueue({type:'list',account,from:'2000-01-01',to:'2100-01-01'})
  assert.deepEqual([saved.run.sent,saved.today,saved.run.state],[2,2,'OK'])
  // The reader skips repeated links within one scan before they reach the worker.
  assert.deepEqual([saved.run.count,saved.run.screened,saved.run.repeats],[6,2,0])
  const excluded=saved.rows.filter(row=>row.outcome==='排除')
  assert.deepEqual(excluded.map(row=>row.jobKey).sort(),['lowA','lowB'])
  for(const row of excluded){
   assert.equal(row.title,'ERP/MES运行维护员')
   assert.match(row.reasons[0],/^列表初筛 · 薪资不足：5-6K$/)
   assert.equal(row.detail,false)
   assert.equal(row.selectedDay,undefined)
  }
  assert.match(saved.rows.find(row=>row.jobKey==='same').history,/已有沟通记录/)
  assert.match(saved.rows.find(row=>row.jobKey==='changed').history,/页面变化，已跳过/)
  console.log('Reader to worker greeting flow passed')
 }finally{
  fixture.off('framenavigated',onNavigation)
  fakeChrome.tabs=tabs
  await enqueue({type:'stop'})
 }
}
