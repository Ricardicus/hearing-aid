import {env,pipeline,TextStreamer} from './vendor/transformers-4.3.2.js'

import {whisperFeatures} from './features.js'
import {models,isBundled,modelName} from './models.js'
env.allowLocalModels = false
env.allowRemoteModels = true
env.useBrowserCache = false
const wasm = env.backends.onnx.wasm
wasm.wasmPaths = new URL('./vendor/', location.href).href

wasm.proxy = false

async function transcribe(recognize,pcm,options){
  const extract=recognize.processor.feature_extractor
  const hop=extract.config.hop_length
  const inputs=await whisperFeatures(extract,pcm)
  const tokens=await recognize.model.generate({inputs,num_frames:Math.floor(pcm.length/hop),...options})
  return {text:recognize.tokenizer.decode(tokens[0].tolist(),{skip_special_tokens:true})}
}

// A repeatable voiced signal and fixed decoder length keep the two trials
// comparable. Do one warm-up to exclude shader compilation from the timing.
async function benchmark(recognize) {
  const pcm=Float32Array.from({length:24000},(_,i)=>{
    const phase=2*Math.PI*135*i/16000
    return .08*Math.sin(phase)*Math.sin(phase*4)*Math.sin(i/1900)**2
  })
  async function trial(){
    const start=performance.now()
    await transcribe(recognize,pcm,{language:'sv',task:'transcribe',min_new_tokens:8,max_new_tokens:8})
    return performance.now()-start
  }
  await trial()
  return Math.round((await trial()+await trial())/2)
}

async function initialize({model:key,threads,device,measure}) {
  if(device==='webgpu'){
    const adapter=await self.navigator.gpu?.requestAdapter()
    if(!adapter || adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter)
      throw Error('WebGPU-adapter saknas')
    env.backends.onnx.webgpu.adapter=adapter
  }
  postMessage({loading:true})
  wasm.numThreads = self.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined'
    ? threads : 1
  const model=models[key]
  // Use the same pinned URLs for metadata probes, full reads and offline cache keys.
  if(isBundled(key)){
    env.remoteHost=new URL('./models/',location.href).href
    env.remotePathTemplate='{model}/'
  }else{
    env.remotePathTemplate='{model}/resolve/'+model.revision+'/'
  }
  const loaded=new Map()
  let previous=-1
  function progress_callback(event){
    if(event.status!=='progress')return
    loaded.set(event.file,event.loaded)
    const bytes=Array.from(loaded.values()).reduce((a,b)=>a+b,0)
    const percent=Math.floor(100*bytes/model.bytes)
    if(percent===previous)return
    previous=percent
    postMessage({bytes})
  }
  // Encode once on GPU. Keep the token-by-token loop on CPU to avoid
  // synchronizing the GPU with JavaScript for each new token.
  const backend=device==='webgpu'?{encoder_model:'webgpu',decoder_model_merged:'wasm'}:'wasm'
  const recognize = await pipeline('automatic-speech-recognition',modelName(key),
    {device:backend,dtype:model.dtype||'q8',revision:model.revision||'main',progress_callback})
  if(device==='webgpu'){
    const gpu=env.backends.onnx.webgpu.device
    if(!gpu)throw Error('WebGPU startade inte')
    gpu.lost.then(info=>postMessage({error:'WebGPU: '+info.message}))
    gpu.addEventListener('uncapturederror',event=>postMessage({error:event.error.message}))
  }
  let score
  const invalid=text=>device==='webgpu' && (!/[\p{L}\p{N}]/u.test(text) || /(.)\1{7}/u.test(text))
  if(measure){
    postMessage({measuring:true})
    score=await benchmark(recognize)
  }
  self.onmessage = async ({data:{pcm,id}}) => {
    try {
      let draft=''
      const streamer=new TextStreamer(recognize.tokenizer,{
        skip_prompt:true,
        callback_function:chunk=>{
          draft+=chunk
          if(draft.trim() && !invalid(draft))postMessage({id,partial:true,text:draft.trim()})
        }
      })
      const start=performance.now()
      const result = await transcribe(recognize,pcm,{streamer,language:'sv',task:'transcribe',max_new_tokens:64})
      if(invalid(result.text))throw Error('WebGPU gav ingen läsbar text')
      postMessage({id,text:result.text.trim(),elapsed:Math.round(performance.now()-start)})
    } catch (error) {
      postMessage({error:String(error)})
    }
  }
  postMessage({ready:true,threads:wasm.numThreads,device,score})
}
self.onmessage=({data})=>initialize(data).catch(error=>postMessage({error:String(error)}))
