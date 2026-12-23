const port=process.env.PORT||8787
const fs=require('fs')
const profile=fs.mkdtempSync('/tmp/test-hearing-')
const chrome=require('child_process').spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[
 '--headless','--incognito','--remote-debugging-pipe','--no-first-run','--disable-background-networking',
 '--user-data-dir='+profile,'--use-fake-device-for-media-stream',
 '--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture=/tmp/hearing-sv.wav%noloop'
],{stdio:['ignore','ignore','ignore','pipe','pipe']})
chrome.once('close',()=>{
 // Chrome helpers can still be flushing the profile after the parent exits.
 setTimeout(()=>fs.rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:200},error=>{
   if(error){console.error(error);process.exitCode=1}
 }),600)
})
// Sample the largest renderer belonging to this isolated Chrome process on macOS.
let peakMiB=0
if(process.env.MEMORY){
 const sample=setInterval(()=>{
   const rows=require('child_process').execFileSync('ps',['-axo','ppid=,rss=,args='],{encoding:'utf8'})
   for(const line of rows.split('\n')){
     const match=line.match(/^\s*(\d+)\s+(\d+)\s+.*--type=renderer/)
     if(match && Number(match[1])===chrome.pid)peakMiB=Math.max(peakMiB,Math.round(Number(match[2])/1024))
   }
 },200)
 chrome.once('close',()=>clearInterval(sample))
}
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
 const {targetId}=await call('Target.createTarget',{url:'http://127.0.0.1:'+port+'/'})
 sessionId=(await call('Target.attachToTarget',{targetId,flatten:true})).sessionId
 await call('Runtime.enable')
 if(process.env.IOS){
   await call('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'})
   await call('Page.reload')
 }
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
 await sleep(900)
 const evaluate=async expression=>(await call('Runtime.evaluate',{expression,userGesture:true,returnByValue:true})).result.value
 if(process.env.FEATURE_TEST){
   const check=await call('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async()=>{
     const {WhisperFeatureExtractor,env}=await import('./vendor/transformers-4.3.2.js')
     env.backends.onnx.wasm.wasmPaths=new URL('./vendor/',location.href).href
     env.backends.onnx.wasm.numThreads=1
     const {whisperFeatures}=await import('./features.js')
     const extract=new WhisperFeatureExtractor({feature_size:80,n_fft:400,hop_length:160,
       n_samples:480000,nb_max_frames:3000,sampling_rate:16000})
     const errors=[]
     for(const n of [3200,11200,35019,123200]){
       const pcm=Float32Array.from({length:n},(_,i)=>n===3200?0:Math.sin(i*.27)*Math.cos(i*.003))
       const expected=(await extract(pcm)).input_features
       const actual=await whisperFeatures(extract,pcm)
       if(String(actual.dims)!==String(expected.dims))throw Error('Feature shape changed')
       let error=0
       for(let i=0;i<actual.data.length;i++)error=Math.max(error,Math.abs(actual.data[i]-expected.data[i]))
       errors.push(error)
     }
     return errors
   })()`})
   const errors=check.result.value
   console.log('Feature errors',errors||check.exceptionDetails)
   if(!errors?.every(x=>Number.isFinite(x) && x<=1e-5))throw Error('Feature mismatch')
   chrome.kill()
   return
 }
 const key=process.env.MODEL||'base'
 if(await evaluate('document.querySelector("#model").value')!==(process.env.IOS?'tiny':'base'))throw Error('Incorrect default')
 const recommendation=await evaluate(`document.querySelector('#model option[value="tiny"]').textContent`)
 if(!recommendation.includes('★'))throw Error('Missing mobile highlight')
 await evaluate(`const picker=document.querySelector('#model');picker.value='${key}';picker.onchange()`)
 if(await evaluate('picker.value')!==key)throw Error('Missing model '+key)
 const hint=await evaluate('document.querySelector("#advice").textContent')
 if(!hint || (key==='tiny' && !hint.includes('Rekommenderas')))throw Error('Missing model advice')
 await sleep(350)
 if(process.env.REVISIT){
   await call('Page.reload')
   await sleep(900)
 }
 if(!process.env.ONLINE){
 await evaluate('document.querySelector("#save").click()')
 for(let i=0;i<180;i++){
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
 
 if(process.env.ENGINE){
   const engine=JSON.stringify(process.env.ENGINE)
   await evaluate(`const engine=document.querySelector('#engine');engine.value=${engine};engine.onchange()`)
   if(await evaluate('engine.value')!==process.env.ENGINE)throw Error('Incorrect engine')
 }
 if(process.env.THREADS)await evaluate(`const control=document.querySelector('#threads');control.value='${Number(process.env.THREADS)}';control.onchange()`)
 await evaluate(`window.decodes=[]
 new MutationObserver(()=>decodes.push(Number(document.body.dataset.inference))).observe(document.body,{attributes:true,attributeFilter:['data-inference']})`)
 const audio=fs.readFileSync('/tmp/hearing-sv.wav').toString('base64')
 await call('Runtime.evaluate',{userGesture:true,expression:`navigator.mediaDevices.getUserMedia=async ()=>{
 const ctx=new AudioContext(), src=ctx.createBufferSource(), dest=ctx.createMediaStreamDestination()
 src.buffer=await ctx.decodeAudioData(Uint8Array.from(atob("${audio}"),x=>x.charCodeAt(0)).buffer)
 src.connect(dest);window.playClip=()=>src.start(ctx.currentTime+0.25);return dest.stream
 }`})
 await evaluate(`window.progressSeen=false;new MutationObserver(()=>{
    if(document.querySelector('#amount').textContent.includes('%'))window.progressSeen=true
 }).observe(document.querySelector('#amount'),{childList:true})`)
 if(process.env.FAIL_GPU){
   await evaluate(`window.Worker=class extends Worker{
     postMessage(data,transfer){
       if(data.device)this.gpu=data.device==='webgpu'
       if(this.gpu && data.pcm){
         window.injectedFailure=true
         this.dispatchEvent(new MessageEvent('message',{data:{error:'Simulated GPU failure'}}))
       }else super.postMessage(data,transfer)
     }
   }`)
 }
 const loadStart=Date.now()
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
 for(let i=0;i<240;i++){
   await sleep(500)
   const status=await evaluate('document.querySelector("#status").textContent')
   if(status==='Lyssnar på svenska')break
   if(i%20===0)console.log(await evaluate('document.querySelector("#loading").innerText'))
   if(i===239 || status.includes('kunde inte'))throw Error(status)
 }
 const loadMs=Date.now()-loadStart
 console.log('ENGINE',await evaluate(`[document.body.dataset.engine,document.querySelector('#engine-info').textContent,!!navigator.gpu]`))
 if(process.env.EXPECT_ENGINE && await evaluate('document.body.dataset.engine')!==process.env.EXPECT_ENGINE)throw Error('Unexpected engine')
 if(process.env.CHECK_AUTO){
   const ok=await evaluate(`Object.keys(localStorage).some(k=>{
     if(!k.startsWith('engine-v2:'))return false
     const {winner,webgpu,wasm}=JSON.parse(localStorage[k])
     return wasm>0 && webgpu>0 && winner===(webgpu<wasm?'webgpu':'wasm') && winner===document.body.dataset.engine
   })`)
   if(!ok)throw Error('Auto did not select the faster engine')
 }
 await evaluate(`window.timings=[]
 const start=performance.now()+250
 new MutationObserver(()=>{
   const text=document.querySelector('#draft').textContent
   if(text)timings.push([Math.round(performance.now()-start),text])
 }).observe(document.querySelector('#draft'),{childList:true})
 window.playClip()`)

 let passed=false
 for(let i=0;i<Number(process.env.WAIT_SECONDS||90);i++){
   await sleep(1000)
   const result=await evaluate('document.body.innerText')
   if(i%10===0 || result?.includes("Stockholm"))console.log(result)
   if(result?.includes("Kunde inte") || result?.includes("!!!!!!!!")) break
   if(result?.includes('Stockholm'))passed=true
   if(passed && !result.includes('Stockholm'))break
 }
 await evaluate('document.querySelector("#toggle").click()')
 const progressSeen=await evaluate('window.progressSeen')
 const timings=await evaluate('window.timings')
 if(process.env.FAIL_GPU && !await evaluate('window.injectedFailure'))throw Error('GPU failure was not simulated')
 if(process.env.EXPECT_FINAL && await evaluate('document.body.dataset.engine')!==process.env.EXPECT_FINAL)throw Error('Unexpected final engine')
 console.log('BENCH',JSON.stringify({key,loadMs,peakMiB,first:timings[0]?.[0],complete:timings.find(([,text])=>text.includes('Stockholm'))?.[0],last:timings.at(-1),decodes:await evaluate('window.decodes'),threads:await evaluate('document.body.dataset.threads')}))
 console.log({key,peakMiB,progressSeen,passed,threads:await evaluate('document.body.dataset.threads'),timings:await evaluate('window.timings')})
 process.exitCode=passed && progressSeen?0:1
 chrome.kill()
}
setTimeout(()=>chrome.kill(),240000).unref()
run().catch(e=>{console.error(e);process.exitCode=1;chrome.kill()})
