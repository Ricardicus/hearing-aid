// Static deployment. Keep model weights outside the published directory.
import {mkdir,readFile,writeFile,readdir,copyFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'

await mkdir('dist/vendor',{recursive:true})
for(const entry of await readdir('site',{withFileTypes:true})){
  if(entry.isFile() && /\.(js|css|html|png|webmanifest)$/.test(entry.name)){
    await copyFile('site/'+entry.name,'dist/'+entry.name)
  }
}
await writeFile('dist/config.js','export const remoteBase = true\n')
const manifest=await readFile('checksums.txt','utf8')
for(const line of manifest.trim().split('\n')){
  const [expected,file]=line.split(/\s+/)
  if(!file.startsWith('vendor/'))continue
  let data
  try{
    data=await readFile('site/'+file)
  }catch(error){
    if(error.code!=='ENOENT')throw error
    const name=file.slice(7).replace('transformers.js','transformers.min.js')
    const response=await fetch('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/'+name)
    if(!response.ok)throw Error(name+' HTTP '+response.status)
    data=new Uint8Array(await response.arrayBuffer())
  }
  if(createHash('sha256').update(data).digest('hex')!==expected)throw Error('Checksum mismatch for '+file)
  await writeFile('dist/'+file,data)
}
