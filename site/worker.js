import {env,pipeline} from './vendor/transformers.js'

import {models} from './models.js'
env.localModelPath = new URL('./models/', location.href).href
env.useBrowserCache = false
const wasm = env.backends.onnx.wasm
wasm.wasmPaths = new URL('./vendor/', location.href).href
wasm.numThreads = 1
wasm.proxy = false

async function initialize(key) {
  const model=models[key]
  env.allowLocalModels=!model.revision
  env.allowRemoteModels=!!model.revision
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
  const recognize = await pipeline('automatic-speech-recognition','KBLab/kb-whisper-'+key,
    {device:'wasm',dtype:'q8',revision:model.revision||'main',progress_callback})
  self.onmessage = async ({data:{pcm,id}}) => {
    try {
      const result = await recognize(pcm, {language:'sv',task:'transcribe',max_new_tokens:64})
      postMessage({id,text:result.text.trim()})
    } catch (error) {
      postMessage({error:String(error)})
    }
  }
  postMessage({ready:true})
}
self.onmessage=({data})=>initialize(data.model).catch(error=>postMessage({error:String(error)}))
