import {ggml,modelFiles} from './models.js'

async function initialize(key,device){
  const gpu=device==='cpp-gpu'
  let flashAttention=false
  if(gpu){
    const adapter=await navigator.gpu?.requestAdapter()
    if(!adapter?.features.has('shader-f16'))throw Error('WebGPU med shader-f16 saknas')
    // Without subgroups ggml runs Flash Attention on the CPU, copying the
    // tensors across devices at every layer. Standard attention stays on GPU.
    flashAttention=adapter.features.has('subgroups')
  }
  const {default:createWhisper}=await import(gpu?'./cpp/webgpu.js':'./cpp/whisper.js')
  const model=ggml[key]
  let currentId
  const runtime=await createWhisper({
    onAbort:error=>postMessage({error:'whisper.cpp: '+error}),
    onCaption:text=>postMessage({id:currentId,partial:true,text:text.trim()})
  })
  // The WebGPU backend yields to the browser while waiting for device work.
  // Never reuse its input buffer until the asynchronous call has finished.
  const call=(name,...args)=>gpu
    ?runtime.ccall(name,'number',args.map(()=>'number'),args,{async:true})
    :runtime['_'+name](...args)
  if(gpu){
    if(!await call('probe_gpu'))throw Error('WebGPU med shader-f16 saknas')
    postMessage({loading:true})
  }
  const [url]=modelFiles(key,true)
  const response=await fetch(url)
  if(!response.ok)throw Error('KB-Whisper HTTP '+response.status)
  // Stream directly into WASM memory instead of retaining a JS file and a
  // virtual filesystem copy. load_model takes ownership of this allocation.
  const ptr=runtime._malloc(model.bytes)
  if(!ptr)throw Error('Minnet räcker inte för modellen')
  const reader=response.body.getReader()
  let bytes=0,percent=-1
  while(true){
    const {value,done}=await reader.read()
    if(done)break
    if(bytes+value.length>model.bytes)throw Error('Fel modellstorlek')
    runtime.HEAPU8.set(value,ptr+bytes)
    bytes+=value.length
    const next=Math.floor(bytes*100/model.bytes)
    if(next!==percent)postMessage({bytes})
    percent=next
  }
  if(bytes!==model.bytes)throw Error('Ofullständig modell')
  const hash=await crypto.subtle.digest('SHA-256',runtime.HEAPU8.subarray(ptr,ptr+bytes))
  const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
  if(hex!==model.sha256)throw Error('Fel kontrollsumma för modellen')
  if(!await call('load_model',ptr,bytes,Number(flashAttention)))throw Error('whisper.cpp kunde inte starta')
  // Reuse a single input buffer for up to 7.5 seconds plus zero padding.
  const capacity=8*16000
  const audio=runtime._malloc(capacity*4)
  if(!audio)throw Error('Minnet räcker inte för ljudet')
  self.onmessage=async({data:{id,pcm}})=>{
    try{
      const start=performance.now()
      currentId=id
      if(pcm.length>capacity)throw Error('För långt ljudavsnitt')
      const length=Math.max(pcm.length,17600)
      const offset=audio/4
      runtime.HEAPF32.set(pcm,offset)
      runtime.HEAPF32.fill(0,offset+pcm.length,offset+length)
      // Use the full encoder context. Truncating it caused word loss and
      // repeated tokens on short Swedish phrases, even with ample padding.
      const text=await call('transcribe',audio,length,0)
      if(!text)throw Error('whisper.cpp kunde inte tolka ljudet')
      postMessage({id,text:runtime.UTF8ToString(text).trim(),elapsed:Math.round(performance.now()-start)})
    }catch(error){postMessage({error:String(error)})}
  }
  postMessage({ready:true,threads:1,device})
}
self.onmessage=({data})=>initialize(data.model,data.device).catch(error=>postMessage({error:String(error)}))
