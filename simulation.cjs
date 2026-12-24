const {indexedDB}=require('fake-indexeddb')
const assert=require('node:assert/strict')
function read(req){
 return new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })
}
module.exports=async function simulate(){
 const open=indexedDB.open('mock-greetings',1)
 open.onupgradeneeded=()=>{
  const store=open.result.createObjectStore('greetings',{keyPath:['account','job']})
  store.createIndex('hr',['account','hr'],{unique:true})
 }
 const db=await read(open)
 let calls=0
 async function once(job,hr,reply){
  const tx=db.transaction('greetings','readwrite')
  const completed=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)})
  const store=tx.objectStore('greetings')
  if(await read(store.get(['mock',job]))||await read(store.index('hr').get(['mock',hr])))return 'skip'
  const entry={account:'mock',job,hr,status:'pending'}
  store.add(entry)
  await completed
  calls++
  entry.status=reply==='receipt'?'confirmed':'unknown'
  await read(db.transaction('greetings','readwrite').objectStore('greetings').put(entry))
  return entry.status
 }
 for(let i=0;i<30;i++)await once(i,i%28,'receipt')
 assert.equal(calls,28)
 assert.equal(await once(31,31,'prefill'),'unknown')
 assert.equal(await once(31,32,'receipt'),'skip')
 assert.equal(await once(32,31,'receipt'),'skip')
 assert.equal(calls,29)
 db.close()
 console.log('Mock greetings passed')
}
