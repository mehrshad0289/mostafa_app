/* سرویس‌ورکر فَم بانک — جلسه ۷۱ (اپ موبایل)
 *
 * استراتژی: «شبکه اول» — همیشه نسخهٔ تازه از سرور برمی‌گردد؛ فقط وقتی شبکه
 * در دسترس نیست، پاسخ کش‌شدهٔ آخرین بار داده می‌شود تا اپِ نصب‌شده روی گوشی
 * با اینترنت ضعیف هم قاب و برندش بالا بیاید. هیچ‌وقت چیزی از کش کهنه
 * نمایش داده نمی‌شود، پس بعد از هر دیپلوی Vercel کاربر همان نسخهٔ جدید را
 * می‌بیند (کش فقط برای حالت آفلاین است).
 *
 * - درخواست‌های /api/ هرگز کش نمی‌شوند (دادهٔ بانک همیشه زنده می‌آید).
 * - فایل‌های استاتیک immutable (خط زیر/_next/static/ و عکس‌ها و فونت‌ها) و
 *   صفحات (navigate) بعد از پاسخ موفق برای حالت آفلاین ذخیره می‌شوند.
 * - در install چیزی پیش‌بارگذاری نمی‌شود تا نصب سبک بماند و نسخهٔ کهنه
 *   روی دستگاه نماند.
 */
const CACHE = "fam-bank-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  const isStatic =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/pwa/") ||
    /\.(png|jpe?g|svg|ico|webp|woff2?)$/.test(url.pathname);
  const isNavigate = request.mode === "navigate";

  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok && (isStatic || isNavigate)) {
          const cache = await caches.open(CACHE);
          cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        const cached = await caches.match(request);
        if (cached) return cached;
        throw error;
      }
    })(),
  );
});
