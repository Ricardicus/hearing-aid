import {models,modelFiles,isBundled} from './models.js'
const lowMemory=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)
const $ = s=>document.querySelector(s)
const statusLine=$('#status'), toggle=$('#toggle'), draft=$('#draft')
const gain=$('#gain'), device=$('#device'), meter=$('meter')
const threadPicker=$('#threads')
const parallel=window.crossOriginIsolated && typeof SharedArrayBuffer!=='undefined'
threadPicker.value=['1','2','4'].includes(localStorage.threads)?localStorage.threads:'0'
function requestedThreads(){
  if(!parallel)return 1
  const cores=navigator.hardwareConcurrency || 2
  const auto=lowMemory ? (picker.value==='tiny'?2:1) : Math.max(1,cores-1)
  return Math.min(4,cores,Number(threadPicker.value)||auto)
}
function threadInfo(count=requestedThreads(),elapsed){
  const label=count===1?'1 tråd':count+' trådar'
  $('#performance').textContent=label+(elapsed!=null?' · '+elapsed+' ms för senaste textningen.':'.')+
    (!parallel?' Öppna sidan igen för att aktivera fler trådar om webbläsaren stöder det.':
    count>1?' Välj 1 om enheten blir varm eller sidan laddas om.':'')
}
threadPicker.onchange=()=>{
  unload()
  localStorage.threads=threadPicker.value
  threadInfo()
}
let size = Number(localStorage.size)||38
function resize(delta) {
  size = Math.min(90,Math.max(24,size+delta))
  draft.style.fontSize = size+'px'
  localStorage.size = size
  $('main').scrollTop = $('main').scrollHeight
}
$('#minus').onclick=()=>resize(-4)
$('#plus').onclick=()=>resize(4)
resize(0)
gain.value=localStorage.gain||100
gain.oninput=()=>{
  localStorage.gain=gain.value
  $('output').textContent=gain.value+' %'
}
gain.oninput()
async function devices() {
  const inputs=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput' && d.deviceId)
  const selected=device.value
  device.replaceChildren(new Option('Systemets val',''))
  for (const d of inputs) device.add(new Option(d.label||'Mikrofon',d.deviceId))
  if (inputs.some(d=>d.deviceId===selected)) device.value=selected
}
let worker, ready=false, busy=false, session=0, active=false, stream, ctx, node, timer
let frames=[], silence=0, voiced=0, fresh=0, waiting=null, noise=.001
function resetPhrase(){
  frames=[]
  silence=voiced=fresh=0
}
function stop(message='Mikrofon av'){
  if(lowMemory && active)sessionStorage.removeItem('runningModel')
  if(worker && (!ready || lowMemory))unload()
  if(!saving)$('#loading').hidden=true
  active=false
  threadPicker.disabled=false
  picker.disabled=saving
  save.disabled=saving || !cache || saved
  session++
  if(node) node.port.onmessage=null
  stream?.getTracks().forEach(t=>t.stop())
  ctx?.close().catch(()=>{})
  node=ctx=stream=null
  resetPhrase()
  waiting=null
  decodingStart=displayedStart=null
  clearTimeout(timer)
  draft.textContent=''
  device.disabled=false
  toggle.textContent='Starta'
  toggle.className=''
  statusLine.textContent=message
  $('#intro').hidden=false
}
function engineError(error){
  console.error(error)
  unload()
  stop('Modellen kunde inte laddas. Kontrollera nätverket eller välj en mindre modell.')
}
let decodingStart, displayedStart
function load(threads=requestedThreads()){
  worker=new Worker('./worker.js',{type:'module'})
  const key=picker.value
  progress('Läser in KB-Whisper '+models[key].label)
  if(lowMemory)sessionStorage.runningModel=key
  const current=worker
  function failed(error){
    if(worker!==current)return
    if(threads>1 && active && !ready){
      unload()
      threadPicker.value=localStorage.threads='1'
      threadInfo()
      statusLine.textContent='Provar igen med en tråd …'
      load(1)
    }else engineError(error)
  }
  worker.postMessage({model:key,threads})
  worker.onerror=failed
  worker.onmessage=({data})=>{
    if(worker!==current)return
    if(data.error)return failed(data.error)
    if(data.bytes!==undefined){
      const model=models[key]
      if(data.bytes>=model.bytes)progress('Startar KB-Whisper '+model.label+' …')
      else progress('Läser in KB-Whisper '+model.label,data.bytes,model.bytes)
      return
    }
    if(data.ready) {
      $('#loading').hidden=true
      ready=true
      document.body.dataset.threads=data.threads
      threadInfo(data.threads)
      if(active && node) statusLine.textContent='Lyssnar på svenska'
      return
    }
    if(active && data.id===session && data.text) {
      // Each decode starts at word one. Keep the existing caption visible
      // until the new hypothesis catches up, then allow final corrections.
      if(data.partial && displayedStart===decodingStart && data.text.length<=draft.textContent.length)return
      displayedStart=decodingStart
      if(draft.textContent!==data.text){
        draft.textContent=data.text
        $('main').scrollTop=$('main').scrollHeight
      }
      clearTimeout(timer)
      timer=setTimeout(()=>draft.textContent='',3000)
    }
    if(data.partial)return
    if(active && data.id===session){
      document.body.dataset.inference=data.elapsed
      threadInfo(Number(document.body.dataset.threads),data.elapsed)
    }
    busy=false
    // Use the latest audio when the pending request belongs to this phrase.
    if(waiting){
      if(waiting[0]===frames[0]){
        fresh=0
        send(frames.slice())
      }else send(waiting)
    }
  }
}
// Keep only the newest pending snapshot so slow devices cannot build up a backlog.
function send(blocks){
  if(busy){waiting=blocks;return}
  busy=true
  decodingStart=blocks[0]
  waiting=null
  const pcm=new Float32Array(blocks.length*1600+3200)
  blocks.forEach((b,i)=>pcm.set(b,i*1600))
  worker.postMessage({id:session,pcm},[pcm.buffer])
}
function capture({data}){
  if(!active || !ready) return
  let sum=0
  const factor=gain.value/100
  for(let i=0;i<data.length;i++){
    const x=data[i]=Math.max(-1,Math.min(1,data[i]*factor))
    sum+=x*x
  }
  const rms=Math.sqrt(sum/data.length)
  meter.value=Math.min(1,rms*10)
  frames.push(data)
  // 100 ms frames. Keep 300 ms of lead-in and close on a 500 ms pause.
  if(rms>Math.max(.005,noise*3)){
    voiced++
    silence=0
  }else{
    noise=.95*noise+.05*rms
    silence++
  }
  if(!voiced){
    if(frames.length>3)frames.shift()
    return
  }
  fresh++
  const first=frames.length-fresh<=3
  const final=silence>=5 || frames.length>=75
  if(voiced>=2 && (final || (fresh>=(first ? 9 : 15) && silence===0))){
    send(frames.slice())
    fresh=0
  }
  if(final)resetPhrase()
}
toggle.onclick=async()=>{
  if(active) return stop()
  const id=++session
  active=true
  threadPicker.disabled=picker.disabled=save.disabled=true
  noise=.001
  device.disabled=true
  toggle.textContent='Stoppa'
  toggle.className='active'
  statusLine.textContent='Väntar på mikrofonen …'
  try{
    ctx=new AudioContext()
    await ctx.resume()
    if(id!==session)return
    const input=await navigator.mediaDevices.getUserMedia({audio:{
      channelCount:1,noiseSuppression:true,autoGainControl:false,
      ...(device.value?{deviceId:{exact:device.value}}:{})
    }})
    if(id!==session){input.getTracks().forEach(t=>t.stop());return}
    stream=input
    devices().catch(()=>{})
    stream.getAudioTracks()[0].onended=()=>{if(id===session)stop('Mikrofonen kopplades från.')}
    await ctx.audioWorklet.addModule('./mic.js')
    if(id!==session)return
    node=new AudioWorkletNode(ctx,'microphone')
    node.port.onmessage=capture
    node.onprocessorerror=()=>stop('Ljudfel. Försök igen.')
    ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination)
    $('#intro').hidden=true
    statusLine.textContent=ready?'Lyssnar på svenska':'Läser in KB-Whisper …'
    if(!worker)load()
  }catch(e){
    if(id===session)stop(e.name==='NotAllowedError'?'Tillåt mikrofonen i webbläsaren.':'Kontrollera mikrofonen och försök igen.')
  }
}
if(!isSecureContext || !navigator.mediaDevices){
  toggle.disabled=true
  statusLine.textContent='Öppna sidan via HTTPS för att använda mikrofonen.'
}else{
  devices().catch(()=>{})
  navigator.mediaDevices.ondevicechange=()=>devices().catch(()=>{})
}
window.addEventListener('pagehide',()=>stop())
document.addEventListener('visibilitychange',()=>{if(document.hidden && active)stop()})

