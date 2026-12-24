import {mkdir,readFile,writeFile,readdir,copyFile,stat} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {dirname} from 'node:path'
import {models,weights,modelName} from './site/models.js'

const pages=process.argv.includes('--pages')
const output=pages?'pages-dist':'dist'
const bundled=pages?['tiny','base','small','baseq4','baseq4f16']:[]
await mkdir(output,{recursive:true})
await mkdir(output+'/cpp',{recursive:true})
for(const name of ['whisper.js','whisper.wasm','webgpu.js','webgpu.wasm','LICENSE.txt','WEBGPU-LICENSE.txt']){
  await copyFile('site/cpp/'+name,output+'/cpp/'+name)
}
for(const entry of await readdir('site',{withFileTypes:true})){
  if(entry.isFile() && /\.(js|css|html|png|webmanifest)$/.test(entry.name)){
    await copyFile('site/'+entry.name,output+'/'+entry.name)
  }
}
await writeFile(output+'/config.js','export const bundled = '+JSON.stringify(bundled)+'\n')

const checksums=new Map()
for(const path of ['checksums.txt','pages-checksums.txt']){
  for(const line of (await readFile(path,'utf8')).trim().split('\n')){
    const [sha,file]=line.split(/\s+/)
    checksums.set(file,sha)
  }
}
async function asset(file,url){
  const dest=output+'/'+file
  await mkdir(dirname(dest),{recursive:true})
  let data,local=true
  try{
    data=await readFile('site/'+file)
  }catch(error){
    if(error.code!=='ENOENT')throw error
    local=false
    for(let attempt=1;attempt<=3;attempt++){
      try{
        const response=await fetch(url,{signal:AbortSignal.timeout(300000)})
        if(!response.ok)throw Error(file+' HTTP '+response.status)
        data=new Uint8Array(await response.arrayBuffer())
        break
      }catch(error){
        if(attempt===3)throw error
        await new Promise(resolve=>setTimeout(resolve,2000*attempt))
      }
    }
  }
  if(createHash('sha256').update(data).digest('hex')!==checksums.get(file))throw Error('Checksum mismatch for '+file)
  if(local)await copyFile('site/'+file,dest)
  else await writeFile(dest,data)
  return (await stat(dest)).size
}
for(const file of checksums.keys()){
  if(!file.startsWith('vendor/'))continue
  const assetPath=file.endsWith('transformers-4.3.2.js')
    ? '@huggingface/transformers@4.3.2/dist/transformers.min.js'
    : 'onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/'+file.slice(7)
  await asset(file,'https://cdn.jsdelivr.net/npm/'+assetPath)
}
if(pages){
  await copyFile('MODEL-LICENSE.txt',output+'/MODEL-LICENSE.txt')
  const sources=new Set()
  const verified=new Map()
  for(const key of bundled){
    const name=modelName(key)
    const root='https://huggingface.co/'+name
    const revision=models[key].revision
    let bytes=0
    for(const file of weights(key)){
      const path='models/'+name+'/'+file
      if(!verified.has(path))verified.set(path,await asset(path,root+'/resolve/'+revision+'/'+file))
      bytes+=verified.get(path)
    }
    if(bytes!==models[key].bytes)throw Error('Incomplete model '+key)
    console.log(models[key].label,bytes,'bytes verified')
    sources.add(root+'/tree/'+revision)
  }
  await writeFile(output+'/MODELS.txt','KB-Whisper by KBLab, National Library of Sweden. Apache-2.0.\n'+[...sources].join('\n')+'\n')
}
