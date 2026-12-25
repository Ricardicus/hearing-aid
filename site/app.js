import {models,ggml,modelFiles,isBundled} from './models.js'
const lowMemory=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)
const $ = s=>document.querySelector(s)
const statusLine=$('#status'), toggle=$('#toggle'), draft=$('#draft')
const main=$('main'), previous=$('#previous'), clearButton=$('#clear')
const textOnlyButton=$('#text-only'), showControlsButton=$('#show-controls')
const retention=$('#retention'), pause=$('#pause')
const gain=$('#gain'), device=$('#device'), meter=$('meter')
const threadPicker=$('#threads'), enginePicker=$('#engine')
const usesCpp=(device=enginePicker.value)=>device==='cpp' || device==='cpp-gpu'
const parallel=window.crossOriginIsolated && typeof SharedArrayBuffer!=='undefined'
threadPicker.value=['1','2','4'].includes(localStorage.threads)?localStorage.threads:'0'
function requestedThreads(){
  if(usesCpp() || !parallel)return 1
  const cores=navigator.hardwareConcurrency || 2
  const auto=lowMemory ? (picker.value==='tiny'?2:1) : Math.max(1,cores-1)
  return Math.min(4,cores,Number(threadPicker.value)||auto)
}
function threadInfo(count=requestedThreads(),elapsed){
  const label=usesCpp() && ready ? engineName[document.body.dataset.engine] :
    count===1?'1 tråd':count+' trådar'
  $('#performance').textContent=label+(elapsed!=null?' · '+elapsed+' ms för senaste textningen.':'.')+
    (usesCpp()?'':!parallel?' Öppna sidan igen för att aktivera fler trådar om webbläsaren stöder det.':
    count>1?' Välj 1 om enheten blir varm eller sidan laddas om.':'')
}
threadPicker.onchange=()=>{
  unload()
  localStorage.threads=threadPicker.value
  describeEngine()
  threadInfo()
}
let size = Number(localStorage.size)||38
function resize(delta) {
  size = Math.min(90,Math.max(24,size+delta))
  $('#captions').style.fontSize = size+'px'
  localStorage.size = size
  if(draft.textContent)main.scrollTop = main.scrollHeight
}
$('#minus').onclick=()=>resize(-4)
$('#plus').onclick=()=>resize(4)
resize(0)
function setTextOnly(enabled, focusTarget){
  const following=main.scrollHeight-main.clientHeight-main.scrollTop<24
  document.body.classList.toggle('text-only',enabled)
  showControlsButton.hidden=!enabled
  focusTarget?.focus({preventScroll:true})
  if(following)main.scrollTop=main.scrollHeight
}
textOnlyButton.onclick=()=>setTextOnly(true,showControlsButton)
showControlsButton.onclick=()=>setTextOnly(false,textOnlyButton)
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && !showControlsButton.hidden)showControlsButton.click()
})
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
let decodingStart, displayedStart
function resetPhrase(){
  frames=[]
  voiced=fresh=0
}
function clearText(){
  clearTimeout(timer)
  previous.replaceChildren()
  draft.textContent=''
  displayedStart=null
  clearButton.hidden=true
}
function clearCaptions(){
  clearText()
  // Discard pending audio and ignore any words still streaming from it.
  decodingStart=waiting=retryBlocks=null
  resetPhrase()
}
clearButton.onclick=clearCaptions
function applyRetention(){
  clearTimeout(timer)
  const mode=retention.value
  $('#pause-setting').hidden=mode!=='silence'
  const limit=mode==='auto'?1:Number(mode)||Infinity
  while(previous.childElementCount>=limit)previous.firstElementChild.remove()
  if(mode==='auto' && draft.textContent)timer=setTimeout(clearText,3000)
}
function showCaption(data){
  // Every partial and final decode of a phrase shares its first audio frame.
  const same=displayedStart===decodingStart
  if(same && data.partial && data.text.length<=draft.textContent.length)return
  const follow=main.scrollHeight-main.clientHeight-main.scrollTop<24
  if(!same && draft.textContent && !['auto','1'].includes(retention.value)){
    const line=document.createElement('div')
    line.textContent=draft.textContent
    previous.append(line)
  }
  displayedStart=decodingStart
  if(draft.textContent!==data.text)draft.textContent=data.text
  clearButton.hidden=false
  applyRetention()
  if(follow || !previous.childElementCount)main.scrollTop=main.scrollHeight
}
for(const select of [retention,pause]){
  const key='caption.'+select.id
  const saved=localStorage.getItem(key)
  if(Array.from(select.options).some(option=>option.value===saved))select.value=saved
  select.onchange=()=>{
    localStorage.setItem(key,select.value)
    applyRetention()
    if(draft.textContent)main.scrollTop=main.scrollHeight
  }
}
applyRetention()
function stop(message='Mikrofon av'){
  if(lowMemory && active)sessionStorage.removeItem('runningModel')
  if(worker && (!ready || lowMemory || gpuFailure || usesCpp()))unload()
  if(!saving)$('#loading').hidden=true
  active=false
  threadPicker.disabled=enginePicker.disabled=retest.disabled=false
  $('#active-engine').textContent=''
  retryBlocks=null
  picker.disabled=saving
  save.disabled=saving || !cache || saved
  session++
  if(node) node.port.onmessage=null
  stream?.getTracks().forEach(t=>t.stop())
  ctx?.close().catch(()=>{})
  node=ctx=stream=null
  resetPhrase()
  silence=0
  waiting=null
  decodingStart=displayedStart=null
  // Like the Mac app, let Auto's existing three-second timer finish.
  // Other modes keep the visible phrases across stop/start.
  device.disabled=false
  toggle.textContent='Starta'
  toggle.className=''
  statusLine.textContent=message
  $('#intro').hidden=false
  textOnlyButton.hidden=true
  if(!showControlsButton.hidden)setTextOnly(false,toggle)
}
function engineError(error){
  console.error(error)
  unload()
  stop('Modellen kunde inte laddas. Kontrollera nätverket eller välj en mindre modell.')
}
const engineInfo=$('#engine-info'), retest=$('#retest')
enginePicker.value=['webgpu','wasm','cpp','cpp-gpu'].includes(localStorage.engine)?localStorage.engine:'auto'
const engineName={webgpu:'WebGPU',wasm:'CPU',cpp:'whisper.cpp · CPU','cpp-gpu':'whisper.cpp · WebGPU'}
let gpuTimer, retryBlocks, gpuFailure
function scoreKey(){
  return 'engine-v1:'+picker.value+':'+requestedThreads()+':'+navigator.userAgent
}
function getScore(){
  try{return JSON.parse(localStorage.getItem(scoreKey()))}catch{return null}
}
function describeEngine(){
  $('#thread-setting').hidden=usesCpp()
  if(usesCpp()){
    retest.hidden=true
    engineInfo.textContent=enginePicker.value==='cpp'
      ?'KB-Whisper Q5 körs på CPU med WebAssembly. Prova Tiny på mobilen.'
      :navigator.gpu?'WebGPU är experimentellt. Vid fel används samma Q5-modell på CPU. Prova Tiny på mobilen.'
      :'WebGPU saknas. Q5 körs på CPU.'
    return
  }
  const score=getScore()
  const auto=enginePicker.value==='auto'
  retest.hidden=!auto || !score
  retest.disabled=active
  if(auto && score){
    engineInfo.textContent=score.failed?'WebGPU kunde inte användas. Auto väljer CPU.':
      'Auto väljer '+engineName[score.winner]+' · WebGPU '+score.webgpu+' ms · CPU '+score.wasm+' ms'
  }else if(enginePicker.value==='wasm')engineInfo.textContent='Textning med CPU.'
  else if(!navigator.gpu)engineInfo.textContent='WebGPU saknas. Textning med CPU.'
  else engineInfo.textContent=auto?'Vid första start jämförs WebGPU och CPU med ett testljud. Det kan ta en stund.':
    'WebGPU är experimentellt. CPU tar över vid fel.'
}
enginePicker.onchange=()=>{
  unload()
  localStorage.engine=enginePicker.value
  configureModels()
  threadInfo()
  describeEngine()
  selection()
}
retest.onclick=()=>{
  localStorage.removeItem(scoreKey())
  unload()
  describeEngine()
}
function startEngine(){
  if(lowMemory)sessionStorage.runningModel=picker.value
  if(usesCpp()){
    describeEngine()
    return load(navigator.gpu?enginePicker.value:'cpp',1)
  }
  const auto=enginePicker.value==='auto'
  const score=auto && getScore()
  const choice=auto?(score?.winner||'webgpu'):enginePicker.value
  const device=choice==='webgpu' && navigator.gpu?'webgpu':'wasm'
  if(device!==choice)engineInfo.textContent='WebGPU saknas. Textning med CPU.'
  load(device,requestedThreads(),auto && !score && device==='webgpu')
}
function load(device,threads,measure=false,gpuScore=null){
  const key=picker.value
  const cpp=usesCpp(device)
  const gpu=device==='webgpu' || device==='cpp-gpu'
  const label=engineName[device]
  const current=new Worker(cpp?'./cpp-worker.js':'./worker.js',{type:'module'})
  worker=current
  progress('Läser in KB-Whisper '+models[key].label+' · '+label)
  function failed(error){
    if(worker!==current)return
    if(gpu && active){
      console.warn('WebGPU',error)
      const pending=waiting||retryBlocks
      unload()
      if(enginePicker.value==='auto')localStorage.setItem(scoreKey(),JSON.stringify({failed:true,winner:'wasm'}))
      engineInfo.textContent='WebGPU kunde inte användas. Byter till CPU.'
      statusLine.textContent='Byter till CPU …'
      waiting=pending
      load(cpp?'cpp':'wasm',threads)
    }else if(threads>1 && active && !ready){
      unload()
      threadPicker.value=localStorage.threads='1'
      threadInfo()
      statusLine.textContent='Provar igen med en tråd …'
      load('wasm',1)
    }else engineError(error)
  }
  gpuFailure=gpu?failed:null
  if(gpu)gpuTimer=setTimeout(()=>failed(Error('WebGPU timeout')),15000)
  current.postMessage({model:key,threads,device,measure})
  current.onerror=failed
  current.onmessage=({data})=>{
    if(worker!==current)return
    if(data.error)return failed(data.error)
    if(data.loading){
      clearTimeout(gpuTimer)
      return
    }
    if(data.measuring){
      progress('Testar '+label+(gpu?' · 1 av 2':' · 2 av 2'))
      if(gpu)gpuTimer=setTimeout(()=>failed(Error('WebGPU timeout')),60000)
      return
    }
    if(data.bytes!==undefined){
      const model=models[key]
      const total=cpp?ggml[key].bytes:model.bytes
      if(data.bytes>=total){
        progress('Startar KB-Whisper '+model.label+' · '+label)
        if(gpu){
          clearTimeout(gpuTimer)
          gpuTimer=setTimeout(()=>failed(Error('WebGPU timeout')),60000)
        }
      }else progress('Läser in KB-Whisper '+model.label+' · '+label,data.bytes,total)
      return
    }
    if(data.ready) {
      clearTimeout(gpuTimer)
      // Release one model before allocating the other on memory-limited phones.
      if(measure && gpu){
        unload()
        load('wasm',threads,true,data.score)
        return
      }
      if(measure){
        const winner=gpuScore<data.score?'webgpu':'wasm'
        localStorage.setItem(scoreKey(),JSON.stringify({winner,webgpu:gpuScore,wasm:data.score}))
        describeEngine()
        if(winner==='webgpu'){
          unload()
          load('webgpu',threads)
          return
        }
      }
      $('#loading').hidden=true
      ready=true
      document.body.dataset.threads=data.threads
      document.body.dataset.engine=device
      $('#active-engine').textContent=label
      threadInfo(data.threads)
      if(active && node){
        statusLine.textContent='Lyssnar på svenska'
        textOnlyButton.hidden=false
      }
      if(waiting)send(waiting)
      return
    }
    if(active && data.id===session && decodingStart && data.text)showCaption(data)
    if(data.partial)return
    clearTimeout(gpuTimer)
    retryBlocks=null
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
  if(busy || !ready){waiting=blocks;return}
  busy=true
  if(gpuFailure){
    retryBlocks=blocks
    gpuTimer=setTimeout(gpuFailure,30000,Error('WebGPU timeout'))
  }
  decodingStart=blocks[0]
  waiting=null
  const pcm=new Float32Array(blocks.length*1600+3200)
  blocks.forEach((b,i)=>pcm.set(b,i*1600))
  worker.postMessage({id:session,pcm},[pcm.buffer])
}
function capture({data}){
  if(!active || (!ready && !waiting)) return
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
    // Silence continues across the half-second boundary that closes a phrase.
    if(retention.value==='silence' && silence>=Number(pause.value)*10 && (draft.textContent || decodingStart || waiting)){
      clearCaptions()
    }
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
  threadPicker.disabled=enginePicker.disabled=retest.disabled=picker.disabled=save.disabled=true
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
    main.scrollTop=main.scrollHeight
    statusLine.textContent=ready?'Lyssnar på svenska':'Läser in KB-Whisper …'
    textOnlyButton.hidden=!ready
    if(!worker)startEngine()
    else $('#active-engine').textContent=engineName[document.body.dataset.engine]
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
window.addEventListener('pagehide',()=>{stop();clearText()})
document.addEventListener('visibilitychange',()=>{if(document.hidden && active)stop()})

const picker=$('#model'), save=$('#save')
const cacheName='direkttext-mobile-v15'
let cache, saved=false, saving=false
function unload(){
  clearTimeout(gpuTimer)
  gpuFailure=retryBlocks=null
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
const onnxFiles=['./vendor/transformers-4.3.2.js','./vendor/ort-wasm-simd-threaded.asyncify.mjs',
  './vendor/ort-wasm-simd-threaded.asyncify.wasm','./worker.js']
const cppFiles=['./cpp-worker.js','./cpp/whisper.js','./cpp/whisper.wasm']
const gpuFiles=['./cpp/webgpu.js','./cpp/webgpu.wasm']
const sharedFiles=['./mic.js','./config.js','./models.js',
  './app.js','./style.css','./icon-192.png','./icon-512.png','./app.webmanifest','./index.html','./']
async function missing(key,engine){
  const cpp=usesCpp(engine)
  const shell=[...sharedFiles,...(cpp?cppFiles:onnxFiles)]
  if(engine==='cpp-gpu')shell.push(...gpuFiles)
  const files=[]
  for(const file of [...shell,...modelFiles(key,cpp)]){
    if(await cache.match(file))continue
    if(!shell.includes(file) || file.startsWith('./vendor/')){
      if(await caches.match(file,{cacheName:'direkttext-mobile-v14'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v13'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v12'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v11'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v10'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v9'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v8'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v7'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v6'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v5'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v4'}) ||
         await caches.match(file,{cacheName:'direkttext-mobile-v3'}))continue
    }
    files.push(file)
  }
  return files
}
function configureModels(){
  // Base Q4 and Q4F16 are ONNX formats. Keep the same model family in Q5.
  if(usesCpp() && !ggml[picker.value])picker.value=models[picker.value].family
  for(const option of picker.options)option.disabled=usesCpp() && !ggml[option.value]
  if(!usesCpp() && models[localStorage.model]?.family===picker.value)picker.value=localStorage.model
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
  $('#advice').textContent=usesCpp() && picker.value==='tiny'?'★ Rekommenderas på mobilen. Minst modellfil.':advice[picker.value]
  $('#advice').classList.toggle('recommended',picker.value==='tiny')
  const model=models[picker.value]
  const cpp=usesCpp()
  const size=Math.round((cpp?ggml[picker.value].bytes+(enginePicker.value==='cpp-gpu'?5200000:900000):model.bytes+27502751)/1e6)
  $('#info').textContent=(cpp?'whisper.cpp · Q5 · ':'')+(saved?'Tillgänglig offline. ':'Första gången cirka '+size+' MB. ')+
    (saved || (!cpp && isBundled(picker.value))?'':'Modellen hämtas från Hugging Face.')
  save.textContent=saved?'Tillgänglig offline':'Spara '+model.label+(cpp?' Q5':'')+' offline'
  save.disabled=!cache || active || saved || saving
}
async function selection(){
  const key=picker.value
  const engine=enginePicker.value
  saved=false
  describe()
  if(!cache)return
  save.disabled=true
  const files=await missing(key,engine)
  if(key!==picker.value || engine!==enginePicker.value)return
  saved=!files.length
  describe()
}
picker.value=Object.hasOwn(models,localStorage.model)?localStorage.model:(lowMemory?'tiny':'base')
if(lowMemory && sessionStorage.runningModel){
  sessionStorage.removeItem('runningModel')
  picker.value='tiny'
  threadPicker.value=localStorage.threads='1'
  enginePicker.value=localStorage.engine=usesCpp()?'cpp':'wasm'
  statusLine.textContent='Förra sessionen avbröts. Prova Tiny.'
}
picker.onchange=()=>{
  unload()
  threadInfo()
  localStorage.model=picker.value
  describeEngine()
  statusLine.textContent='Redo att starta'
  selection()
}
configureModels()
threadInfo()
describeEngine()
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
  enginePicker.disabled=picker.disabled=toggle.disabled=save.disabled=true
  const key=picker.value
  const title='Sparar KB-Whisper '+models[key].label
  progress(title)
  try{
    const files=await missing(key,enginePicker.value)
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
      if(usesCpp() && file===modelFiles(key,true)[0] && bytes!==ggml[key].bytes)throw Error('Fel modellstorlek')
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
    enginePicker.disabled=picker.disabled=false
    toggle.disabled=!isSecureContext || !navigator.mediaDevices
    save.disabled=saved
    $('#loading').hidden=true
  }
}
