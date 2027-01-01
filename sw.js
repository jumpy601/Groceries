// 版本改了就會換掉舊快取
// - 網頁本身：先試網路，3 秒沒回應或離線就用快取（訊號差時不會卡住）
// - Firebase 程式、圖示：第一次打開就存好，之後直接用快取（版本換了才重抓）
var CACHE = 'pantry-v2.9';
var SHELL = ['./', 'index.html', 'manifest.json', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'vendor/firebase/firebase-app-compat.js', 'vendor/firebase/firebase-auth-compat.js', 'vendor/firebase/firebase-firestore-compat.js'];
var NAV_TIMEOUT = 3000;

self.addEventListener('install', function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(SHELL); }).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(k){ return k !== CACHE; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
function fromNet(req){
  return fetch(req).then(function(res){
    if (res.ok){ var copy = res.clone(); caches.open(CACHE).then(function(c){ c.put(req, copy); }); }
    return res;
  });
}
self.addEventListener('fetch', function(e){
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  // 字型：有快取就用，同時背景更新
  if (url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com'){
    e.respondWith(caches.open(CACHE).then(function(c){
      return c.match(req).then(function(hit){
        var net = fetch(req).then(function(res){ c.put(req, res.clone()); return res; }).catch(function(){ return hit; });
        return hit || net;
      });
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  // Firebase 程式：快取優先
  if (url.pathname.indexOf('/vendor/') >= 0){
    e.respondWith(caches.match(req).then(function(hit){ return hit || fromNet(req); }));
    return;
  }
  // 網頁：網路優先，3 秒沒回應先用快取
  if (req.mode === 'navigate' || /\/(index\.html)?$/.test(url.pathname)){
    e.respondWith(new Promise(function(resolve){
      var done = false;
      function finish(r){ if (!done && r){ done = true; resolve(r); } }
      var timer = setTimeout(function(){ caches.match('index.html').then(finish); }, NAV_TIMEOUT);
      fromNet(req).then(function(res){ clearTimeout(timer); finish(res); }).catch(function(){
        clearTimeout(timer);
        caches.match(req).then(function(hit){ return hit || caches.match('index.html'); }).then(function(r){ finish(r || Response.error()); });
      });
    }));
    return;
  }
  e.respondWith(fromNet(req).catch(function(){
    return caches.match(req).then(function(hit){ return hit || caches.match('index.html'); });
  }));
});
