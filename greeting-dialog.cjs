const assert=require('node:assert/strict')

// The fixture is the intercepted document from verify.cjs. No live messages or navigation.
module.exports=async function testDialogs(fixture){
 const [delayed,stale,unrelated]=await fixture.evaluate(async()=>{
  window.stopJobReader()
  const original=window.chrome.runtime.sendMessage
  const results=[]
  const timers=[]
  const later=(fn,ms)=>timers.push(setTimeout(fn,ms))
  try{
   const deadline=new Promise((_,reject)=>later(()=>reject(Error('Greeting dialog timeout')),19500))
   for(const key of ['delayed','stale','unrelated']){
    document.body.innerHTML='<li class="job-card-wrapper"><a class="job-name" href="/job_detail/'+key+'.html">Java开发</a><span class="job-area">杭州</span><span class="salary">9-15K</span></li>'+
     '<div class="job-detail-box" data-job-id="'+key+'" data-boss-id="hr-dialog"><div class="job-sec-text">Java开发，双休</div><button class="btn-chat">立即沟通</button></div>'
    const clicks=[]
    function showDialog(){
     const dialog=document.createElement('div')
     dialog.className='dialog-wrap'
     dialog.setAttribute('role','dialog')
     dialog.innerHTML='<div class="dialog-con"><h3>'+(key==='unrelated'?'是否继续浏览职位？':'已向BOSS发送消息')+'</h3></div>'
     document.body.append(dialog)
     const footer=()=>{
      dialog.insertAdjacentHTML('beforeend','<div class="dialog-footer"><a href="javascript:;">留在此页</a> <a href="javascript:;">继续沟通</a></div>')
      for(const anchor of dialog.querySelectorAll('a'))anchor.onclick=event=>{
       event.preventDefault()
       clicks.push(anchor.innerText)
       if(anchor.innerText==='留在此页')later(()=>dialog.remove(),120)
      }
     }
     if(key==='delayed')later(footer,250)
     else footer()
    }
    document.querySelector('.btn-chat').onclick=()=>{
     clicks.push('立即沟通')
     if(key!=='stale')later(showDialog,120)
    }
    const check=new Promise((resolve,reject)=>{
     window.chrome.runtime.sendMessage=async m=>{
      if(m.type==='error')reject(Error(m.reason))
      if(m.type!=='batch')return 'RUN'
      const job=m.jobs[0]
      if(job.readError||job.contactIssue){reject(Error(job.readError||job.contactIssue));return false}
      if(key==='stale')showDialog()
      const status=await new Promise(done=>window.greet({
       id:key,type:'greet',jobKey:job.jobKey,recruiterKey:job.recruiterKey,recruiterAlias:job.recruiterAlias
      },null,done))
      resolve({status,clicks:[...clicks],open:!!document.querySelector('.dialog-wrap')})
      return false
     }
     window.observe(key,true)
    })
    results.push(await Promise.race([check,deadline]))
    window.stopJobReader()
   }
   return results
  }finally{
   for(const id of timers)clearTimeout(id)
   window.stopJobReader()
   window.chrome.runtime.sendMessage=original
  }
 })
 assert.deepEqual(delayed,{status:'confirmed',clicks:['立即沟通','留在此页'],open:false})
 assert.deepEqual(stale,{status:'skipped',clicks:[],open:true})
 assert.deepEqual(unrelated.clicks,['立即沟通'])
 assert.equal(unrelated.open,true)
 assert.doesNotMatch(unrelated.status,/^confirmed/)
 console.log('Greeting dialog checks passed')
}
