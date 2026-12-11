const CACHE='study-xt-shell-v1';
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    for(const path of ['/', '/canvas']) {
      const response=await fetch(path,{credentials:'same-origin',cache:'reload'});
      if(response.ok&&!response.redirected&&(await response.clone().text()).includes('study-xt-shell')) await (await caches.open(CACHE)).put(path,response);
    }
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys()) if(key.startsWith('study-xt-shell-')&&key!==CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  // Never put authenticated notes, source files, MCP responses or sign-in pages in the shell cache.
  if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/mcp')||url.pathname.includes('signin-with-chatgpt')||url.pathname.includes('signout-with-chatgpt')||url.pathname==='/callback') return;
  if(event.request.mode==='navigate'&&(url.pathname==='/'||url.pathname==='/canvas')) {
    event.respondWith((async()=>{
      try {
        const response=await fetch(event.request);
        if(response.ok&&!response.redirected&&(await response.clone().text()).includes('study-xt-shell')) await (await caches.open(CACHE)).put(url.pathname,response.clone());
        return response;
      } catch {return (await (await caches.open(CACHE)).match(url.pathname))||new Response('Open your notebook once while online to make it available offline.',{status:503,headers:{'Content-Type':'text/plain'}});}
    })());
  } else if(url.pathname.startsWith('/assets/')||/\.(woff2?|css|js)$/.test(url.pathname)&&!url.pathname.startsWith('/sw.')) {
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE),cached=await cache.match(event.request);
      if(cached) return cached;
      const response=await fetch(event.request);
      if(response.ok&&!response.redirected) await cache.put(event.request,response.clone());
      return response;
    })());
  }
});
