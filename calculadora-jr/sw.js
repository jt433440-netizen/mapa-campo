// Com internet busca a versão nova (preços); sem sinal, ou após 3 s, abre a que está guardada.
const C="calculadora-jr",FILES=["./","manifest.webmanifest","archivo.woff2","icone-180.png","icone-192.png","icone-512.png"];
self.addEventListener("install",e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:"reload"})))))});
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{
  const r=e.request;
  if(r.method!=="GET"||!r.url.startsWith(self.registration.scope))return;
  const key=r.mode==="navigate"?"./":r;
  const net=(async()=>{const x=await fetch(r.url,{cache:"no-cache"});if(x.ok)await(await caches.open(C)).put(key,x.clone());return x})();
  e.waitUntil(net.catch(()=>{}));
  e.respondWith((async()=>{
    const old=await(await caches.open(C)).match(key);
    if(!old)return net;
    const x=await Promise.race([net.catch(()=>null),new Promise(k=>setTimeout(k,3000))]);
    return x&&x.ok?x:old;
  })());
});
