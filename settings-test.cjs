// node settings-test.cjs — 直接在内存中加载筛选规则，不依赖浏览器或构建产物。
const assert=require("node:assert/strict")
const fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript")
const file=__dirname+"/src/rules.ts"
const compilerOptions={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
const {outputText}=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions})
const rules={}
vm.runInNewContext(outputText,{exports:rules},{filename:file})
const {defaults,searches,prefilter,judge,salaryIssue,sameScreeningRules}=rules

const legacy={account:"测试账号",cities:"杭州 苏州 上海",words:"Java开发 MES",floor:7000,years:3,target:50}
const bounded={...legacy,ceiling:12000}
const job={jobKey:"test",title:"Java工程师",company:"模拟公司",city:"杭州",body:"Java接口开发",
 salaryText:"8-10K",history:"未联系",complete:true,source:"测试",cleanUrl:""}

// 最高月薪可留空，填写时允许与最低月薪相等。
for(const [floor,ceiling] of [[0],[0,1],[7000,7000],[7000,12000],[7000,Number.MAX_SAFE_INTEGER]]){
 assert.equal(salaryIssue(floor,ceiling),"")
}
for(const value of [-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,"7000"]){
 assert.ok(salaryIssue(value),"应拒绝最低月薪 "+value)
 assert.ok(salaryIssue(0,value),"应拒绝最高月薪 "+value)
}
assert.ok(salaryIssue(0,0))
assert.ok(salaryIssue(7000,6999))

function checkSalary(cfg,salaryText,expected){
 const sample={...job,salaryText}
 const {reject,review}=prefilter(sample,cfg)
 const label=cfg.floor+"–"+(cfg.ceiling||"不限")+" 元，岗位 "+salaryText
 assert.equal(reject.length?"排除":review.length?"待核实":"符合",expected,"列表初筛 "+label)
 assert.equal(judge(sample,cfg).outcome,expected,"详情判定 "+label)
}
for(const [salary,outcome] of [
 ["4-6K","排除"],["6999元","排除"],["6-7K","符合"],["7K","符合"],
 ["6-15K","符合"],["9-15K","符合"],["12–18K·13薪","符合"],["1.2万","符合"],
 ["12001元","排除"],["13-18K","排除"],["13K以上","排除"],["8K+","符合"],
 ["6K+","待核实"],["面议","待核实"],["未找到薪资字段","待核实"]
])checkSalary(bounded,salary,outcome)
checkSalary({...legacy,ceiling:7000},"7-10K","符合")
checkSalary({...legacy,ceiling:7000},"7001元","排除")
checkSalary({...legacy,floor:0,ceiling:12000},"4-6K","符合")
assert.equal(judge({...job,detailSalary:"9-11K"},bounded).outcome,"待核实")
assert.equal(judge({...job,history:"已联系"},bounded).outcome,"排除")

// 旧设置没有 ceiling 字段。恢复任务时同时检查新旧配置的两个比较方向。
checkSalary(legacy,"30-40K","符合")
checkSalary(defaults,"30-40K","符合")
function compatible(a,b,expected){
 assert.equal(sameScreeningRules(a,b),expected)
 assert.equal(sameScreeningRules(b,a),expected)
}
for(const ceiling of [undefined,null,""]){
 const cfg={...legacy,ceiling,target:75,cities:"  杭州 杭州\t苏州  上海 苏州  "}
 assert.equal(salaryIssue(legacy.floor,ceiling),"")
 compatible(legacy,cfg,true)
 checkSalary(cfg,"6-10K","符合")
 checkSalary(cfg,"4-6K","排除")
 checkSalary(cfg,"30-40K","符合")
 checkSalary(cfg,"6K+","待核实")
 checkSalary(cfg,"面议","待核实")
}
compatible(bounded,{...bounded,target:1},true)
compatible(legacy,bounded,false)
for(const change of [{floor:7001},{ceiling:12001},{cities:"上海 杭州 苏州"},{cities:"杭州"},{years:4},{words:"MES"},{account:"另一账号"}]){
 compatible(bounded,{...bounded,...change},false)
}

const subset={...bounded,cities:"  上海 杭州   上海  "}
const origin="https://www.zhipin.com"
const plan=searches(subset,origin)
assert.deepEqual(Array.from(plan,p=>[p.city,p.word]),[
 ["上海","Java开发"],["杭州","Java开发"],["上海","MES"],["杭州","MES"]
])
assert.deepEqual(Array.from(searches({...legacy,words:"MES"},origin),p=>p.code),["101210100","101190400","101020100"])
assert.throws(()=>searches({...legacy,cities:"  "},origin),/城市/)
assert.throws(()=>searches({...legacy,cities:"杭州 未知城市"},origin),/未知城市/)
assert.equal(judge({...job,city:"上海"},subset).outcome,"符合")
assert.equal(judge({...job,city:"苏州"},subset).outcome,"排除")
console.log("Screening settings checks passed")

