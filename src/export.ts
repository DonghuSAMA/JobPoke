export async function download(data,rows){
 if(!window["ExcelJS"])await new Promise<void>((ok,fail)=>{
  const script=document.createElement("script")
  script.src="exceljs.min.js"
  script.onload=()=>ok()
  script.onerror=()=>fail(Error("导出组件加载失败"))
  document.head.append(script)
 })
 const book=new window["ExcelJS"].Workbook()
 function sheet(name,labels,values){
  const page=book.addWorksheet(name,{views:[{state:"frozen",ySplit:1}]})
  page.addRow(labels.split(" "))
  for(const row of values)page.addRow(row.map(v=>String(v??"").slice(0,32767)))
  page.columns.forEach(c=>c.width=22)
  page.getRow(1).font={bold:true,color:{argb:"FFFFFFFF"}}
  page.getRow(1).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF13665E"}}
  page.autoFilter={from:"A1",to:{row:1,column:page.columnCount}}
 }
 const stamp=ms=>new Date(ms).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"})
 sheet("任务汇总","任务 日期 模式 状态 目标 浏览 重复 进度",data.runs.map(r=>[r.runId,r.day,r.mode,r.state,r.cfg.target,r.count,r.repeats,r.step]))
 sheet("岗位明细","北京时间 编号 职位 公司 城市 薪资 结论 面试 选入日 依据 沟通 来源 重复 链接 首次入池 招聘者 任务编号 判定时模式",rows.map(j=>[stamp(j.decidedAt),j.jobKey,j.title,j.company,j.city,j.salaryText,j.outcome,j.interview,j.selectedDay,j.reasons.join(" / "),j.history,j.sources.join(", "),j.repeatCount,j.cleanUrl,stamp(j.firstQueuedAt),j.recruiterName,j.runId,j.screeningMode]))
 sheet("运行提醒","北京时间 任务 状态 原因",data.events.map(e=>[stamp(e.occurredAt),e.runId,e.code,e.reason]))
 const url=URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]))
 const a=document.createElement("a")
 a.href=url
 a.download="岗位复盘.xlsx"
 a.click()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}
