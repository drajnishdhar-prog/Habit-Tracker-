// Habit Tracker service worker: opens the app without internet and handles notification taps
const PREFIX = 'habit-tracker-';
const CACHE_NAME = PREFIX + 'shell-v2';
const ASSETS = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
const SLOW_NET_MS = 4000;

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) =>
            // One missing file must not stop the others from being saved
            Promise.all(ASSETS.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})))
        )
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            // Other apps on the same github.io address keep their own copies: delete only this app's old ones
            .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

async function savedCopy(request) {
    const cache = await caches.open(CACHE_NAME);
    const isPage = request.mode === 'navigate';
    // "?watch=1" and similar open the same page
    return (await cache.match(request, { ignoreSearch: isPage })) || (isPage ? cache.match('./index.html') : undefined);
}

// Newest version first; the saved copy is used when the internet is off, broken or very slow
self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;

    const fromNet = fetch(request, request.mode === 'navigate' ? {} : { cache: 'no-cache' }).then(async (response) => {
        // Never save an error page over the working copy
        if (response.ok && response.type === 'basic') {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request, response.clone());
        }
        return response;
    });
    event.waitUntil(fromNet.catch(() => {}));

    event.respondWith((async () => {
        const slow = new Promise((resolve) => setTimeout(resolve, SLOW_NET_MS, null));
        const first = await Promise.race([fromNet.catch(() => null), slow]);
        if (first && first.ok) return first;
        return (await savedCopy(request)) || first || fromNet;
    })());
});

// Tapping a notification opens the Habit Tracker (not another app from the same address) at what it was about
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const about = event.notification.data || {};
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
            const mine = list.find((client) => client.url.startsWith(self.registration.scope));
            if (!mine) return self.clients.openWindow(about.open ? './?open=' + about.open + '&day=' + (about.day || '') : './');
            mine.postMessage({ notificationTap: about });
            return mine.focus().catch(() => {});
        })
    );
});
