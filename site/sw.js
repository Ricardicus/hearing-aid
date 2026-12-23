const version='direkttext-mobile-v4'
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))

// Isolate controlled pages and workers so WebAssembly can share memory.
// The first visit still works on a single thread without host headers.
function isolate(response){
  const headers=new Headers(response.headers)
  headers.set('Cross-Origin-Opener-Policy','same-origin')
  headers.set('Cross-Origin-Embedder-Policy','require-corp')
  return new Response(response.body,{headers,status:response.status,statusText:response.statusText})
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
    if(!response && (!local || /\/(models|vendor)\//.test(url.pathname))){
      for(const old of ['direkttext-mobile-v3','direkttext-mobile-v1']){
        response=await caches.match(request,{cacheName:old})
        if(response)break
      }
    }
    response ??= await fetch(request)
    if(local && response.ok && ['document','worker'].includes(request.destination))return isolate(response)
    return response
  })())
})