// A synthetic description based on the reported duties. No live listing or chat data.
const sample={...job,title:"售后维修工程师（GPU板卡维修）",source:"杭州 MES",salaryText:"12–13K",tags:"3–5年",
 body:"岗位职责：负责GPU板卡售后维修、RMA。不要求独立开发测试程序。\n加分项：熟悉ERP/WMS/MES/售后工单系统。"}
assert.equal(prefilter({...sample,body:sample.tags},bounded).reject.length,0)
const repair=judge(sample,bounded)
assert.equal(repair.outcome,"排除")
assert.equal(repair.blockers.length,1)
assert.match(repair.blockers[0],/^岗位相关性：维修/)
assert.equal(judge({...sample,source:"上海 Java",body:"负责板卡返修和RMA"},bounded).outcome,"排除")
assert.equal(judge({...sample,complete:false},bounded).outcome,"待核实")

const cases=[
 ["排除","食品流水线组长","负责班组管理和排班，使用MES报工"],
 ["排除","生产线班组长","负责产线物料管理\n加分项\n1. ERP系统实施\n2. MES系统运维"],
 ["排除","RMA工程师","负责显卡维修，熟悉MES系统优先"],
 ["排除","设备维修工程师","使用WMS领料。ERP实施经验优先，无需开发程序"],
 ["排除","仓库管理员（ERP）","使用ERP管理库存"],
 ["待核实","售后工程师","记录工单，熟悉MES、ERP优先"],
 ["待核实","车间文员","负责在 MES 中报工，使用 WMS 盘点"],
 ["待核实","工艺工程师","负责工艺改善。任职要求：\nERP实施或MES开发经验优先"],
 ["待核实","系统工程师","岗位职责：用户培训。\n加分项：\n1. WMS开发\n2. ERP实施"],
 ["待核实","系统工程师","ERP实施是加分项，主要工作为培训"],
 ["待核实","技术支持","负责硬件检测，不要求独立开发测试程序，不负责MES系统维护"],
 ["待核实","售后维修工程师","负责板卡维修，同时负责MES系统二次开发"],
 ["待核实","MES工程师","主要负责GPU板卡返修和故障定位"],
 ["待核实","设备工程师（熟悉MES优先）","负责设备巡检"],
 ["待核实","Games工程师","制作游戏模型"],
 ["待核实","销售工程师（ERP）","开拓客户和渠道，跟进销售回款"],
 ["符合","Java后端开发工程师","负责后端服务，懂MES加分"],
 ["符合","MES实施顾问","客户调研与交付培训，熟悉GPU硬件优先"],
 ["符合","ERP二次开发工程师","负责库存模块的升级维护"],
 ["符合","WMS系统运维工程师","保证仓储系统稳定运行"],
 ["符合","ERP/MES运行维护员","负责ERP/MES系统日常维护"],
 ["符合","系统工程师","负责 WMS 系统的实施、集成与上线"],
 ["符合","信息化专员","工作内容：维护公司ERP系统，承担用户培训。加分项：熟悉MES"],
 ["符合","技术顾问","任职要求：熟悉ERP优先\n岗位职责：负责mes系统部署与上线"],
 ["符合","项目顾问","负责制造执行系统的需求分析和实施"],
 ["符合","工程师","负责 QMS 平台配置，参与 MOM 项目上线"],
 ["符合","研发工程师","负责Java接口开发，支持食品生产线的MES系统"],
 ["符合","软件工程师","负责ERP与WMS接口对接，售后工单系统开发"],
 ["符合","售后技术支持","负责 MES 系统技术支持，不要求独立开发测试程序"]
]
for(const [expected,title,body] of cases){
 const result=judge({...sample,title,body},bounded)
 assert.equal(result.outcome,expected,title+" "+body+" "+result.reasons)
}
assert.equal(judge({...sample,title:"工艺工程师",tags:"MES实施 Java开发",body:"负责工艺改善"},bounded).outcome,"待核实")
assert.equal(judge({...sample,title:"PLM实施工程师",body:"负责客户交付"},{...bounded,words:"PLM"}).outcome,"符合")
assert.equal(judge({...sample,title:"MES运维",body:"负责MES运维",tags:"需5年工作经验"},bounded).outcome,"排除")
assert.equal(judge({...sample,title:"MES开发工程师",body:"负责MES开发",salaryText:"5–6K"},bounded).outcome,"排除")
console.log("Relevance checks passed",cases.length,"description cases plus source, tags, salary and incomplete details")
