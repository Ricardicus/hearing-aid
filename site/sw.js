const version='direkttext-mobile-v2'
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url)
  if(event.request.method!=='GET')return
  const local=url.origin===location.origin
  if(!local && !url.href.startsWith('https://huggingface.co/KBLab/kb-whisper-'))return
  event.respondWith((async()=>{
    const cache=await caches.open(version)
    const saved=await cache.match(event.request)
    if(saved)return saved
    // Reuse the unchanged Base weights and runtime from the first release.
    if(local && /\/(models|vendor)\//.test(url.pathname)){
      const old=await caches.match(event.request,{cacheName:'direkttext-mobile-v1'})
      if(old)return old
    }
    return fetch(event.request)
  })())
})
