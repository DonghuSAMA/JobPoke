export function isJobPage(url:string){
 try{
  const page=new URL(url)
  return ["https://zhipin.com","https://www.zhipin.com"].includes(page.origin)
   && /^\/(?:web\/geek\/jobs?(?:\/|$)|job_detail\/)/.test(page.pathname)
 }catch{return false}
}
export function observe(id:string,continuous=false,group?:{city:string,code:string,word:string,url:string,years:number}){
 const context=globalThis as any
 if(context.jobReaderBinding===id)return
 context.stopJobReader?.()
 context.jobReaderBinding=id
 const seen=new Map<string,string>()
 let busy=false,stopped=false
 const find=(root:Element|Document,selector:string)=>root.querySelector<HTMLElement>(selector)?.innerText?.trim()||""
 const send=(type:string,extra={})=>chrome.runtime.sendMessage({type,id,...extra})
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
   .find(n=>visible(n)&&n.innerText.length<32&&invalid.test(n.innerText)&&/[Kk万千]/.test(n.innerText))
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
  const nodes=box.querySelectorAll<HTMLElement>("[class*='salary' i],.job-pay,[data-salary],[data-salary-desc],[aria-label*='薪资'],[title*='K']")
  const values:string[]=[]
  const renderedValues:string[]=[]
  for(const node of nodes){
   values.push(node.innerText,node.title,node.dataset.salary,node.dataset.salaryDesc,node.getAttribute("aria-label"))
   if(node.innerText&&node.innerText.length<32&&invalid.test(node.innerText)){
    const rendered=renderedSalary(node)
    if(!invalid.test(rendered))renderedValues.push(rendered)
   }
   for(const part of node.querySelectorAll<HTMLElement>("[title],[aria-label]"))values.push(part.title,part.getAttribute("aria-label"))
  }
  const header=box.querySelector<HTMLElement>(".job-card-header,.job-title,.job-detail-header,.job-name-box")
  if(header)values.push(...header.innerText.split("\n"))
  if(box.matches("li,.job-card-wrapper,.job-card-box,.job-card-body"))values.push(...(box as HTMLElement).innerText.split("\n"))
  let fallback=values.some(t=>t&&invalid.test(t))?"特殊字体未确认":"未找到薪资字段"
  if(!renderedValues.length&&values.some(text=>text&&invalid.test(text))){
   for(const part of box.querySelectorAll<HTMLElement>("span,b,strong,em,i")){
    const raw=part.innerText
    if(!raw||raw.length>38||!invalid.test(raw)||!/[kK万千]/.test(raw))continue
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
 function recruiter(box:Element,card?:Element){
  const ids=new Set<string>()
  for(const root of [box,card]){
   if(!root)continue
   for(const node of [root,...root.querySelectorAll("[data-recruiter-id],[data-boss-id],[data-bossid],a[href*='/boss_detail/']")]){
    const value=node.getAttribute("data-recruiter-id")||node.getAttribute("data-boss-id")||node.getAttribute("data-bossid")||
     node.getAttribute("href")?.match(/\/boss_detail\/([\w-]+)/)?.[1]
    if(value&&/^[\w-]+$/.test(value)&&!["0","null","undefined"].includes(value))ids.add(value)
   }
  }
  return ids.size===1?[...ids][0]:""
 }
 const recruiterName=(root:Element)=>find(root,".recruiter-name,.boss-info .name,.boss-name,.job-boss-info .name,.boss-info .boss-title,.recruiter-info .name,.job-card-boss .name,.boss-real-name").split(/[\n·]/)[0].trim().slice(0,40)
 const buttons=".btn-startchat,.btn-chat,.op-btn-chat,.btn-start-chat,.job-chat-btn,.btn-communicate"
 function greet(message:any,_sender:any,reply:(value:string)=>void){
  if(message.type!=="greet"||message.id!==id||stopped)return
  const button=current?.box.querySelector(buttons)
  if(!current||!searchMatches()||!current.box.isConnected||current.key!==message.jobKey||current.used||blocked()||
     (continuous&&!matchesJob(current.box,current.key))||
     (current.card&&(!current.card.isConnected||current.card.innerText!==current.cardText))||
     current.path!==location.pathname||current.recruiterKey!==message.recruiterKey||
     recruiter(current.box,current.card)!==message.recruiterKey||current.text!==current.box.innerText||
     !(button instanceof HTMLElement)||!visible(button)||
     button.closest('a[href],form,[disabled],[aria-disabled="true"],[target]')||
     button.innerText.trim()!=="立即沟通"){
   reply("skipped")
   return
  }
  current.used=true
  const receipt=()=>Array.from(document.querySelectorAll<HTMLElement>('[role="alert"],.toast,.message-success'))
   .some(node=>node.getClientRects().length&&/^(招呼已发送|打招呼成功|已发送招呼语)$/.test(node.innerText.trim()))
  if(receipt()){reply("skipped");return}
  const watch=new MutationObserver(()=>{
   if(receipt()&&location.pathname===current?.path&&recruiter(current.box,current.card)===message.recruiterKey&&(!continuous||matchesJob(current.box,message.jobKey)))finish("confirmed")
  })
  function finish(status:string){watch.disconnect();clearTimeout(timeout);reply(status)}
  const timeout=setTimeout(()=>finish("unknown"),7000)
  watch.observe(document.body,{childList:true,subtree:true,characterData:true})
  button.click()
  return true
 }
 chrome.runtime.onMessage?.addListener(greet)
 const cardSelector=".job-card-wrapper,.job-card-box,.job-card-wrap,.job-card-left,.job-card-body"
 const jobPath=(link:HTMLAnchorElement)=>link?.pathname.match(/^\/job_detail\/([\w-]+)\.html/)?.[1]
 const descriptionSelector=".job-sec-text,.job-detail-section .text,.job-detail .text,.job-description,.job-detail-body .desc,.job-detail-content .desc,.job-detail-info .desc,.job-desc,.job-description-text,.job-detail-section .desc"
 const companySelector=".company-name,.company-info .name,.company-title,.company-info .company-name,.company-text"
 const titleSelector=".job-name,.job-title,h1,h2,h3,.job-detail-header .name"
 const normalize=(text:string)=>text.normalize("NFKC").replace(/\s+/g,"")
 function selectedCard(key:string){
  const link=Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/job_detail/"]'))
   .find(a=>jobPath(a)===key&&a.closest(cardSelector)&&a.getClientRects().length)
  const card=link?.closest<HTMLElement>("li")||link?.closest<HTMLElement>(cardSelector)
  const active=".active,.selected,.is-active,.is-selected,[aria-selected=true],.job-card-active"
  return card&&(card.matches(active)||card.querySelector(active))?card:null
 }
 function matchesJob(box:HTMLElement,key:string){
  const declared=box.dataset.jobId||box.dataset.jobKey
  if(declared&&declared!==key)return false
  const links=Array.from(box.querySelectorAll<HTMLAnchorElement>('a[href*="/job_detail/"]'))
  if(links.length)return links.every(link=>jobPath(link)===key)
  if(declared)return true
  const card=selectedCard(key)
  if(!card||box.contains(card)||card.contains(box))return false
  const title=normalize(find(card,titleSelector))
  const company=normalize(find(card,companySelector))
  if(!title||!company||/[.…]{2,}|…/.test(company+title))return false
  if(title!==normalize(find(box,titleSelector))||company!==normalize(find(box,companySelector)))return false
  const other=Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/job_detail/"]')).some(a=>{
   const row=a.closest("li")||a.closest(cardSelector)
   return row&&jobPath(a)!==key&&normalize(find(row,titleSelector))===title&&normalize(find(row,companySelector))===company
  })
  return !other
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
  try{
   if(group){
    for(let i=0;i<20&&!stopped;i++){
     if(blocked())break
     if(searchMatches()&&document.querySelector(cardSelector))break
     if(searchMatches()&&/没有找到相关职位|暂无相关职位|没有符合条件的职位/.test(document.body.innerText)&&!blocked()){
      await nativeFilters(ready)
      if(document.querySelector(cardSelector))break
      await send("end")
      return
     }
     await sleep(400)
    }
    if(issue())throw Error(issue())
    await nativeFilters(ready)
   }
   while(await ready()){
    const links=Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/job_detail/"]'))
     .filter(a=>a.closest(cardSelector)&&a.getClientRects().length&&jobPath(a))
    const link=links.find(a=>!visited.has(jobPath(a)!))
    if(!link){
     if(!last)throw Error("未识别职位列表，请检查当前页面")
     if(++empty>3){await send("end");return}
     last.scrollIntoView({block:"start"})
     await sleep(1200)
     continue
    }
    empty=0
    const key=jobPath(link)!
    const card=link.closest<HTMLElement>("li")||link.closest<HTMLElement>(cardSelector)!
    last=card
    const title=find(card,".job-name,h3")||link.innerText.trim()
    const cardCity=find(card,".job-area,.job-location,.company-location,.location,.job-city")||
     card.innerText.split("\n").find(s=>/^[\u4e00-\u9fa5]{2,6}市?[·•]/.test(s))||""
    const tags=Array.from(card.querySelectorAll<HTMLElement>(".tag-list li,.job-tags span,.job-tag,.tag-list span,.job-info .tag,.info-public span"))
     .map(node=>node.innerText.trim()).filter(Boolean).join("\n")||find(card,".tag-list,.job-tags")
    const listed={jobKey:key,title,city:cardCity,company:find(card,companySelector),salaryText:await stableSalary(card),recruiterName:recruiterName(card),recruiterKey:recruiter(card),
     body:tags,source:group?group.city+" "+group.word:"列表",cleanUrl:location.origin+link.pathname,complete:false,history:"未知",detail:false}
    const screening=await send("screen",{job:listed})
    if(screening==="SKIP"){visited.add(key);continue}
    if(screening!=="RUN"||!valid())break
    const detail=()=>{
     for(const desc of document.querySelectorAll<HTMLElement>(descriptionSelector)){
      if(!desc.getClientRects().length||desc.closest(cardSelector))continue
      for(let box=desc.parentElement;box&&box!==document.body&&!box.querySelector(cardSelector);box=box.parentElement){
       if(matchesJob(box,key))return box
      }
     }
    }
    if(!detail()){
     const item=card.querySelector<HTMLElement>(".job-card-body,.job-card-box")||card
     if(item.closest("a,button,form")||!item.isConnected)throw Error("无法在原页安全切换职位")
     item.click()
    }
    let box:HTMLElement|undefined
    for(let i=0;i<15&&valid();i++){
     await sleep(400)
     box=detail()
     if(box)break
    }
    if(!valid())break
    async function skip(reason:string){
     visited.add(key)
     current=undefined
     await send("batch",{jobs:[{...listed,readError:reason}]})
    }
    if(!box){
     await skip(document.querySelector(descriptionSelector)?"详情与列表无法唯一匹配":"未识别职位描述")
     continue
    }
    let text=box.innerText
    for(let attempt=0;attempt<5;attempt++){
     await sleep(600)
     const updated=detail()
     if(!updated)continue
     if(updated===box&&updated.innerText===text)break
     box=updated
     text=box.innerText
    }
    if(!await ready())break
    if(!box.isConnected||!matchesJob(box,key)||box.innerText!==text){
     await skip("详情尚未稳定")
     continue
    }
    const description=find(box,descriptionSelector)
    const action=find(box,buttons)
    const recruiterKey=recruiter(box,card)
    const city=find(box,".job-area,.text-city,.job-location,.job-city,.location-text")||
     find(card,".job-area,.job-location,.company-location,.location,.job-city")||
     card.innerText.split("\n").find(s=>/^[\u4e00-\u9fa5]{2,6}市?[·•]/.test(s))||""
    const salary=await stableSalary(box)
    if(!await ready())break
    if(!card.isConnected||!box.isConnected||box.innerText!==text||!matchesJob(box,key)||jobPath(link)!==key){
     await skip("薪资复核时岗位发生变化")
     continue
    }
    const cardReadable=/^\d/.test(listed.salaryText)
    current={key,box,card,cardText:card.innerText,text,path:location.pathname,recruiterKey}
    const job={jobKey:key,title,city:city||listed.city,company:listed.company||find(box,companySelector),recruiterName:recruiterName(box)||listed.recruiterName,
     salaryText:cardReadable||!/^\d/.test(salary)?listed.salaryText:salary,detailSalary:salary,source:group?group.city+" "+group.word:"连续筛选",
     cleanUrl:location.origin+link.pathname,detail:true,recruiterKey,
     complete:!!description&&!/展开全文|展开更多/.test(text),
     history:action==="立即沟通"?"未联系":/继续沟通|已沟通/.test(action)?"已联系":"未知",
     body:find(box,".job-info,.job-tags,.tag-list")+"\n"+tags+"\n"+description}
    visited.add(key)
    let status=await send("batch",{jobs:[job]})
    while(!stopped&&status==="WAIT"){
     await sleep(600)
     status=await send("poll")
    }
    if(status!=="RUN")return
    await sleep(900)
   }
   if(!stopped&&issue())await send("error",{reason:issue()})
  }catch(e){if(!stopped)await send("error",{reason:e.message}).catch(()=>{})}
  finally{stop()}
 }
 async function read(beat=false){
  if(stopped||busy)return
  busy=true
  try{
   if(!/^\/(?:web\/geek\/jobs?(?:\/|$)|job_detail\/)/.test(location.pathname)||blocked()){
    await send("error",{reason:blocked()||"已离开职位页"})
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
    const title=find(box,".job-name,.name h1,h1")
    if(!title)continue
    const description=find(box,".job-sec-text,.job-detail-section .text,.job-detail .text")
    const city=find(box,".job-area,.job-address,.location-text,.text-city,.job-location,.job-area-wrapper,.job-info .location,.job-card-footer .location,.company-location,.job-city,.job-address-text,.job-banner .text-city")||
     box.innerText.split("\n").map(s=>s.trim()).find(s=>/^[\u4e00-\u9fa5]{2,6}市?[·•]/.test(s))||""
    const salaryText=visibleSalary(box)
    const action=find(box,buttons)
    const recruiterKey=recruiter(box)
    const source=new URL(location.href).searchParams.get("query")||"当前页"
    const signature=[description,action,source,city,salaryText,recruiterKey].join("|")
    if(detail&&current?.signature!==signature)current={key,path,box,recruiterKey,signature,text:box.innerText}
    if(seen.get(key)===signature)continue
    seen.set(key,signature)
    if(seen.size>500)seen.delete(seen.keys().next().value)
    jobs.push({jobKey:key,title,company:find(box,".company-name,.sider-company a,.brand-name,.boss-name .company,.company-info .name"),city,salaryText,recruiterKey,recruiterName:recruiterName(box),detail,
     cleanUrl:"https://www.zhipin.com"+path,source,history:/继续沟通|已沟通/.test(action)?"已联系":/立即沟通/.test(action)?"未联系":"未知",
     complete:!!description&&!/展开全文|展开更多/.test(box.textContent||""),body:find(box,".job-banner .info-primary p,.tag-list,.job-tags")+"\n"+description})
   }
   if(jobs.length||beat) if(!await send(jobs.length?"batch":"beat",{jobs}))stop()
  }catch{stop()}finally{busy=false}
 }
 let timer:number
 const observer=new MutationObserver(()=>{
  clearTimeout(timer)
  timer=window.setTimeout(()=>read(),650)
 })
 const interval=setInterval(()=>continuous||group?send("beat").catch(stop):read(true),30000)
 function stop(){stopped=true;observer.disconnect();chrome.runtime.onMessage?.removeListener(greet);clearInterval(interval);clearTimeout(timer)}
 context.stopJobReader=stop
 if(continuous||group){void scan();return}
 observer.observe(document.body,{childList:true,subtree:true,characterData:true})
 read(true)
}