const picker=$('#model'), save=$('#save')
const cacheName='direkttext-mobile-v7'
let cache, saved=false, saving=false
function unload(){
  worker?.terminate()
  worker=null
  ready=busy=false
}
function progress(phase,bytes,total){
  $('#loading').hidden=false
  $('#phase').textContent=phase
  const bar=$('progress')
  if(!total){
    bar.removeAttribute('value')
    $('#amount').textContent=''
    return
  }
  bar.value=Math.min(1,bytes/total)
  $('#amount').textContent=Math.floor(bar.value*100)+' % · '+Math.floor(bytes/1e6)+' av '+Math.round(total/1e6)+' MB'
}
const shell=['./vendor/transformers.js','./vendor/ort-wasm-simd-threaded.jsep.mjs',
  './vendor/ort-wasm-simd-threaded.jsep.wasm','./mic.js','./config.js','./models.js','./worker.js',
  './app.js','./style.css','./icon-192.png','./icon-512.png','./app.webmanifest','./index.html','./']
async function missing(key){
  const files=[]
  for(const file of [...shell,...modelFiles(key)]){
    if(await cache.match(file))continue
    if(!shell.includes(file) || file.startsWith('./vendor/')){
      if(await caches.match(file,{cacheName:'direkttext-mobile-v6'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v5'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v4'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v3'}))continue
    }
    files.push(file)
  }
  return files
}
const advice={
  tiny:'★ Rekommenderas på mobilen. Snabbast i vårt test.',
  baseq4f16:'Mobiltest · Minsta nedladdningen. Prova Tiny om sidan laddas om.',
  base:'Standard på datorn. Välj Tiny på mobilen.',
  baseq4:'För datorn. Mindre nedladdning än Base, men liknande minnesbehov i vårt test.',
  small:'För datorn. Kräver mer minne än Tiny.',
  medium:'För en kraftfull dator. Kan bli mycket långsam på mobilen.'
}
function describe(){
  $('#advice').textContent=advice[picker.value]
  $('#advice').classList.toggle('recommended',picker.value==='tiny')
  const model=models[picker.value]
  const size=Math.round((model.bytes+22512306)/1e6)
  $('#info').textContent=(saved?'Tillgänglig offline. ':'Första gången cirka '+size+' MB. ')+
    (saved || isBundled(picker.value)?'':'Modellen hämtas från Hugging Face.')
  save.textContent=saved?'Tillgänglig offline':'Spara '+model.label+' offline'
  save.disabled=!cache || active || saved || saving
}
async function selection(){
  const key=picker.value
  saved=false
  describe()
  if(!cache)return
  save.disabled=true
  const files=await missing(key)
  if(key!==picker.value)return
  saved=!files.length
  describe()
}
picker.value=Object.hasOwn(models,localStorage.model)?localStorage.model:(lowMemory?'tiny':'base')
if(lowMemory && sessionStorage.runningModel){
  sessionStorage.removeItem('runningModel')
  picker.value='tiny'
  threadPicker.value=localStorage.threads='1'
  statusLine.textContent='Förra sessionen avbröts. Prova Tiny.'
}
picker.onchange=()=>{
  unload()
  threadInfo()
  localStorage.model=picker.value
  statusLine.textContent='Redo att starta'
  selection()
}
threadInfo()
selection()
async function offline(){
  await navigator.serviceWorker.register('./sw.js')
  await navigator.serviceWorker.ready
  cache=await caches.open(cacheName)
  await selection()
}
offline().catch(()=>{save.textContent='Offlineläge saknas'})
save.onclick=async()=>{
  if(lowMemory)unload()
  saving=true
  picker.disabled=toggle.disabled=save.disabled=true
  const key=picker.value
  const title='Sparar KB-Whisper '+models[key].label
  progress(title)
  try{
    const files=await missing(key)
    for(const [index,file] of files.entries()){
      const phase=title+' · fil '+(index+1)+' av '+files.length
      progress(phase)
      const response=await fetch(file,{cache:'no-store'})
      if(!response.ok)throw Error(file)
      const total=Number(response.headers.get('Content-Length'))
      const reader=response.body.getReader()
      const type=response.headers.get('Content-Type')||'application/octet-stream'
      let bytes=0, parts=0, pending=0
      const chunks=[]
      // Bound the amount retained while caching large WASM and ONNX files.
      async function flush(){
        const body=new Blob(chunks,{type})
        await cache.put(file+'?part='+parts,new Response(body))
        parts++
        pending=chunks.length=0
      }
      while(true){
        const {value,done}=await reader.read()
        if(done)break
        chunks.push(value)
        bytes+=value.byteLength
        pending+=value.byteLength
        progress(phase,bytes,total)
        if(pending>=4*1024*1024)await flush()
      }
      if(parts && pending)await flush()
      // Only mark the file complete after the last part has been written.
      const headers={'Content-Type':type}
      if(parts){
        headers['X-Caption-Parts']=String(parts)
        headers['X-Caption-Bytes']=String(bytes)
      }
      await cache.put(file,new Response(parts?null:new Blob(chunks,{type}),{headers}))
    }
    saved=true
    describe()
  }catch(e){
    console.warn(e)
    save.textContent='Kontrollera lagring och nätverk. Försök igen.'
  }finally{
    saving=false
    picker.disabled=false
    toggle.disabled=!isSecureContext || !navigator.mediaDevices
    save.disabled=saved
    $('#loading').hidden=true
  }
}
