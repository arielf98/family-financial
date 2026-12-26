// No account page, API request or runtime response is written to Cache Storage.
const offline = "/offline-v1.html";
const bucket = "msf-offline-v1";
globalThis.addEventListener("install", (event) =>
  event.waitUntil(
    globalThis.caches.open(bucket).then((cache) => cache.add(offline)),
  ),
);
globalThis.addEventListener("activate", (event) =>
  event.waitUntil(globalThis.clients.claim()),
);
globalThis.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new globalThis.URL(req.url);
  if (
    req.method !== "GET" ||
    req.mode !== "navigate" ||
    url.origin !== globalThis.location.origin ||
    url.pathname.startsWith("/api/")
  )
    return;
  event.respondWith(
    globalThis
      .fetch(req)
      .catch(async () => (await globalThis.caches.open(bucket)).match(offline)),
  );
});
