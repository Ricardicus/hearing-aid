import {mkdir,readFile,writeFile,readdir,copyFile,stat} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {dirname} from 'node:path'
import {models,weights} from './site/models.js'

const pages=process.argv.includes('--pages')
const output=pages?'pages-dist':'dist'
const bundled=pages?['tiny','base','small']:[]
await mkdir(output,{recursive:true})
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
  const name=file.slice(7).replace('transformers.js','transformers.min.js')
  await asset(file,'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/'+name)
}
if(pages){
  await copyFile('MODEL-LICENSE.txt',output+'/MODEL-LICENSE.txt')
  const sources=[]
  for(const key of bundled){
    const name='KBLab/kb-whisper-'+key
    const root='https://huggingface.co/'+name
    const revision=models[key].revision
    let bytes=0
    for(const file of weights){
      bytes+=await asset('models/'+name+'/'+file,root+'/resolve/'+revision+'/'+file)
    }
    if(bytes!==models[key].bytes)throw Error('Incomplete model '+key)
    console.log(name,bytes,'bytes verified')
    sources.push(root+'/tree/'+revision)
  }
  await writeFile(output+'/MODELS.txt','KB-Whisper by KBLab, National Library of Sweden. Apache-2.0.\n'+sources.join('\n')+'\n')
}
