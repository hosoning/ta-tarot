/* 《TA 有话对你说》Service Worker
 * 发布新版本时：修改 VERSION，用户下次打开会收到「有新版本」提示。 */
const VERSION = "1.4.1";
const CACHE = `ta-tarot-v${VERSION}`;

const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./js/app.js",
  "./data/tarot-cards.js",
  "./data/themes.js",
  "./data/intents.js",
  "./data/responses-loader.js",
  "./data/responses/general.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-192.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-64.png",
];

// 首屏打开后由页面通知后台缓存，恢复全部问题的离线专属回答
const OFFLINE_RESPONSES = [
  "./data/responses/angry.json",
  "./data/responses/birthday.json",
  "./data/responses/bored.json",
  "./data/responses/breakup.json",
  "./data/responses/busy.json",
  "./data/responses/changed.json",
  "./data/responses/cold.json",
  "./data/responses/coldfeel.json",
  "./data/responses/comeback.json",
  "./data/responses/comfort.json",
  "./data/responses/communication.json",
  "./data/responses/companionship.json",
  "./data/responses/contact.json",
  "./data/responses/cook.json",
  "./data/responses/cry.json",
  "./data/responses/distance.json",
  "./data/responses/doing.json",
  "./data/responses/dream.json",
  "./data/responses/drink.json",
  "./data/responses/drunk.json",
  "./data/responses/eat.json",
  "./data/responses/ex.json",
  "./data/responses/family.json",
  "./data/responses/forget.json",
  "./data/responses/forgive.json",
  "./data/responses/friends.json",
  "./data/responses/future.json",
  "./data/responses/game.json",
  "./data/responses/general.json",
  "./data/responses/gift.json",
  "./data/responses/home.json",
  "./data/responses/hungry.json",
  "./data/responses/ignore.json",
  "./data/responses/jealous.json",
  "./data/responses/late.json",
  "./data/responses/latenight.json",
  "./data/responses/lie.json",
  "./data/responses/like.json",
  "./data/responses/lonely.json",
  "./data/responses/love.json",
  "./data/responses/makeup.json",
  "./data/responses/meet.json",
  "./data/responses/miss.json",
  "./data/responses/missedcall.json",
  "./data/responses/money.json",
  "./data/responses/mood.json",
  "./data/responses/morning.json",
  "./data/responses/other.json",
  "./data/responses/outside.json",
  "./data/responses/plans.json",
  "./data/responses/rain.json",
  "./data/responses/regret.json",
  "./data/responses/relationship.json",
  "./data/responses/remember.json",
  "./data/responses/sad.json",
  "./data/responses/secret.json",
  "./data/responses/serious.json",
  "./data/responses/sick.json",
  "./data/responses/sleep.json",
  "./data/responses/sorry.json",
  "./data/responses/stay.json",
  "./data/responses/stress.json",
  "./data/responses/study.json",
  "./data/responses/support.json",
  "./data/responses/think.json",
  "./data/responses/tired.json",
  "./data/responses/trust.json",
  "./data/responses/wait.json",
  "./data/responses/where.json",
  "./data/responses/work.json",
  "./data/responses/worry.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" }))))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith("ta-tarot-") && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

let offlineCachePromise = null;

function cacheAllResponses() {
  if (!offlineCachePromise) {
    offlineCachePromise = (async () => {
      let next = 0;
      const worker = async () => {
        while (next < OFFLINE_RESPONSES.length) {
          const file = OFFLINE_RESPONSES[next++];
          try {
            if (!(await caches.has(CACHE))) return;
            const cache = await caches.open(CACHE);
            if (await cache.match(file)) continue;
            const res = await fetch(new Request(file, { cache: "no-cache" }));
            if (!res.ok) continue;
            // 确认内容是有效 JSON 后再保存，避免缓存错误页面
            await res.clone().json();
            if (!(await caches.has(CACHE))) return;
            await cache.put(file, res);
          } catch (_) {
            // 单个文件失败不影响其他文件，下次打开或恢复联网时补齐
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    })().finally(() => {
      offlineCachePromise = null;
    });
  }
  return offlineCachePromise;
}

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CACHE_OFFLINE_RESPONSES") {
    event.waitUntil(cacheAllResponses());
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 页面导航：使用与当前版本一致的缓存 index.html（保证 HTML/JS 版本匹配），没有缓存时走网络
  if (req.mode === "navigate") {
    event.respondWith(
      caches.open(CACHE).then((cache) => cache.match("./index.html")).then((cached) => cached || fetch(req))
        .catch(() => caches.open(CACHE).then((cache) => cache.match("./")))
    );
    return;
  }

  // 静态资源与按需加载的意图分片：缓存优先，首次拉取后写入当前版本缓存以便离线复用
  event.respondWith(
    caches.open(CACHE).then((cache) => cache.match(req, { ignoreSearch: true })).then((cached) => cached || fetch(req).then((res) => {
      if (res.ok && res.type === "basic") {
        const copy = res.clone();
        event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}));
      }
      return res;
    }))
  );
});
