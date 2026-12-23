import {env,pipeline,TextStreamer} from './vendor/transformers.js'

import {models,isBundled,modelName} from './models.js'
env.localModelPath = new URL('./models/', location.href).href
env.useBrowserCache = false
const wasm = env.backends.onnx.wasm
wasm.wasmPaths = new URL('./vendor/', location.href).href

wasm.proxy = false

async function initialize({model:key,threads}) {
  wasm.numThreads = self.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined'
    ? threads : 1
  const model=models[key]
  env.allowLocalModels=isBundled(key)
  env.allowRemoteModels=!isBundled(key)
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
  const recognize = await pipeline('automatic-speech-recognition',modelName(key),
    {device:'wasm',dtype:model.dtype||'q8',revision:model.revision||'main',progress_callback})
  self.onmessage = async ({data:{pcm,id}}) => {
    try {
      let draft=''
      const streamer=new TextStreamer(recognize.tokenizer,{
        skip_prompt:true,
        callback_function:chunk=>{
          draft+=chunk
          if(draft.trim())postMessage({id,partial:true,text:draft.trim()})
        }
      })
      const start=performance.now()
      const result = await recognize(pcm, {streamer,language:'sv',task:'transcribe',max_new_tokens:64})
      postMessage({id,text:result.text.trim(),elapsed:Math.round(performance.now()-start)})
    } catch (error) {
      postMessage({error:String(error)})
    }
  }
  postMessage({ready:true,threads:wasm.numThreads})
}
self.onmessage=({data})=>initialize(data).catch(error=>postMessage({error:String(error)}))
