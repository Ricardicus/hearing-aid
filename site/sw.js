const version='direkttext-mobile-v15'
const previousVersions=[14,13,12,11,10,9,8,7,6,5,4,3,1].map(n=>'direkttext-mobile-v'+n)
self.addEventListener('install',event=>event.waitUntil((async()=>{
  // Upgrade saved installations as a unit. Keep the old worker if the
  // connection drops, and reuse the large model and runtime files in place.
  for(const cacheName of previousVersions){
    if(!await caches.match('./',{cacheName}))continue
    const cache=await caches.open(version)
    const files=['./','./index.html','./style.css','./app.js','./worker.js',
      './mic.js','./models.js','./config.js','./app.webmanifest','./icon-192.png','./icon-512.png']
    if(await caches.match('./cpp-worker.js',{cacheName})){
      files.push('./cpp-worker.js','./cpp/whisper.js','./cpp/whisper.wasm')
      if(await caches.match('./cpp/webgpu.wasm',{cacheName})){
        files.push('./cpp/webgpu.js','./cpp/webgpu.wasm')
      }
    }
    await cache.addAll(files.map(file=>new Request(file,{cache:'reload'})))
    break
  }
  await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))

// Isolate controlled pages and workers so WebAssembly can share memory.
// The first visit still works on a single thread without host headers.
function isolate(response){
  const headers=new Headers(response.headers)
  headers.set('Cross-Origin-Opener-Policy','same-origin')
  headers.set('Cross-Origin-Embedder-Policy','require-corp')
  return new Response(response.body,{headers,status:response.status,statusText:response.statusText})
}

function streamParts(cache,request,marker){
  const count=Number(marker.headers.get('X-Caption-Parts'))
  let index=0
  const body=new ReadableStream({
    async pull(controller){
      const part=await cache.match(request.url+'?part='+index)
      if(!part){
        await cache.delete(request)
        throw Error('Incomplete offline file')
      }
      controller.enqueue(new Uint8Array(await part.arrayBuffer()))
      if(++index===count)controller.close()
    }
  })
  return new Response(body,{headers:{
    'Content-Type':marker.headers.get('Content-Type'),
    'Content-Length':marker.headers.get('X-Caption-Bytes')
  }})
}

self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET')return
  const url=new URL(request.url)
  const local=url.origin===location.origin
  if(!local && !url.href.startsWith('https://huggingface.co/KBLab/kb-whisper-'))return
  event.respondWith((async()=>{
    const cache=await caches.open(version)
    let response=await cache.match(request)
    if(response?.headers.has('X-Caption-Parts'))return streamParts(cache,request,response)
    if(!response && (!local || /\/(models|vendor)\//.test(url.pathname))){
      for(const old of previousVersions){
        response=await caches.match(request,{cacheName:old})
        if(response?.headers.has('X-Caption-Parts'))return streamParts(await caches.open(old),request,response)
        if(response)break
      }
    }
    response ??= await fetch(request)
    if(local && response.ok && ['document','worker'].includes(request.destination))return isolate(response)
    return response
  })())
})
