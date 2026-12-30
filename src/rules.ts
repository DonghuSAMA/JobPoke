const cityCodes=new Map([["杭州","101210100"],["苏州","101190400"],["上海","101020100"]])
export const supportedCities=[...cityCodes.keys()]
export function splitCities(value:string){
 return [...new Set(value.trim().split(/\s+/).filter(Boolean))]
}
export function searches(cfg:{cities:string,words:string},origin:string){
 const cities=splitCities(cfg.cities)
 if(!cities.length)throw Error("请至少选择一个城市")
 const words=new Map<string,string>()
 for(const word of cfg.words.normalize("NFKC").trim().split(/\s+/))words.set(word.toLowerCase(),word)
 return [...words.values()].flatMap(word=>cities.map(city=>{
  const code=cityCodes.get(city)
  if(!code)throw Error("暂未配置该城市的搜索编号："+city)
  return {city,word,code,url:origin+"/web/geek/job?city="+code+"&query="+encodeURIComponent(word)}
 }))
}
export type Job = {
 detail?:boolean, readError?:string, recruiterKey?:string, detailSalary?:string, listedCity?:string,
 recruiterAlias?:string, contactIssue?:string,
 jobKey:string, title:string, company:string, city:string, salaryText:string,
 body:string, tags?:string, cleanUrl:string, source:string, history:string, complete:boolean
}
export const defaults = {
 cities:"杭州 苏州 上海", floor:7000, years:3, target:50, account:"本机主账号",
 words:"Java开发 MES MOM ERP QMS WMS 制造执行系统 制造运营管理 企业资源计划 质量管理系统 仓储管理系统 仓库管理系统 制造业软件工程师 工业软件开发 制造业信息化 企业应用开发 实施开发 二次开发"
}
type Settings=typeof defaults & {ceiling?:number|null|""}
function unlimited(value:unknown){return value==null||value===""}
export function salaryIssue(floor:number,ceiling?:number|null|""){
 if(!Number.isSafeInteger(floor)||floor<0)return "最低月薪应为非负整数（元）"
 if(unlimited(ceiling))return ""
 if(typeof ceiling!=="number"||!Number.isSafeInteger(ceiling)||ceiling<=0)return "最高月薪请留空或填写正整数（元）"
 return ceiling<floor?"最高月薪不能低于最低月薪":""
}
export function sameScreeningRules(a:Settings,b:Settings){
 // Preserve the city order because the saved search index depends on it.
 return a.account===b.account&&a.words===b.words&&a.years===b.years&&a.floor===b.floor&&
  (a.ceiling===b.ceiling||unlimited(a.ceiling)&&unlimited(b.ceiling))&&
  splitCities(a.cities).join(" ")===splitCities(b.cities).join(" ")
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
 const known=supportedCities.find(city=>text.startsWith(city))
 if(known)return known
 const first=text.split(/[·•\s-]/)[0]
 if(/市/.test(first))return first.split("市")[0]
 return /[区县镇街道]$/.test(first)?"":first
}
export function prefilter(job:Job,cfg:Settings=defaults){
 const reject:string[]=[], review:string[]=[], evidence:string[]=[]
 const city=cityName(job.city)
 const listedCity=cityName(job.listedCity||"")
 if(!city) review.push("工作地不明")
 else if(listedCity&&listedCity!==city)review.push("工作地冲突：列表 "+job.listedCity+"，详情 "+job.city)
 else if(!splitCities(cfg.cities).includes(city)) reject.push("城市："+job.city)
 const salary=job.salaryText.normalize("NFKC").replace(/[, ]/g,"").replace(/[–—]/g,"-")
 const money=monthlyRange(salary)
 if(!money||money.open&&money.low<cfg.floor) review.push("薪资口径："+salary)
 else {
  const {low,high}=money
  // Closed ranges match even if they only share one endpoint. An open offer
  // below the minimum stays unconfirmed, as it did with the minimum alone.
  if(high<cfg.floor&&!money.open) reject.push("薪资不足："+salary)
  else if(typeof cfg.ceiling==="number"&&low>cfg.ceiling) reject.push("薪资超过上限："+salary)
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

// A search group explains why we saw a card, not what the job entails.
// Section headings may be on their own line, followed by a list of qualifications.
const dutyHeading=/^(?:岗位职责|工作职责|职位职责|主要职责|核心职责|工作内容|岗位内容|职位描述|岗位描述)/
const otherHeading=/^(?:加分项|加分条件|优先项|优先条件|任职要求|任职资格|岗位要求|职位要求|技能要求|公司介绍|公司简介|福利待遇)/
const optional=/优先|加分|更佳|为佳|尤佳|可选|经验|熟悉|熟练|了解|掌握|接触过|会用|有过|具备|擅长|能力|无需|不需|不要求|不涉及|不负责|不做|不含|不承担|不必|无须/
function duties(description:string){
 const result:string[]=[]
 let include=true
 for(const part of description.normalize("NFKC").split(/[,。;!\n【]/)){
  const text=part.replace(/^[\s\d.、:一二三四五六七八九()•*-]+/,"").trim()
  if(dutyHeading.test(text))include=true
  if(otherHeading.test(text))include=false
  if(include&&text&&!optional.test(text)&&!/^公司|^我们是|^本公司/.test(text))result.push(text)
 }
 return result
}

const systems=/\b(?:MES|MOM|ERP|QMS|WMS)\b|制造执行系统|制造运营管理|企业资源计划|质量管理系统|仓[库储]管理系统|制造业信息化|工业软件|制造业软件|企业应用/i
const software=/\bJava\b\s*(?:后端|后台|软件|接口|程序|全栈)?\s*(?:开发|研发|工程师|程序员|架构)|接口开发|二次开发|实施开发/i
const systemAction=/实施|开发|研发|二开|运维|运行维护|维护|集成|接口对接|对接|部署|上线|配置|需求分析|需求调研|功能设计|技术支持|应用支持/
// Keep the verb close to the system. Using MES to record a repair is not maintaining MES.
const systemWork=new RegExp(
 "(?:"+systems.source+")"+/(?:系统|平台|项目|产品|软件|应用|模块|功能|接口|日常|现场|的|及|与|\s){0,8}/.source+
 "(?:"+systemAction.source+")|(?:"+systemAction.source+")"+/(?:公司|企业|客户|工厂|的|\s){0,5}/.source+"(?:"+systems.source+")","i")
const repair=/维修工程师|维修技术员|维修技师|维修工$|(?:板卡|主板|显卡|电路板|芯片|PCB|GPU|硬件|设备|机器|电子产品|售后|RMA).{0,12}(?:维修|返修|检修|焊接)(?!模块|管理系统|工单系统)|(?:维修|返修|检修).{0,8}(?:板卡|主板|显卡|硬件|设备)|\bRMA\b\s*(?:工程师|技术员)/i
const production=/(?:流水线|生产线|产线|生产|车间|包装|装配)(?:班组长|组长|线长|班长|领班|操作工|普工|操作员)|(?:流水线|生产线|产线|生产班组).{0,8}(?:排班|人员管理|班组管理)/
const warehouse=/仓库管理员|仓管员|仓库文员|仓储操作员|质检员|收货员|理货员/
function relevance(job:Job,cfg:Settings){
 const title=job.title.normalize("NFKC").trim()
 const primary=title.replace(/\([^)]*(?:优先|加分|熟悉|经验|会用)[^)]*\)/g,"").trim()
 const core=duties(job.body)
 const technical=core.find(s=>!/(?:使用|操作|利用|通过|录入|报工|基础数据|数据维护|信息维护|台账|销售|招聘)/.test(s)&&
  (systemWork.test(s)||software.test(s)))
 const handsOn=repair.test(title)||production.test(title)||core.some(s=>repair.test(s)||production.test(s))
 const role=/工程师|开发|实施|顾问|架构|运维|运行维护|技术支持|应用支持|产品经理|项目经理|系统管理|系统专员/
 const configured=(cfg.words||"").normalize("NFKC").split(/\s+/).some(word=>
  word.length>=2&&!systems.test(word)&&primary.toLowerCase().includes(word.toLowerCase()))
 const targeted=!optional.test(primary)&&!warehouse.test(primary)&&!/销售|营销|招聘|操作员|录入员/.test(primary)&&
  (software.test(primary)||/^Java$/i.test(primary)||role.test(primary)&&(systems.test(primary)||configured))
 if(handsOn){
  if(technical||targeted)return {review:"岗位相关性：维修或生产现场职责与软件方向并存"}
  return {reject:"岗位相关性：维修或生产现场岗位，未发现目标系统职责"}
 }
 if(technical)return {evidence:"核心职责："+technical.slice(0,70)}
 if(warehouse.test(title))return {reject:"操作岗且未发现开发职责："+title}
 if(targeted)return {evidence:"岗位名称符合软件方向："+primary.slice(0,70)}
 return {review:"岗位相关性：名称和核心职责不足以确认软件开发或系统实施维护"}
}
export function judge(job:Job,cfg:Settings=defaults){
 const {reject,review,evidence}=prefilter({...job,body:""},cfg)
 const listed=monthlyRange(job.salaryText)
 const detail=monthlyRange(job.detailSalary||"")
 if(listed&&detail&&(listed.low!==detail.low||listed.high!==detail.high||listed.open!==detail.open)){
  review.push("薪资冲突：列表 "+job.salaryText+"，详情 "+job.detailSalary)
 }
 const body=((job.tags||"")+"\n"+job.body).normalize("NFKC").replace(/[–—]/g,"-")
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
 if(job.complete){
  const fit=relevance(job,cfg)
  if(fit.reject)reject.push(fit.reject)
  if(fit.review)review.push(fit.review)
  if(fit.evidence)evidence.push(fit.evidence)
 }
 match(parts,/收货盘点|录入检验|纯运维|纯销售|纯安装|纯实施|不涉及开发|不写代码/,"无开发职责")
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
