export function searches(cfg:{cities:string,words:string},origin:string){
 const codes=new Map([["杭州","101210100"],["苏州","101190400"],["上海","101020100"]])
 const cities=[...new Set(cfg.cities.trim().split(/\s+/))]
 const words=new Map<string,string>()
 for(const word of cfg.words.normalize("NFKC").trim().split(/\s+/))words.set(word.toLowerCase(),word)
 return [...words.values()].flatMap(word=>cities.map(city=>{
  const code=codes.get(city)
  if(!code)throw Error("暂未配置该城市的搜索编号："+city)
  return {city,word,code,url:origin+"/web/geek/job?city="+code+"&query="+encodeURIComponent(word)}
 }))
}
export type Job = {
 detail?:boolean, readError?:string, recruiterKey?:string, detailSalary?:string, listedCity?:string,
 recruiterAlias?:string, contactIssue?:string,
 jobKey:string, title:string, company:string, city:string, salaryText:string,
 body:string, cleanUrl:string, source:string, history:string, complete:boolean
}
export const defaults = {
 cities:"杭州 苏州 上海", floor:7000, years:3, target:50, account:"本机主账号",
 words:"Java开发 MES MOM ERP QMS WMS 制造执行系统 制造运营管理 企业资源计划 质量管理系统 仓储管理系统 仓库管理系统 制造业软件工程师 工业软件开发 制造业信息化 企业应用开发 实施开发 二次开发"
}
export function day(ms=Date.now()){return new Date(ms+28800000).toISOString().slice(0,10)}
function monthlyRange(raw:string){
 const salary=raw.normalize("NFKC").replace(/[,\s]/g,"").replace(/[–—−]/g,"-")
 const m=salary.match(/^(?:税前)?(?:月薪)?(\d+(?:\.\d+)?)([kK万千]?)(?:[-~至](\d+(?:\.\d+)?)([kK万千]?))?元?(\+|以上)?(?:\/月)?(?:[·•×*]\d+薪)?$/)
 if(!m)return null
 const scale=(unit:string)=>unit==="万"?10000:unit?1000:1
 const low=Number(m[1])*scale(m[2]||m[4])
 const high=m[3]?Number(m[3])*scale(m[4]||m[2]):low
 if(!low||high<low||(!m[2]&&!m[4]&&low<1000))return null
 return {low,high,open:!!m[5]}
}
function cityName(raw:string){
 const text=raw.normalize("NFKC").trim().replace(/^(?:浙江省?|江苏省?)[\s·•-]*/,"")
 if(!text||/[、/或]|多地|待定|不限|^(周边|附近)/.test(text))return ""
 const known=text.match(/^(杭州|苏州|上海)/)
 if(known)return known[1]
 const first=text.split(/[·•\s-]/)[0]
 if(/市/.test(first))return first.split("市")[0]
 return /[区县镇街道]$/.test(first)?"":first
}
export function prefilter(job:Job,cfg=defaults){
 const reject:string[]=[], review:string[]=[], evidence:string[]=[]
 const city=cityName(job.city)
 const listedCity=cityName(job.listedCity||"")
 if(!city) review.push("工作地不明")
 else if(listedCity&&listedCity!==city)review.push("工作地冲突：列表 "+job.listedCity+"，详情 "+job.city)
 else if(!cfg.cities.split(/\s+/).includes(city)) reject.push("城市："+job.city)
 const salary=job.salaryText.normalize("NFKC").replace(/[, ]/g,"").replace(/[–—]/g,"-")
 const money=monthlyRange(salary)
 if(!money||money.open&&money.low<cfg.floor) review.push("薪资口径："+salary)
 else {
  const {low,high}=money
  if(high<cfg.floor && !/以上|\+/.test(salary)) reject.push("薪资不足："+salary)
  else if(low<cfg.floor) evidence.push("薪资上限达标："+salary)
 }
 const tags=job.body.normalize("NFKC").replace(/[–—]/g,"-").split(/[\s,，、|]+/)
 for(const tag of tags){
  const exp=tag.match(/^(\d+)(?:[-~至]\d+)?年(?:以上)?$/)
  if(exp&&Number(exp[1])>cfg.years)reject.push("经验："+tag)
  if(/^(硕士|博士)(及以上)?$/.test(tag))reject.push("学历："+tag)
  if(/^(第三方签约|劳务派遣|派遣制)$/.test(tag))reject.push("用工形式："+tag)
 }
 return {reject,review,evidence}
}
export function judge(job:Job,cfg=defaults){
 const {reject,review,evidence}=prefilter({...job,body:""},cfg)
 const listed=monthlyRange(job.salaryText)
 const detail=monthlyRange(job.detailSalary||"")
 if(listed&&detail&&(listed.low!==detail.low||listed.high!==detail.high||listed.open!==detail.open)){
  review.push("薪资冲突：列表 "+job.salaryText+"，详情 "+job.detailSalary)
 }
 const body=job.body.normalize("NFKC").replace(/[–—]/g,"-")
 const actual=body.match(/(?:实际工作地(?:点)?|工作地点|上班地点)[：:\s为]*([\u4e00-\u9fff、/]{2,16})/)
 if(actual){
  const place=cityName(actual[1])
  const localDistrict=/^[\u4e00-\u9fff]{1,3}[区县]/.test(actual[1])
  if(place?place!==cityName(job.city):!localDistrict)review.push("工作地冲突："+actual[0])
 }
 const parts=body.split(/[\n，,。;；！]/).map(t=>t.trim()).filter(Boolean)
 const hard=parts.map(s=>s.replace(/\([^()]*?(?:优先|加分|更佳)[^()]*\)/g,""))
  .filter(s=>!/优先|加分|更佳|不要求|无需|不限|非必须/.test(s))
 function match(items:string[],pattern:RegExp,label:string,list=reject){
  const found=items.find(s=>pattern.test(s))
  if(found) list.push(label+"："+found.slice(0,110))
  return !!found
 }
 const outsource=parts.map(s=>s.replace(/管理外包|对接外包|非外包|不是外包|不做外包|拒绝外包|无外包|外包项目管理经验/g,""))
 match(outsource,/外包/,"外包",/非外包|不是外包/.test(body)?review:reject)
 const employment=parts.map(s=>s.replace(/(?:非|不属于|不是|不涉及|不采用|无)(?:劳务派遣|派遣制|第三方签约)/g,""))
 match(employment,/劳务派遣|派遣制|第三方.{0,10}签(?:订|约|署|合同)|(?:签约|合同).{0,8}第三方/,"用工形式")
 const schedule=parts.map(s=>s.replace(/(?:拒绝|没有|不实行|非|不接受|无|不搞|严禁)(?:996|单休|大小周)/g,""))
 const rest=/双休|周末休息|五天工作制|做五休二|周一至周五|每周(?:工作)?[5五]天/.test(body)
 const bad=match(schedule,/大小周|单休|做[六6]休[一1]|996|每周[六6](?:都|固定|需|必须)?(?:上班|加班|到岗)|每周(?:工作|上班)[6六]天/,"工作制",rest&&!/单双休|大小周|每周六必须/.test(body)?review:reject)
 match(schedule,/偶尔.*周六/,"偶尔加班",evidence)
 const education=hard.map(s=>s.replace(/本科(?:或|、|\/)(?:硕士?|研究生|博士?)(?:均可|皆可)?|博士后工作站|博士后科研工作站/g,""))
 match(education,/硕士|博士|研究生及以上/,"学历")
 match(hard,/985|211|双一流|名校|知名院校|重点大学/,"院校")
 const languages=hard.map(s=>s.replace(/无(?:英语|英文|外语|日语)(?:口语|沟通|交流|听说)?要求|英语或日语任选.{0,6}阅读/g,""))
 match(languages,/日语|韩语|德语|法语|俄语|西班牙语|葡萄牙语|小语种|JLPT/i,"外语")
 match(languages,/英[语文].{0,16}(沟通|会话|交流|口语|口试|听说|电话|会议|口头)|口语.{0,5}英语/,"英语口头交流")
 match(languages,/英[文语].{0,8}(邮件|良好|写作)|外语要求|工作语言不明/,"外语要求",review)
 for(const s of hard){
  for(const exp of s.matchAll(/([一二三四五六七八九十]|\d+(?:\.\d+)?)\s*(?:[-~至到]\s*(?:[一二三四五六七八九十]|\d+(?:\.\d+)?))?\s*年/g)){
   const before=s.slice(0,exp.index).trim(), after=s.slice(exp.index+exp[0].length).trim()
   if(/^(?:19|20)\d{2}\s*年/.test(exp[0])||/^(工龄奖|假|奖|薪|内|以下|合同|一签|质保)/.test(after))continue
   if(/(?:公司|成立|深耕|创立|团队|合同|年假|质保|不超过|最多|毕业于).{0,10}$/.test(before)&&!/要求|需有|具备|至少/.test(before))continue
   if(!/经验|工作|开发|从业|研发|编程|项目|行业|任职|年限|至少|须有|需有|年(?:及)?以上/.test(s)&&
      !/^(?:经验)?[\d.一二三四五六七八九十~至\-\s]+年(?:以上)?$/.test(s))continue
   const years=Number.isNaN(Number(exp[1]))?"零一二三四五六七八九十".indexOf(exp[1]):Number(exp[1])
   if(/必须|须有/.test(s)&&/锂电|行业经验/.test(s))review.push("行业经验："+s.slice(0,90))
   if(years>cfg.years||years===cfg.years&&/超过|大于/.test(before)) reject.push("经验："+s.slice(0,90))
   else if(years===cfg.years) evidence.push("刚好达到下限："+exp[0])
  }
 }
 const dev=match(parts.filter(s=>!/无需开发|不涉及开发|不写代码/.test(s)),/Java(?!script).{0,25}(开发|编码|编写)|Spring.{0,15}开发|接口开发|开发.{0,18}(接口|模块|系统|功能)|二次开发|编写.{0,12}代码/i,"开发",evidence)
 if(!dev) {
  if(/仓库管理员|仓管员|仓库文员|仓储操作员|质检员|收货员|理货员/.test(job.title)&&!/开发|编程|二次开发/.test(job.title)){
   reject.push("操作岗且未发现开发职责："+job.title)
  }
  if(!match(parts,/收货盘点|录入检验|纯运维|纯销售|纯安装|纯实施|不涉及开发|不写代码/,"无开发职责")) evidence.push("未注明开发职责")
 }
 if(!match(parts.filter(s=>!/无需对接|不接触/.test(s)),/(客户|甲方).{0,20}(需求|调研|沟通|确认方案|访谈)|(?:调研|沟通|对接|分析).{0,10}(?:客户|甲方)/,"客户",evidence))
  evidence.push(/厂内|内部部门/.test(body)?"仅内部对接":"未注明客户沟通")
 match(parts,/出差|驻场|夜班/,"提示",evidence)
 const online=/(线上|视频|远程)(初试|面试|复试)|面试.{0,5}(线上|视频)|线上线下均可/
 const offline=/(线下|到场|现场)(面试|复试)|复试.{0,4}到场|只接受到场/
 const first=match(parts.filter(s=>!/不支持线上|不能线上/.test(s)),online,"面试",evidence)
 const last=match(parts,offline,"到场",evidence)
 if(first&&/仅限线下|只接受到场|不支持线上/.test(body)) review.push("面试信息冲突")
 const interview=first?(/复试.{0,4}到场|现场复试/.test(body)?"线上初试 · 复试到场":/均可|可选/.test(body)?"两种均可":"线上"):last?"线下":"未注明"
 if(!job.complete) review.push("详情未读全")
 if(job.history==="未知") evidence.push("沟通历史未知，仅供人工核实，不自动联系")
 if(job.history==="已联系") reject.push("已有会话")
 return {outcome:reject.length?"排除":review.length?"待核实":"符合",blockers:reject.length?reject:review,
  reasons:[...reject,...review,...evidence],interview,rank:first?0:last?2:1}
}
