import {splitCities,supportedCities} from "./rules.js"

export function createCityPicker(initial:string,changed:()=>void){
 const selected=new Set(splitCities(initial))
 const field=document.querySelector<HTMLInputElement>("#citySearch")!
 const tags=document.getElementById("selectedCities")!
 const choices=document.getElementById("cityOptions")!
 const query=()=>field.value.normalize("NFKC").trim()
 const matches=()=>supportedCities.filter(city=>(city+"市").includes(query()))
 const names=()=>splitCities(query().replace(/[,，、]/g," ")).map(city=>city.replace(/市$/,""))

 function add(cities:string[]){
  for(const city of cities)selected.add(city)
  field.value=""
  draw()
  changed()
 }
 function suggestions(){
  choices.replaceChildren()
  const options=matches()
  for(const city of options){
   if(selected.has(city))continue
   const button=document.createElement("button")
   button.type="button"
   button.textContent="＋ "+city
   button.setAttribute("aria-label","添加"+city)
   button.onclick=()=>{add([city]);field.focus()}
   choices.append(button)
  }
  if(!choices.childElementCount&&query()){
   choices.textContent=options.length?"匹配的城市已选中":"暂不支持该城市。可选城市为"+supportedCities.join("、")+"。"
  }
 }
 function draw(){
  tags.replaceChildren()
  for(const city of selected){
   const button=document.createElement("button")
   button.type="button"
   button.setAttribute("aria-label","移除"+city)
   const close=document.createElement("span")
   close.textContent="×"
   button.append(city,close)
   button.onclick=()=>{
    selected.delete(city)
    field.value=""
    draw()
    changed()
    field.focus()
   }
   tags.append(button)
  }
  suggestions()
 }
 function commit(){
  const exact=names()
  if(exact.length&&exact.every(city=>supportedCities.includes(city)))add(exact)
  else if(matches().length===1)add(matches())
  else return false
  return true
 }
 field.oninput=e=>{
  if(!(e as InputEvent).isComposing&&/[\s,，、]/.test(field.value)&&commit())return
  suggestions()
 }
 field.onkeydown=e=>{
  if(e.isComposing)return
  if(e.key==="Enter"){e.preventDefault();commit()}
  if(e.key==="Escape"){field.value="";suggestions()}
 }
 draw()
 return ()=>{
  if(query()&&!commit())throw Error("请选择支持的城市，或清空城市搜索框")
  if(!selected.size)throw Error("请至少选择一个城市")
  return [...selected].join(" ")
 }
}
