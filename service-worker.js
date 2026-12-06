/*
  عامل خدمة موسوعة السلجوقي — التخزين الدائم
  - يخزن الملفات الأساسية كلّاً على حدة حتى لا يفشل التخزين بسبب ملف واحد مفقود.
  - يحفظ كل صفحة/مقال/فهرس يزوره المستخدم من النطاق نفسه.
  - زر التنزيل وجرس التحديث يحفظان كامل قائمة المحتوى في Cache Storage.
  - كل شيء يُجلب من الشبكة أولاً (فيظهر الجديد دائماً: مقال جديد، مقال معدّل، مقال مستبدل بنفس الرقم، أسئلة وأجوبة، فهارس)، وتبقى النسخة المخزنة للعمل دون إنترنت.
  - الكاش دائم: لا يُمسح ولا يُعاد تنزيل المحتوى القديم عند تحديث هذا الملف. لا تغيّر اسم CACHE_VERSION أبداً.
*/
const CACHE_VERSION = 'suljuki-v47'; // ثابت للأبد — لا يُغيَّر
const MOST_READ_CACHE = 'suljuki-most-read-persistent-v1';
const MOST_READ_PATHS = ['/qa/most-read.json', '/articles/most-read.json'];
const CORE_ASSETS = [
  './', './index.html', './sitemap-page.html', './articles-manifest.json',
  './service-worker.js', './articles/index_article453.html',
  './manifest.json', './icon.png', './sheikh.png', './logo-header.png',
  './about.html', './en/index.html'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    // لا نستخدم addAll هنا: فشل ملف منفرد لا ينبغي أن يمنع حفظ بقية الملفات.
    await Promise.all(CORE_ASSETS.map(async (asset) => {
      try {
        const response = await fetch(asset, {cache:'reload'});
        if (response && response.ok) await cache.put(asset, response.clone());
      } catch (error) {
        // سيعاد طلب الملف عند زيارة الصفحة أو عند تشغيل التنزيل الشامل.
      }
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // ننقل ما في أي كاش قديم إلى الكاش الدائم قبل حذفه، فلا يفقد المستخدم مقالاته المخزنة.
    const keys = await caches.keys();
    const current = await caches.open(CACHE_VERSION);
    for (const key of keys.filter((k) => k.startsWith('suljuki-v') && k !== CACHE_VERSION)) {
      try {
        const old = await caches.open(key);
        for (const req of await old.keys()) {
          if (!(await current.match(req))) {
            const res = await old.match(req);
            if (res) await current.put(req, res);
          }
        }
        await caches.delete(key);
      } catch (error) {}
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // بيان الإصدارات يجب أن يأتي من الشبكة أولاً حتى يستطيع جرس التحديث اكتشاف النسخة المنشورة.
  if (url.pathname.endsWith('/articles-manifest.json')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_VERSION);
      const canonical = new Request(new URL('articles-manifest.json', self.registration.scope).href);
      try {
        const fresh = await fetch(request, {cache:'no-store'});
        if (fresh && fresh.ok) await cache.put(canonical, fresh.clone());
        return fresh;
      } catch (error) {
        const saved = await cache.match(canonical, {ignoreSearch:true});
        if (saved) return saved;
        throw error;
      }
    })());
    return;
  }

  if (MOST_READ_PATHS.some((path) => url.pathname.endsWith(path))) {
    event.respondWith((async () => {
      const cache = await caches.open(MOST_READ_CACHE);
      try {
        const response = await fetch(request);
        if (response && response.ok) await cache.put(request, response.clone());
        return response;
      } catch (error) {
        const saved = await cache.match(request, {ignoreSearch:true});
        if (saved) return saved;
        throw error;
      }
    })());
    return;
  }

  // كل ما عدا ما سبق: الشبكة أولاً (مع التحقق بـ ETag فلا يُعاد تنزيل ما لم يتغيّر)،
  // وإن تأخرت الشبكة أكثر من 5 ثوانٍ أو انقطعت تُعرض النسخة المخزنة، والتحديث يكمل في الخلفية.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_VERSION);
    const cached = await cache.match(request, {ignoreSearch:true});
    const refresh = fetch(request, {cache:'no-cache'}).then(async (response) => {
      if (response && response.ok) await cache.put(request, response.clone());
      return response;
    });
    event.waitUntil(refresh.catch(() => {}));
    if (!cached) return refresh;
    try {
      const response = await Promise.race([refresh, new Promise((resolve, reject) => setTimeout(reject, 5000))]);
      return response.ok ? response : cached;
    } catch (error) {
      return cached;
    }
  })());
});
