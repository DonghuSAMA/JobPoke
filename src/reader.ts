export function isJobPage(url:string){
 try{
  const page=new URL(url)
  return ["https://zhipin.com","https://www.zhipin.com"].includes(page.origin)
   && /^\/(?:web\/geek\/jobs?(?:\/|$)|job_detail\/)/.test(page.pathname)
 }catch{return false}
}
export function observe(id:string,continuous=false,group?:{city:string,code:string,word:string,url:string,years:number},
 inspectOnly:boolean|{jobKey:string,recruiterKey:string,recruiterAlias?:string}=false){
 const context=globalThis as any
 if(!inspectOnly){
  if(context.jobReaderBinding===id)return
  context.stopJobReader?.()
  context.jobReaderBinding=id
 }
 const seen=new Map<string,string>()
 let busy=false,stopped=false
 // Offscreen cards are still readable. Hidden templates and recommendations are not part of the job.
 const related=".job-recommend,.recommend-list,.recommend-job,.similar-jobs,.related-jobs,.job-similar,.job-recommend-list,.recommend-job-list,.job-rec-list,.similar-job-list"
 const shown=(node:HTMLElement)=>!node.closest(related+",[aria-hidden=true]")&&node.checkVisibility({visibilityProperty:true,opacityProperty:true})
 const fields=(root:Element|Document,selector:string)=>Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(shown)
 const find=(root:Element|Document,selector:string)=>fields(root,selector).find(n=>n.innerText?.trim())?.innerText.trim()||""
 const send=(type:string,extra={})=>chrome.runtime.sendMessage({type,id,...extra})
 function failure(error:unknown,source:string,trigger:string){
  // Injected stack frames can contain the full job URL. Keep only function names and positions.
  const reason=(error instanceof Error&&error.message||"页面读取异常").replace(/\b[\w-]+:\/\/\S+|<[^>]*>/g,"[已隐藏]").slice(0,500)
  const stack=(error instanceof Error&&error.stack||"").split("\n").slice(1,9).flatMap(line=>{
   const frame=line.match(/^\s*at\s+(?:async )?(?:([\w$.]+) \()?.*?:(\d+):(\d+)\)?$/)
   return frame?["at "+(frame[1]||"observe")+":"+frame[2]+":"+frame[3]]:[]
  }).join("\n")
  return {reason,source,trigger,stack}
 }
 async function diagnostic(report:ReturnType<typeof failure>){
  try{
   if(await send("diagnostic",report))return
  }catch{ /* The extension context may already be gone. */ }
  console.error("[JobPoke]",report)
 }
 const invalid=/[\uE000-\uF8FF\uFFFD□\u{F0000}-\u{10FFFF}]/u
 const digits=new Map<string,string>()
 const templates:{digit:string,shape:number[]}[]=[]
 const edges=new WeakMap<number[],number[]>()
 function outline(shape:number[]){
  const cached=edges.get(shape)
  if(cached)return cached
  const points:number[]=[]
  for(let i=0;i<shape.length;i++){
   if(shape[i]<0.5)continue
   if(i%24===0||i%24===23||i<24||i>=744||[i-1,i+1,i-24,i+24].some(j=>shape[j]<0.5))points.push(i)
  }
  edges.set(shape,points)
  return points
 }
 function distance(a:number[],b:number[]){
  if(!a.length||!b.length)return Infinity
  let sum=0
  for(const point of a){
   let nearest=36
   for(const other of b){
    const dx=point%24-other%24
    const dy=Math.floor(point/24)-Math.floor(other/24)
    nearest=Math.min(nearest,dx*dx+dy*dy)
    if(!nearest)break
   }
   sum+=nearest
  }
  return sum/a.length
 }
 function glyph(font:string,char:string){
  const canvas=document.createElement("canvas")
  canvas.width=canvas.height=96
  const ctx=canvas.getContext("2d",{willReadFrequently:true})!
  ctx.font=font
  if(font==="flat-three"){
   // Some display fonts draw the upper half of 3 as a horizontal bar and diagonal.
   ctx.lineWidth=9
   ctx.beginPath()
   ctx.moveTo(12,19)
   ctx.lineTo(43,19)
   ctx.lineTo(25,41)
   ctx.bezierCurveTo(53,36,50,84,15,65)
   ctx.lineJoin="round"
   ctx.stroke()
  }else ctx.fillText(char,10,76)
  const pixels=ctx.getImageData(0,0,96,96).data
  let top=96,left=96,right=0,bottom=0
  for(let i=0;i<96*96;i++){
   if(pixels[i*4+3]<128)continue
   const x=i%96,y=Math.floor(i/96)
   top=Math.min(top,y); bottom=Math.max(bottom,y)
   left=Math.min(left,x); right=Math.max(right,x)
  }
  if(bottom-top<25||right-left<5)return []
  const shape=[]
  for(let y=0;y<32;y++)for(let x=0;x<24;x++){
   const row=top+Math.round(y*(bottom-top)/31)
   const col=left+Math.round(x*(right-left)/23)
   shape.push(pixels[4*(row*96+col)+3]/255)
  }
  return shape
 }
 function readDigit(node:HTMLElement,char:string){
  const style=getComputedStyle(node)
  const font=style.fontWeight+" 64px "+style.fontFamily
  const key=font+char
  if(digits.has(key))return digits.get(key)!
  if(!document.fonts.check(font,char)||!node.getClientRects().length)return char
  const sample=glyph(font,char)
  const digit=recognize(sample,char)
  if(digit!==char)digits.set(key,digit)
  return digit
 }
 function recognize(sample:number[],char:string){
  if(!sample.length)return char
  if(!templates.length){
   templates.push({digit:"3",shape:glyph("flat-three","3")})
   for(const face of ["Arial","Segoe UI","Microsoft YaHei","Tahoma","Calibri","Verdana","Times New Roman","Georgia","Consolas","Trebuchet MS","Arial Narrow","Segoe UI Light","Bahnschrift"])for(const weight of [400,700]){
    for(const digit of "0123456789")templates.push({digit,shape:glyph(weight+" 64px "+face,digit)})
   }
  }
  const scores=templates.filter(t=>t.shape.length===sample.length).map(({digit,shape})=>({digit,error:sample.reduce((sum,p,i)=>sum+Math.abs(p-shape[i]),0)/sample.length}))
   .sort((a,b)=>a.error-b.error)
  const best=scores[0]
  const second=scores.find(s=>s.digit!==best.digit)!
  if(!best||!second)return char
  if(best.error>0.105||second.error-best.error<0.065){
   if(best.error>0.24)return char
   const border=outline(sample)
   const matches=templates.map(({digit,shape})=>{
    const target=outline(shape)
    return {digit,cost:(distance(border,target)+distance(target,border))/2}
   }).sort((a,b)=>a.cost-b.cost)
   const first=matches[0]
   const runner=matches.find(item=>item.digit!==first.digit)
   if(!runner||first.digit!==best.digit||first.cost>1.6||runner.cost<first.cost*1.7)return char
  }
  return best.digit
 }
 function pixelDigit({pixels,width,height}:{pixels:number[],width:number,height:number}){
  const background=pixels[0]
  const contrast=pixels.map(p=>Math.abs(p-background))
  const peak=Math.max(...contrast)
  if(peak<55)return ""
  let top=height,left=width,right=0,bottom=0
  for(let i=0;i<contrast.length;i++){
   if(contrast[i]<peak*0.48)continue
   const x=i%width,y=Math.floor(i/width)
   left=Math.min(left,x);right=Math.max(right,x)
   top=Math.min(top,y);bottom=Math.max(bottom,y)
  }
  if(bottom-top<8||right-left<2)return ""
  const shape=[]
  for(let y=0;y<32;y++)for(let x=0;x<24;x++){
   const row=top+Math.round(y*(bottom-top)/31)
   const col=left+Math.round(x*(right-left)/23)
   shape.push(contrast[row*width+col]/peak)
  }
  const direct=recognize(shape,"")
  if(direct)return direct
  const votes=[0.25,0.35,0.45,0.55,0.65,0.75].map(cutoff=>
   recognize(shape.map(value=>value>=cutoff?1:0),"")).filter(Boolean)
  return votes.length>=2&&new Set(votes).size===1?votes[0]:""
 }
 async function screenSalary(box:HTMLElement){
  if(document.hidden||!searchMatches()||blocked())return ""
  const node=Array.from(box.querySelectorAll<HTMLElement>("[class*='salary' i],.job-pay,span,b,strong"))
   .find(n=>shown(n)&&visible(n)&&n.innerText.length<32&&invalid.test(n.innerText)&&/[Kk万千]/.test(n.innerText))
  if(!node)return ""
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT)
  const ranges:Range[]=[]
  let pattern=""
  while(walker.nextNode()){
   const text=walker.currentNode as Text
   let offset=0
   for(const char of text.data){
    if(invalid.test(char)){
     const range=new Range()
     range.setStart(text,offset)
     range.setEnd(text,offset+char.length)
     ranges.push(range)
     pattern+="?"
    }else pattern+=char
    offset+=char.length
   }
  }
  pattern=pattern.replace(/\s/g,"").replace(/[–—−]/g,"-")
  if(!/^[?\d.]+[kK万千]?[-~至][?\d.]+[kK万千](?:[·•×*][?\d]+薪)?$/.test(pattern))return ""
  const rects=ranges.map(range=>range.getBoundingClientRect().toJSON())
  if(!rects.length||rects.some(r=>r.x<0||r.y<0||r.right>innerWidth||r.bottom>innerHeight||
   !node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))))return ""
  const samples=await send("pixels",{rects,width:innerWidth,height:innerHeight})
  if(!Array.isArray(samples)||samples.length!==ranges.length||!node.isConnected||document.hidden)return ""
  if(ranges.some((range,i)=>{const r=range.getBoundingClientRect();return r.x!==rects[i].x||r.y!==rects[i].y}))return ""
  const result=samples.map(pixelDigit)
  if(result.some(d=>!d))return ""
  let index=0
  return pattern.replace(/\?/g,()=>result[index++])
 }
 function renderedSalary(node:HTMLElement){
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT)
  let text=""
  while(walker.nextNode()){
   const part=walker.currentNode
   const parent=part.parentElement
   if(!parent?.getClientRects().length)continue
   text+=Array.from(part.textContent||"",c=>invalid.test(c)?readDigit(parent,c):c).join("")
  }
  return text
 }
 function visibleSalary(box:Element){
  const nodes=fields(box,"[class*='salary' i],.job-pay,.job-sal,[data-salary],[data-salary-desc],[aria-label*='薪资'],[title*='K']")
  const values:string[]=[]
  const renderedValues:string[]=[]
  for(const node of nodes){
   values.push(node.innerText,node.title,node.dataset.salary,node.dataset.salaryDesc,node.getAttribute("aria-label"))
   if(node.innerText&&node.innerText.length<32&&invalid.test(node.innerText)){
    const rendered=renderedSalary(node)
    if(!invalid.test(rendered))renderedValues.push(rendered)
   }
   for(const part of fields(node,"[title],[aria-label]"))values.push(part.title,part.getAttribute("aria-label"))
  }
  const header=fields(box,".job-card-header,.job-title,.job-detail-header,.job-name-box,.job-banner .name")[0]
  if(header)values.push(...header.innerText.split("\n"))
  if(box.matches("li,.job-card-wrapper,.job-card-box,.job-card-body"))values.push(...(box as HTMLElement).innerText.split("\n"))
  let fallback=values.some(t=>t&&invalid.test(t))?"特殊字体未确认":"未找到薪资字段"
  if(!renderedValues.length&&values.some(text=>text&&invalid.test(text))){
   for(const part of box.querySelectorAll<HTMLElement>("span,b,strong,em,i")){
    const raw=part.innerText
    if(!raw||raw.length>38||!invalid.test(raw)||!/[kK万千]/.test(raw)||!shown(part))continue
    renderedValues.push(renderedSalary(part))
   }
  }
  for(const text of [...values,...renderedValues]){
   if(!text||invalid.test(text))continue
   const normalized=text.normalize("NFKC").replace(/[\u200B-\u200F\uFEFF]/g,"").replace(/[–—−‑﹣]/g,"-")
   if(/年薪|税后|日薪|时薪|\/(?:年|天|日|时|小时)|每小时|每年|每天/.test(normalized))continue
   const range=normalized.match(/(?<![\d.])\d+(?:\.\d+)?\s*[kK万千]?\s*[-~至]\s*\d+(?:\.\d+)?\s*[kK万千](?:\s*[·•×*]\s*\d+薪)?/g)
   if(range?.length===1)return range[0].replace(/\s/g,"")
   const value=normalized.replace(/\s+/g,"").replace(/^[税前]*月?薪(?:资|酬)?(?:范围|待遇)?[:：]?/,"")
   if(/^(?:薪资)?面议$/.test(value))fallback="面议"
   if(/^(?:\d+(?:\.\d+)?[kK万千]?(?:[-~至]\d+(?:\.\d+)?)?[kK万千]|[\d,]{4,}(?:[-~至][\d,]{4,})?元?)(?:以上|以下|\+)?(?:\/月)?(?:[·•×*]?\d+薪)?$/.test(value))return value
  }
  return fallback
 }
 let current:any
 function visible(node:HTMLElement){
  return node.checkVisibility({opacityProperty:true,visibilityProperty:true})&&
   Array.from(node.getClientRects()).some(rect=>rect.width>0&&rect.height>0&&rect.bottom>0&&rect.right>0&&rect.top<innerHeight&&rect.left<innerWidth)
 }
 function blocked(){
  const dialogs=Array.from(document.querySelectorAll<HTMLElement>(".login-dialog,.verify-dialog,#captcha")).filter(visible)
  if(dialogs.some(node=>node.matches(".verify-dialog,#captcha")))return "页面显示安全验证，请在原页完成验证后继续"
  return dialogs.length?"页面显示登录弹窗，请检查登录状态后继续":""
 }
 function searchIssue(){
  if(!group)return ""
  const url=new URL(location.href)
  if(url.origin!==new URL(group.url).origin||!/^\/web\/geek\/jobs?\/?$/.test(url.pathname))return "已离开职位列表，请返回原搜索页"
  const input=Array.from(document.querySelectorAll<HTMLInputElement>(".search-input input,input.ipt-search,input[name=query],input[placeholder*='搜索职位']")).find(visible)
  const city=Array.from(document.querySelectorAll<HTMLElement>(".city-label,.city-select .label,.city-select .city-name,.city-filter .city-name,.city-select .city-text")).find(visible)?.innerText.trim().replace(/市$/,"")
  const code=url.searchParams.get("city")
  const query=url.searchParams.get("query")?.trim().toLowerCase()
  const word=group.word.toLowerCase()
  const typed=input?.value.trim().toLowerCase()
  if((code&&code!==group.code)||(city&&city!==group.city)||(!code&&!city))return "无法确认搜索城市为"+group.city+"，请检查城市筛选"
  if((query&&query!==word)||(typed&&typed!==word)||(!typed&&!query))return "无法确认搜索词为"+group.word+"，请检查搜索框"
  return ""
 }
 const searchMatches=()=>!searchIssue()
 function recruiterIds(box:Element,card?:Element){
  const ids=new Set<string>()
  const attrs=["data-recruiter-id","data-boss-id","data-bossid","data-encrypt-boss-id","data-encryptbossid","data-boss-uid","data-boss-enc-id","data-recruiterid"]
  const add=(value:string|null)=>{
   if(value&&/^[\w-]{1,128}$/.test(value)&&!/^(0|null|undefined|false|true)$/i.test(value))ids.add(value)
  }
  for(const root of [box,card]){
   if(!root)continue
   for(const node of [root,...fields(root,attrs.map(a=>"["+a+"]").join(",")+",a[href]")]){
    for(const attr of attrs)add(node.getAttribute(attr))
    if(!(node instanceof HTMLAnchorElement)||node.origin!==location.origin)continue
    add(node.pathname.match(/^\/boss_detail\/([\w-]+)(?:\.html)?\/?$/)?.[1])
    const url=new URL(node.href)
    for(const name of ["bossId","encryptBossId","recruiterId","boss_id"])add(url.searchParams.get(name))
   }
  }
  return [...ids]
 }
 const recruiter=(root:Element)=>{const ids=recruiterIds(root);return ids.length===1?ids[0]:""}
 const nameSelector=".recruiter-name,.boss-info .name,.boss-name,.job-boss-info .name,.boss-info .boss-title,.recruiter-info .name,.job-card-boss .name,.boss-real-name,.boss-info-attr .name,.job-boss-name,.boss-info .name-text,.boss-info .boss-info-name,.boss-title .name,.job-card-footer .boss-info,.info-public .name,.job-boss-info .boss-title,.boss-info h2,.boss-info h3"
 function names(root:Element){
  const nodes=fields(root,nameSelector).filter(n=>!n.closest(descriptionSelector))
  if(!nodes.length){
   const labels=fields(root,".boss-info,.job-boss-info,.recruiter-info,.job-card-boss,.boss-title,.boss-info-attr,.boss-info-box,.job-detail-boss")
   return labels.flatMap(n=>n.innerText.match(/[\p{Script=Han}]{1,3}(?:先生|女士|老师)/gu)||[])
  }
  return nodes.filter(n=>!nodes.some(other=>other!==n&&n.contains(other)))
   .filter(n=>!n.closest("a[href*='/gongsi/'],.company-name,.company-title,.company-info,.company-text"))
   .map(n=>n.innerText.split(/[\n·•|｜]|(?:刚刚|今日|昨日|本周|本月|近期|\d+分钟|\d+小时|\d+[天日])(?:内|前)?活跃|在线/)[0].trim().replace(/\s+(?:HR|人事|招聘|总监|经理|技术).*$/i,""))
   .filter(label=>label&&!isCompanyLabel(label))
 }
 const recruiterName=(root:Element)=>names(root)[0]?.slice(0,40)||""
 const buttons=".btn-startchat,.btn-chat,.op-btn-chat,.btn-start-chat,.job-chat-btn,.btn-communicate,.btn-greet,.chat-btn,.start-chat,.btn-chat-start,.btn-startChat,.btn,.op-btn"
 const semantic="button,a,[role=button]"
 const actionLabel=(node:HTMLElement)=>normalize(node.innerText||node.getAttribute("aria-label")||"").replace(/[\u200B-\u200F\uFEFF]/g,"")
 function unsafeButton(button:HTMLElement){
  if(button.closest('form,[disabled],[aria-disabled=true],[inert],[target],[download],.disabled,.is-disabled'))return "沟通按钮不可用"
  const anchor=button.closest("a[href]")
  if(anchor&&!/^(?:#|javascript:\s*(?:void\s*\(\s*0\s*\))?\s*;?)$/i.test(anchor.getAttribute("href")!.trim()))return "沟通入口为跳转链接"
  return ""
 }
 function contact(box:HTMLElement){
  const nodes=fields(box,buttons+","+semantic+",[class*='chat' i],[class*='communicat' i],.job-detail-op div,.job-op div,.job-detail-header span,.job-detail-header div,[class*='btn' i]")
   .filter(node=>!node.closest(descriptionSelector+",.company-intro,.company-description,"+cardSelector)&&
    /^(立即沟通|继续沟通|已沟通|已联系)$/.test(actionLabel(node))&&
    (node.matches(semantic+","+buttons)||getComputedStyle(node).cursor==="pointer"))
  // Count one control for nested wrappers, but never merge two sibling actions.
  const leaves=nodes.filter(n=>!nodes.some(other=>other!==n&&n.contains(other)))
  const controls=[...new Set(leaves.map(n=>n.closest<HTMLElement>(semantic)||n.closest<HTMLElement>(buttons)||n))]
   .filter(n=>box.contains(n))
  if(controls.some(node=>/^(继续沟通|已沟通|已联系)$/.test(actionLabel(node))))return {history:"已联系",issue:"已有会话"}
  if(controls.length!==1||actionLabel(controls[0])!=="立即沟通")return {history:"未知",issue:controls.length?"沟通按钮不唯一":"未找到立即沟通按钮"}
  const button=controls[0]
  const issue=unsafeButton(button)
  return {history:"未联系",button,issue}
 }
 // The receipt is a separate modal, not part of the job description or a chat invitation.
 function successNotice(){
  const titles=fields(document,'h1,h2,h3,h4,h5,[role=heading],.dialog-title,.dialog-header,.title')
   .filter(n=>/^已向BOSS发送消息[!！。]?$/i.test(actionLabel(n))&&
    !n.closest(descriptionSelector+","+cardSelector+",.message-content,form"))
  const leaves=titles.filter(n=>!titles.some(other=>n!==other&&n.contains(other)))
  if(!leaves.length)return null
  if(leaves.length!==1)return {stay:null}
  for(let scope=leaves[0].parentElement;scope&&scope!==document.body;scope=scope.parentElement){
   if(scope.matches('main,nav,aside,form')||fields(scope,cardSelector+","+descriptionSelector).length)break
   const actions=fields(scope,semantic)
   const stay=actions.filter(n=>actionLabel(n)==="留在此页")
   if(stay.length){
    const safe=stay.length===1&&!unsafeButton(stay[0])&&!scope.querySelector('input:not([type=hidden]),textarea,[contenteditable=true]')
    return {stay:safe?stay[0]:null}
   }
   if(scope.matches('dialog,[role=dialog],.dialog-wrap,.dialog-container,[aria-modal=true]'))break
  }
  return {stay:null}
 }
 async function dismissNotice(stay:HTMLElement){
  // Only the in-place dismissal is allowed. Never click "继续沟通" or a generic confirm.
  if(blocked()||!stay.isConnected||!clickable(stay)||successNotice()?.stay!==stay)return "confirmedBlocked"
  stay.click()
  for(let i=0;i<18;i++){
   await sleep(100)
   if(!successNotice()&&(!stay.isConnected||!shown(stay)))return "confirmed"
  }
  return "confirmedBlocked"
 }
 function greet(message:any,_sender:any,reply:(value:string)=>void){
  if(message.type!=="greet"||message.id!==id||stopped)return
  const job=current
  const sameJob=()=>job===current&&!stopped&&searchMatches()&&!blocked()&&job.path===location.pathname&&
   job.box.isConnected&&job.card.isConnected&&job.link.isConnected&&job.card.contains(job.link)&&jobPath(job.link)===job.key&&
   matchesJob(job.box,job.key)&&contactRoot(job.box,job.key)===job.root
  if(!continuous||!job?.card||!job.recruiterKey||job.key!==message.jobKey||job.used||job.contactIssue||
     job.recruiterKey!==message.recruiterKey||job.recruiterAlias!==(message.recruiterAlias||"")||!sameJob()||
     job.card.innerText!==job.cardText||job.text!==job.box.innerText||job.titleText!==jobTitle(job.root)||!descriptionOf(job.box).complete){
   reply("skipped")
   return
  }
  const {button,issue}=contact(job.root)
  if(!button||issue||button!==job.button||!clickable(button)||person(job.root,job.card).signature!==job.signature){
   reply("skipped")
   return
  }
  job.used=true
  const receipt=()=>fields(document,'[role="alert"],[role="status"],.toast,.message-success,.toast-content,.dialog-title,.dialog-con,.greet-success,.chat-success')
   .some(node=>/^(招呼已发送|打招呼成功|已发送招呼语?|招呼语已发送|已成功发送招呼语|招呼发送成功)[!！。]?$/.test(node.innerText.trim()))
  if(receipt()||successNotice()){reply("skipped");return}
  let handling=false,verified=false
  function check(){
   if(handling)return
   const notice=successNotice()
   if(!notice&&!receipt())return
   if(!sameJob()||person(job.root,job.card).signature!==job.signature)return
   if(notice){
    verified=true
    if(!notice.stay||!clickable(notice.stay))return
    handling=true
    dismissNotice(notice.stay).then(finish,()=>finish("confirmedBlocked"))
   }else finish("confirmed")
  }
  let done=false
  function finish(status:string){
   if(done)return
   done=true
   watch.disconnect()
   clearInterval(poll)
   clearTimeout(timeout)
   reply(status)
  }
  // Animation and asynchronous footer rendering need a visibility check after DOM insertion.
  const watch=new MutationObserver(check)
  const poll=setInterval(check,240)
  const timeout=setTimeout(()=>finish(verified?"confirmedBlocked":"unknown"),10000)
  watch.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["class","style","hidden"]})
  button.click()
  return true
 }
 if(!inspectOnly)chrome.runtime.onMessage?.addListener(greet)
 const cardSelector=".job-card-wrapper,.job-card-box,.job-card-wrap,.job-card-left,.job-card-body"
 const jobPath=(link:HTMLAnchorElement)=>link?.pathname.match(/^\/job_detail\/([\w-]+)\.html/)?.[1]
 const descriptionSelector=".job-sec-text,.job-description,.job-desc,.job-description-text,.jd-content,.job-detail-body .desc,.job-detail-content .desc,.job-detail-info .desc"
 const companySelector=".company-name,.company-info .name,.company-title,.company-info .company-name,.company-text,.company-name-box .name,.brand-name,.sider-company a,.job-company-info .name,.job-card-company .name,.company-name-box a,.boss-info .company-name"
 const titleSelector=".job-name,.job-title,h1,h2,h3,.job-detail-header .name"
 const citySelector=".job-area,.text-city,.job-location,.job-city,.location-text,.job-info .location,.company-location,.job-card-footer .location"
 function descriptions(root:Element|Document){
  const excluded=cardSelector+",.company-intro,.company-detail,.company-description,.job-address,.boss-info,.job-benefits,.job-welfare"
  const candidates=fields(root,descriptionSelector+",.job-detail-section .text,.job-detail .text,.job-detail-section .desc")
   .filter(node=>!node.closest(excluded)&&node.innerText.trim())
  const primary=candidates.filter(node=>node.matches(descriptionSelector))
  if(primary.length)return primary
  // Use a labelled section when the site renames its description class.
  const labelled=fields(root,"h2,h3,h4,.section-title,.job-detail-title,.job-sec-title")
   .filter(n=>/^(职位描述|岗位描述|职位详情|岗位职责|工作职责|任职要求|岗位要求)[：:]?$/.test(n.innerText.trim())&&!n.closest(excluded))
   .map(n=>n.nextElementSibling)
   .filter((n):n is HTMLElement=>n instanceof HTMLElement&&shown(n)&&!!n.innerText.trim()&&!n.matches("a,button,h2,h3,h4")&&!n.closest(excluded))
  if(labelled.length)return labelled
  return candidates.filter(node=>{
   const section=node.closest(".job-detail-section")||node.parentElement?.closest(".job-detail")
   const heading=section&&find(section,"h2,h3,h4,.section-title")
   return section&&(!heading&&candidates.length===1||/职位描述|岗位描述|职位详情|岗位职责|工作职责|任职要求|岗位要求/.test(heading)||
    /岗位职责|任职要求|岗位要求|职位描述/.test(node.innerText))
  })
 }
 function descriptionOf(box:HTMLElement){
  const parts=descriptions(box)
  const nodes=parts.filter(node=>!parts.some(other=>other!==node&&other.contains(node)))
  const text=nodes.map(n=>n.innerText.trim()).join("\n")
  const more=/展开全文|展开更多|展开全部|查看更多职位描述/
  const folded=nodes.some(n=>{
   const section=n.closest(".job-detail-section,.job-sec,.job-description")||n
   const next=n.nextElementSibling
   return more.test(n.innerText)||!!(next instanceof HTMLElement&&shown(next)&&next.matches("button,a,[role=button],.more,.expand")&&more.test(next.innerText))||
    fields(section,"button,a,[role=button],.more,.expand").some(control=>!control.closest(".company-intro,.company-detail,.company-description")&&more.test(control.innerText))||
    (Number(getComputedStyle(n).webkitLineClamp)>0&&n.scrollHeight>n.clientHeight+1)
  })
  return {text,complete:!!text&&!folded&&!/^(加载中[.…。]*|暂无职位描述|暂无描述)$/.test(text)}
 }
 function jobTitle(root:Element){
  return find(root,".job-name,.job-detail-header h1,.job-detail-header .name,h1")||find(root,titleSelector)
 }
 const normalize=(text:string)=>text.normalize("NFKC").replace(/\s+/g,"")
 const isCompanyLabel=(label:string)=>/(?:公司|集团|事务所|研究院|企业)$/.test(label)||/^某(?:大型|知名|\d+强|上市)/.test(label)
 function companyText(box:Element){
  const explicit=find(box,companySelector)||find(box,'a[href*="/gongsi/"]')
  if(explicit)return explicit.split(/[·•\n]/)[0].trim()
  // Some cards put an anonymous employer in the field normally used for a person.
  return fields(box,nameSelector).map(n=>n.innerText.split(/[·•\n]/)[0].trim()).find(isCompanyLabel)||""
 }
 function selectedCard(key:string){
  const link=Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/job_detail/"]'))
   .find(a=>jobPath(a)===key&&a.closest(cardSelector)&&shown(a))
  const card=link?.closest<HTMLElement>("li")||link?.closest<HTMLElement>(cardSelector)
  const active=".active,.selected,.is-active,.is-selected,[aria-selected=true],.job-card-active,.job-card-selected"
  return card&&(card.matches(active)||Array.from(card.querySelectorAll(cardSelector)).some(n=>n.matches(active)))?card:null
 }
 function identityIssue(box:HTMLElement,key:string){
  const owner=box.closest<HTMLElement>("[data-job-id],[data-job-key]")
  if(owner&&owner!==box)return "未到达岗位容器"
  const declared=box.dataset.jobId||box.dataset.jobKey
  if(declared&&declared!==key)return "岗位编号不一致"
  const links=Array.from(box.querySelectorAll<HTMLAnchorElement>('a[href*="/job_detail/"]')).filter(shown)
  if(links.length)return links.every(link=>jobPath(link)===key)?"":"存在其他职位链接"
  if(declared)return ""
  const card=selectedCard(key)
  if(!card||box.contains(card)||card.contains(box))return "未确认列表选中状态"
  const title=normalize(jobTitle(card))
  const company=normalize(find(card,companySelector))
  if(!title||!company||/[.…]{2,}|…/.test(company+title))return "列表职位名或公司名不完整"
  if(title!==normalize(jobTitle(box)))return "详情职位名缺失或不一致"
  if(company!==normalize(find(box,companySelector)))return "详情公司名缺失或不一致"
  const other=Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/job_detail/"]')).some(a=>{
   const row=a.closest("li")||a.closest(cardSelector)
   return row&&shown(a)&&jobPath(a)!==key&&normalize(jobTitle(row))===title&&normalize(find(row,companySelector))===company
  })
  return other?"同公司有多个同名职位":""
 }
 const matchesJob=(box:HTMLElement,key:string)=>!identityIssue(box,key)
 // Keep the description anchor and its validation independent of the surrounding action bar.
 function contactRoot(box:HTMLElement,key:string){
  let root=box
  for(let parent=box.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
   if(parent.matches("main,nav,aside,[role=dialog],"+related+","+cardSelector)||fields(parent,cardSelector).length)break
   const declared=parent.dataset.jobId||parent.dataset.jobKey
   if(declared&&declared!==key)break
   if(fields(parent,"[data-job-id],[data-job-key]").some(n=>(n.dataset.jobId||n.dataset.jobKey)!==key))break
   if(fields(parent,'a[href*="/job_detail/"]').some(n=>jobPath(n as HTMLAnchorElement)!==key))break
   if(descriptions(parent).some(n=>!box.contains(n)&&!n.contains(box)))break
   if(declared===key||parent.matches(".job-detail,.job-detail-box,.job-detail-container,.job-detail-right,.job-detail-wrap,.job-detail-wrapper,.job-detail-panel,.job-detail-content,.job-detail-main,.job-detail-body,.job-detail-info,.job-detail-card,.job-detail-section,.job-detail-box-wrap,[class*='job-detail-']"))root=parent
  }
  return root
 }
 function person(root:HTMLElement,card:HTMLElement){
  const ids=recruiterIds(root,card)
  const companies=new Set([companyText(root),companyText(card)].map(normalize).filter(Boolean))
  const people=new Set([...names(root),...names(card)].map(normalize).filter(label=>label&&!companies.has(label)))
  const name=[...people][0]||"", company=[...companies][0]||""
  const signature=JSON.stringify([ids,[...people],[...companies]])
  const conflict=ids.length>1?"招聘者编号冲突":people.size>1?"招聘者姓名冲突":companies.size>1?"公司名称冲突":""
  const validName=/^[\p{Script=Han}a-zA-Z]{2,20}$/u.test(name)&&
   !/^(?:先生|女士|老板|招聘者|招聘官|招聘经理|人事|人事经理|人力资源|HR|HRBP|匿名|未公开|BOSS|在线|刚刚活跃)$/i.test(name)
  const validCompany=company.length>=2&&company.length<=100&&!/…|\.\.|保密|未公开|匿名|^某.*(?:公司|企业|集团)$|^公司$/.test(company)
  const alias=validName&&validCompany&&!conflict?JSON.stringify([company.toLowerCase(),name.toLowerCase()]):""
  const issue=conflict||(!ids.length&&!alias?(!validName?"缺少可核对的招聘者姓名":"缺少可核对的公司名称"):"")
  return {signature,name,company,alias,issue,id:issue?"":ids[0]||""}
 }
 async function aliasKey(alias:string){
  if(!alias)return ""
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(alias))
  return "profile:"+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("")
 }
 function clickable(button:HTMLElement){
  if(!visible(button)||getComputedStyle(button).pointerEvents==="none")return false
  const r=button.getBoundingClientRect()
  const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
  return !!hit&&button.contains(hit)
 }
 function connection(box:HTMLElement,card:HTMLElement,key:string){
  const root=contactRoot(box,key)
  const action=contact(root)
  const who=person(root,card)
  const issues=[action.issue,who.issue].filter(Boolean)
  if(action.button&&!action.issue&&!clickable(action.button))issues.push("沟通按钮被遮挡或不在可视区")
  return {root,action,who,issues}
 }
 function anchor(key:string){
  let issue=""
  const parts=descriptions(document)
  for(const desc of parts){
   for(let box=desc.parentElement;box&&box!==document.body;box=box.parentElement){
    if(fields(box,cardSelector).length)break
    issue=identityIssue(box,key)
    if(!issue)return {box,issue}
    if(box.matches("[data-job-id],[data-job-key]"))break
   }
  }
  return {box:undefined,issue:parts.length?"详情与列表无法唯一匹配："+(issue||"找不到独立详情区"):"未识别职位描述"}
 }
 const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
 async function stableSalary(box:HTMLElement){
  let value=visibleSalary(box)
  if(value!=="特殊字体未确认")return value
  for(const delay of [250,650]){
   await sleep(delay)
   if(stopped||!box.isConnected)break
   value=visibleSalary(box)
   if(value!=="特殊字体未确认")break
  }
  if(!stopped&&value==="特殊字体未确认")return await screenSalary(box).catch(()=>"")||value
  return value
 }
 async function nativeFilters(ready:()=>Promise<boolean>){
  if(!group)return
  const statuses:string[]=["薪资：逐岗识别"]
  const filterNodes=()=>Array.from(document.querySelectorAll<HTMLElement>("span,button,div,li,a,[role=combobox]"))
   .filter(node=>node.childElementCount<4&&!node.closest("form,.job-card-wrapper,.job-detail,.job-card-box")&&visible(node))
  const include=(label:string,value:string)=>{
   if(label==="学历要求")return !/硕士|博士/.test(value)
   if(label==="工作经验"){
    const min=value.match(/^(\d+)(?:[-~至]\d+年|年以上)/)
    return !min||Number(min[1])<=group.years
   }
   return true
  }
  for(const label of ["工作经验","学历要求"]){
   const trigger=filterNodes().reverse().find(node=>node.innerText.trim()===label&&!node.closest("a[href],form"))
   statuses.push(label+"：卡片复核")
   if(!trigger||!await ready())continue
   trigger.click()
   await sleep(300)
   const root=trigger.closest<HTMLElement>(".filter-item,.select-item,.dropdown,.filter-select,.select-wrap,.condition-item")||trigger.parentElement
   if(!root)continue
   const options=Array.from(root.querySelectorAll<HTMLElement>('label:has(input[type=checkbox]),[role=checkbox],.multiple .option,.multi-select .option'))
    .filter(node=>visible(node)&&!node.closest('a,form')&&!/^(不限|全部|多选|确定|清空)$/.test(node.innerText.trim()))
   const selected=(node:HTMLElement)=>node.matches(".selected,.active,[aria-checked=true]")||!!node.querySelector("input:checked")
   const wanted=options.filter(node=>include(label,node.innerText.trim().replace(/\s/g,"").replace(/[–—]/g,"-")))
   const confirm=Array.from(root.querySelectorAll<HTMLElement>("button,span,div.btn")).find(node=>visible(node)&&node.innerText.trim()==="确定"&&!node.closest("form,a"))
   if(confirm&&wanted.length&&wanted.length<options.length&&!options.some(selected)){
    for(const option of wanted){
     if(!await ready()||!option.isConnected||!visible(option))break
     if(!selected(option))option.click()
     await sleep(80)
    }
    if(wanted.every(selected)&&visible(confirm)&&await ready()){
     confirm.click()
     await sleep(900)
     statuses[statuses.length-1]=label+"：已提交并复核"
     continue
    }
   }
   if(trigger.isConnected&&trigger.getAttribute("aria-expanded")!=="false"&&await ready())trigger.click()
  }
  await send("filters",{status:statuses.join(" · ")})
 }
 async function scan(){
  const visited=new Set<string>()
  const issue=()=>blocked()||searchIssue()||(!/^\/web\/geek\/jobs?\/?$/.test(location.pathname)?"已离开职位列表，请返回原搜索页":"")
  const valid=()=>!stopped&&!issue()
  const ready=async()=>valid()&&await send("poll")==="RUN"&&valid()
  let last:HTMLElement|undefined
  let empty=0
  let stage="核对搜索条件"
  try{
   if(group){
    for(let i=0;i<20&&!stopped;i++){
     if(blocked())break
     if(searchMatches()&&document.querySelector(cardSelector))break
     if(searchMatches()&&/没有找到相关职位|暂无相关职位|没有符合条件的职位/.test(document.body.innerText)&&!blocked()){
      await nativeFilters(ready)
      if(document.querySelector(cardSelector))break
      await send("end",{detail:"页面提示无搜索结果"})
      return
     }
     await sleep(400)
    }
    if(issue())throw Error(issue())
    await nativeFilters(ready)
   }
   while(await ready()){
    stage="读取职位列表"
    const links=Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/job_detail/"]'))
     .filter(a=>a.closest(cardSelector)&&shown(a)&&jobPath(a))
    let link=links.find(a=>!visited.has(jobPath(a)!))
    if(!link){
     if(!last)throw Error("未识别职位列表，请检查当前页面")
     if(++empty>3){await send("end",{detail:"连续 4 次未找到新职位卡片"});return}
     last.scrollIntoView({block:"start"})
     await sleep(1200)
     continue
    }
    empty=0
    const key=jobPath(link)!
    let card=link.closest<HTMLElement>("li")||link.closest<HTMLElement>(cardSelector)!
    last=card
    const title=jobTitle(card)||link.innerText.trim()
    const cardCity=find(card,citySelector)||find(card,".location")||
     card.innerText.split("\n").map(s=>s.trim()).find(s=>/^[\u4e00-\u9fa5]{2,6}市?[·•]/.test(s))||""
    const tags=fields(card,".tag-list li,.job-tags span,.job-tag,.tag-list span,.job-info .tag,.info-public span")
     .map(node=>node.innerText.trim()).filter(Boolean).join("\n")||find(card,".tag-list,.job-tags")
    const listed={jobKey:key,title,city:cardCity,company:companyText(card),salaryText:await stableSalary(card),recruiterName:recruiterName(card),recruiterKey:recruiter(card),
     body:tags,source:group?group.city+" "+group.word:"列表",cleanUrl:location.origin+link.pathname,complete:false,history:"未知",detail:false}
    const screening=await send("screen",{job:listed})
    if(screening==="SKIP"){visited.add(key);continue}
    if(screening!=="RUN"||!valid())break
    stage="切换并读取职位详情"
    const detail=()=>anchor(key).box
    if(!detail()){
     const item=card.querySelector<HTMLElement>(".job-card-body,.job-card-box")||card
     if(item.closest("a,button,form")||!item.isConnected)throw Error("无法在原页安全切换职位")
     item.click()
    }
    let box:HTMLElement|undefined
    // Give a delayed panel a second read without clicking twice or navigating away.
    for(const polls of [12,8]){
     for(let i=0;i<polls&&valid();i++){
      await sleep(400)
      box=detail()
      if(box)break
     }
     if(box||!await ready())break
    }
    if(!valid())break
    async function skip(reason:string){
     visited.add(key)
     current=undefined
     await send("batch",{jobs:[{...listed,readError:reason}]})
    }
    if(!box){
     await skip(anchor(key).issue||"详情尚未稳定")
     continue
    }
    let text=box.innerText
    let stable=false
    for(let attempt=0;attempt<5;attempt++){
     await sleep(600)
     const updated=detail()
     if(!updated)continue
     if(updated===box&&updated.innerText===text){stable=true;break}
     box=updated
     text=box.innerText
    }
    if(!await ready())break
    if(!stable||!box.isConnected||!matchesJob(box,key)||box.innerText!==text){
     await skip("详情尚未稳定")
     continue
    }
    // A list framework can replace the card node on selection. Rebind only to the same job.
    if(!link.isConnected||!card.isConnected){
     const replacement=Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/job_detail/"]'))
      .find(a=>shown(a)&&a.closest(cardSelector)&&jobPath(a)===key)
     if(!replacement){await skip("列表卡片已变化");continue}
     link=replacement
     card=link.closest<HTMLElement>("li")||link.closest<HTMLElement>(cardSelector)!
     last=card
    }
    // The recruiter and the action bar frequently hydrate after the job text.
    stage="复核沟通入口和薪资"
    let info=connection(box,card,key)
    for(let attempt=0;attempt<4&&info.action.history!=="已联系"&&
        (info.action.history==="未知"||info.who.issue);attempt++){
     await sleep(350)
     if(!valid()||!box.isConnected||!card.isConnected)break
     info=connection(box,card,key)
    }
    if(!await ready())break
    if(continuous&&info.action.button&&!info.action.issue&&!info.who.issue&&!clickable(info.action.button)){
     info.action.button.scrollIntoView({block:"center",behavior:"instant"})
     await sleep(250)
     info=connection(box,card,key)
    }
    const {root,action,who,issues}=info
    const description=descriptionOf(box)
    const recruiterAlias=await aliasKey(who.alias)
    const recruiterKey=who.id||recruiterAlias
    const city=find(root,citySelector)||listed.city
    const salary=await stableSalary(root)
    if(!await ready())break
    if(!card.isConnected||!box.isConnected||box.innerText!==text||!matchesJob(box,key)||jobPath(link)!==key||
       contactRoot(box,key)!==root||person(root,card).signature!==who.signature||contact(root).button!==action.button){
     await skip("薪资复核时岗位发生变化")
     continue
    }
    const cardReadable=/^\d/.test(listed.salaryText)
    const contactIssue=issues.join("、")
    current={key,box,root,card,link,button:action.button,signature:who.signature,contactIssue,cardText:card.innerText,
     titleText:jobTitle(root),text,path:location.pathname,recruiterKey,recruiterAlias}
    const job={jobKey:key,title,city,listedCity:listed.city,company:listed.company||who.company,recruiterName:who.name||listed.recruiterName,
     salaryText:cardReadable||!/^\d/.test(salary)?listed.salaryText:salary,detailSalary:salary,source:group?group.city+" "+group.word:"连续筛选",
     cleanUrl:location.origin+link.pathname,detail:true,recruiterKey,recruiterAlias,contactIssue,
     complete:description.complete,history:action.history,
     tags:find(box,".job-info,.job-tags,.tag-list")+"\n"+tags,body:description.text}
    visited.add(key)
    stage="提交筛选结果"
    let status=await send("batch",{jobs:[job]})
    while(!stopped&&status==="WAIT"){
     stage="等待回执"
     await sleep(600)
     status=await send("poll")
    }
    if(status!=="RUN")return
    await sleep(900)
   }
   if(!stopped&&issue())await send("error",{reason:issue(),source:"列表读取",trigger:"核对搜索条件",stack:""})
  }catch(e){
   if(!stopped){
    const report=failure(e,"列表读取",stage)
    try{await send("error",report)}
    catch{void diagnostic({...report,trigger:stage+"（异常上报失败）"})}
   }
  }
  finally{stop()}
 }
 async function read(beat=false){
  if(stopped||busy)return
  busy=true
  try{
   if(!/^\/(?:web\/geek\/jobs?(?:\/|$)|job_detail\/)/.test(location.pathname)||blocked()){
    await send("error",{reason:blocked()||"已离开职位页",source:"详情读取",trigger:"检查页面状态",stack:""})
    return stop()
   }
   const jobs=[]
   const detail=location.pathname.startsWith("/job_detail/")
   const cards=detail?[document.body]:[...document.querySelectorAll(".job-card-wrapper,.job-card-box,.job-card-wrap,.job-card-left,.job-card-body")]
   for(const card of cards){
    const link=card.querySelector<HTMLAnchorElement>('a[href*="/job_detail/"]')||card.closest<HTMLAnchorElement>("a[href*='/job_detail/']")
    const path=detail?location.pathname:link?.pathname
    const key=path?.match(/^\/job_detail\/([\w-]+)\.html/)?.[1]
    if(!key)continue
    const box=detail?document.body:card.closest("li")||card
    if(!(box instanceof HTMLElement))continue
    const title=jobTitle(box)
    if(!title)continue
    const description=descriptionOf(box)
    const city=find(box,".job-area,.job-address,.location-text,.text-city,.job-location,.job-area-wrapper,.job-info .location,.job-card-footer .location,.company-location,.job-city,.job-address-text,.job-banner .text-city")||
     box.innerText.split("\n").map(s=>s.trim()).find(s=>/^[\u4e00-\u9fa5]{2,6}市?[·•]/.test(s))||""
    const salaryText=detail?await stableSalary(box):visibleSalary(box)
    if(stopped||detail&&location.pathname!==path)return
    const action=contact(box)
    const recruiterKey=recruiter(box)
    const source=new URL(location.href).searchParams.get("query")||"当前页"
    const signature=[description.text,description.complete,action.history,source,city,salaryText,recruiterKey].join("|")
    if(detail&&current?.signature!==signature)current={key,path,box,recruiterKey,signature,text:box.innerText}
    if(seen.get(key)===signature)continue
    seen.set(key,signature)
    if(seen.size>500)seen.delete(seen.keys().next().value)
    jobs.push({jobKey:key,title,company:find(box,".company-name,.sider-company a,.brand-name,.boss-name .company,.company-info .name"),city,salaryText,recruiterKey,recruiterName:recruiterName(box),detail,
     cleanUrl:"https://www.zhipin.com"+path,source,history:action.history,
     complete:description.complete,tags:find(box,".job-banner .info-primary p,.tag-list,.job-tags"),body:description.text})
   }
   if(jobs.length||beat) if(!await send(jobs.length?"batch":"beat",{jobs}))stop()
  }catch(e){
   stop()
   void diagnostic(failure(e,"详情读取",beat?"首次或定时读取":"页面变化后读取"))
  }finally{busy=false}
 }
 let timer:number
 const observer=new MutationObserver(()=>{
  clearTimeout(timer)
  timer=window.setTimeout(()=>read(),650)
 })
 if(typeof inspectOnly==="object"&&inspectOnly){
  // After a timeout or extension reload, only reconcile the exact original job and recruiter.
  const expected=inspectOnly
  return (async()=>{
   const notice=successNotice()
   if(!notice?.stay||blocked()||!/^\/web\/geek\/jobs?\/?$/.test(location.pathname))return "unknown"
   const box=anchor(expected.jobKey).box
   const link=fields(document,'a[href*="/job_detail/"]').find(n=>n.closest(cardSelector)&&jobPath(n as HTMLAnchorElement)===expected.jobKey)
   const card=link?.closest<HTMLElement>("li")||link?.closest<HTMLElement>(cardSelector)
   if(!box||!card)return "unknown"
   const root=contactRoot(box,expected.jobKey)
   const who=person(root,card)
   const alias=await aliasKey(who.alias)
   if(who.issue||!expected.recruiterKey||(who.id||alias)!==expected.recruiterKey||
      (expected.recruiterAlias||"")!==alias||!card.isConnected||!box.isConnected||!matchesJob(box,expected.jobKey)||
      person(root,card).signature!==who.signature)return "unknown"
   return dismissNotice(notice.stay)
  })()
 }
 if(inspectOnly){
  if(blocked())return blocked()
  const links=fields(document,'a[href*="/job_detail/"]').filter(n=>n.closest(cardSelector)) as HTMLAnchorElement[]
  const keys=new Set(links.map(jobPath).filter(Boolean))
  const matches=[]
  for(const key of keys){
   const box=anchor(key).box
   if(!box)continue
   const link=links.find(a=>jobPath(a)===key)!
   const card=link.closest<HTMLElement>("li")||link.closest<HTMLElement>(cardSelector)!
   const {root,action,who,issues}=connection(box,card,key)
   if(!descriptionOf(box).complete)issues.push("详情未读全")
   const identity=who.id?"招聘者编号":who.alias?"公司和招聘者姓名":"身份未确认"
   const label=who.issue?[...new Set([...names(root),...names(card)])].map(x=>x.slice(0,32)).join(" / "):who.name
   matches.push([jobTitle(card),identity,action.history,issues.join("、")||"沟通入口可用",
    who.company&&"公司 "+who.company,label&&"招聘者 "+label].filter(Boolean).join(" · "))
  }
  if(matches.length===1)return matches[0]
  return matches.length?"多个岗位同时可见，无法唯一确认":"请在职位列表选中一个岗位并等详情加载完成"
 }
 const interval=setInterval(async()=>{
  if(!continuous&&!group)return read(true)
  try{await send("beat")}
  catch(e){
   stop()
   void diagnostic(failure(e,"列表读取","发送心跳"))
  }
 },30000)
 function stop(){stopped=true;observer.disconnect();chrome.runtime.onMessage?.removeListener(greet);clearInterval(interval);clearTimeout(timer)}
 context.stopJobReader=stop
 if(continuous||group){void scan();return}
 observer.observe(document.body,{childList:true,subtree:true,characterData:true})
 read(true)
}
