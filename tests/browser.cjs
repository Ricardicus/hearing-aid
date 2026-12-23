const fs=require('fs')
const chrome=require('child_process').spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[
 '--headless','--incognito','--remote-debugging-pipe','--no-first-run','--disable-background-networking',
 '--user-data-dir='+fs.mkdtempSync('/tmp/test-hearing-'),'--use-fake-device-for-media-stream',
 '--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture=/tmp/hearing-sv.wav%noloop'
],{stdio:['ignore','ignore','ignore','pipe','pipe']})
let id=0, buf='',sessionId
const waiting={}
function call(method,params={}) {
 return new Promise(resolve=>{
  waiting[++id]=resolve
  chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0')
 })
}
chrome.stdio[4].setEncoding('utf8').on('data',s=>{
 buf+=s
 let parts=buf.split('\0');buf=parts.pop()
 for(let p of parts){let msg=JSON.parse(p); if(msg.id)waiting[msg.id](msg.result);if(["Runtime.exceptionThrown","Runtime.consoleAPICalled"].includes(msg.method))console.log(msg.params)}
})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function run(){
 const {targetId}=await call('Target.createTarget',{url:'http://127.0.0.1:8787/'})
 sessionId=(await call('Target.attachToTarget',{targetId,flatten:true})).sessionId
 await call('Runtime.enable')
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
 await sleep(900)
 const evaluate=async expression=>(await call('Runtime.evaluate',{expression,userGesture:true,returnByValue:true})).result.value
 const key=process.env.MODEL||'base'
 if(await evaluate('document.querySelector("#model").value')!=='base')throw Error('Incorrect default')
 await evaluate(`const picker=document.querySelector('#model');picker.value='${key}';picker.onchange()`)
 await sleep(350)
 if(!process.env.ONLINE){
 await evaluate('document.querySelector("#save").click()')
 for(let i=0;i<30;i++){
   await sleep(500)
   const status=await evaluate('document.querySelector("#save").textContent')
   console.log(status)
   if(status.includes("Kontrollera")) throw Error(status)
   if(status==='Tillgänglig offline')break
 }
 await call('Network.enable')
 await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
 await call('Page.reload')
 }
 await sleep(1200)
 console.log(await evaluate('document.body.innerText'))
 
 const audio=fs.readFileSync('/tmp/hearing-sv.wav').toString('base64')
 await call('Runtime.evaluate',{userGesture:true,expression:`navigator.mediaDevices.getUserMedia=async ()=>{
 const ctx=new AudioContext(), src=ctx.createBufferSource(), dest=ctx.createMediaStreamDestination()
 src.buffer=await ctx.decodeAudioData(Uint8Array.from(atob("${audio}"),x=>x.charCodeAt(0)).buffer)
 src.connect(dest);src.start(ctx.currentTime+4);return dest.stream
 }`})
 await evaluate(`window.progressSeen=false;new MutationObserver(()=>{
    if(document.querySelector('#amount').textContent.includes('%'))window.progressSeen=true
 }).observe(document.querySelector('#amount'),{childList:true})`)
 await evaluate('document.querySelector("#toggle").click()')
 if(process.env.PROBE){
   for(let i=0;i<60;i++){
     await sleep(250)
     const amount=await evaluate('document.querySelector("#amount").textContent')
     if(amount && !amount.startsWith('0 %')){
       console.log(key,amount)
       await evaluate('document.querySelector("#toggle").click()')
       if(await evaluate('document.querySelector("#model").disabled'))throw Error('Model picker locked')
       chrome.kill()
       return
     }
   }
   throw Error(await evaluate('document.body.innerText'))
 }
 let passed=false
 for(let i=0;i<19;i++){
   await sleep(1000)
   const result=await evaluate('document.body.innerText')
   console.log(result)
   if(result?.includes("Kunde inte")) break
   if(result?.includes('Stockholm'))passed=true
   if(passed && !result.includes('Stockholm'))break
 }
 await evaluate('document.querySelector("#toggle").click()')
 const progressSeen=await evaluate('window.progressSeen')
 console.log({progressSeen,passed})
 process.exitCode=passed && progressSeen?0:1
 chrome.kill()
}
setTimeout(()=>chrome.kill(),45000).unref()
run().catch(e=>{console.error(e);process.exitCode=1;chrome.kill()})
