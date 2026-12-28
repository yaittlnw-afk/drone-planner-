/* ทำให้แอปเปิดได้เมื่อไม่มีอินเทอร์เน็ต ไฟล์นี้สร้างอัตโนมัติจากรายการไฟล์ของแอป
   ภาพดาวเทียมไม่ได้เก็บไว้ในเครื่อง จึงแสดงเฉพาะเมื่อมีอินเทอร์เน็ต */
const CACHE = 'uavfarm-9de2a838f158';
const FILES = [
 "./",
 "app.js",
 "calc.js",
 "icons/icon-180.png",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/icon-maskable.png",
 "install.js",
 "manifest.json",
 "store.js",
 "style.css",
 "track.js",
 "vendor/anuphan-latin-400-normal.woff2",
 "vendor/anuphan-latin-500-normal.woff2",
 "vendor/anuphan-latin-600-normal.woff2",
 "vendor/anuphan-latin-700-normal.woff2",
 "vendor/anuphan-thai-400-normal.woff2",
 "vendor/anuphan-thai-500-normal.woff2",
 "vendor/anuphan-thai-600-normal.woff2",
 "vendor/anuphan-thai-700-normal.woff2",
 "vendor/fonts.css",
 "vendor/leaflet.css",
 "vendor/leaflet.js"
];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('uavfarm-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE).then(async c => (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
