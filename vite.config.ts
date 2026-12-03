import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

function serviceWorkerPlugin(): Plugin {
  return {
    name: 'gatelogiq-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const buildAssets = Object.keys(bundle)
        .filter((fileName) =>
          fileName === 'index.html' ||
          /\.(?:css|js|woff2?|ttf|otf|svg|png|jpe?g|webp|avif|ico)$/i.test(fileName),
        )
        .map((fileName) => `/${fileName}`)
      const precacheUrls = [
        ...new Set([
          '/index.html',
          ...buildAssets,
          '/manifest.webmanifest',
          '/favicon.svg',
          '/icons/icon-192.png',
          '/icons/icon-512.png',
          '/icons/icon-maskable-512.png',
        ]),
      ]
      const cacheName = `gatelogiq-shell-${Date.now().toString(36)}`
      const source = `
const CACHE_NAME = ${JSON.stringify(cacheName)};
const PRECACHE_URLS = ${JSON.stringify(precacheUrls)};
const PRECACHE_PATHS = new Set(PRECACHE_URLS);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith('gatelogiq-shell-') && cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName)),
      ),
    ).then(() => self.clients.claim()),
  );
});

function isNetworkOnly(url) {
  const path = url.pathname.toLowerCase();
  const hasSensitiveParameter = Array.from(url.searchParams.keys()).some((parameter) => {
    const normalizedParameter = parameter.toLowerCase();
    return normalizedParameter === 'code' ||
      normalizedParameter.includes('token') ||
      normalizedParameter.includes('credential') ||
      normalizedParameter === 'client_secret';
  });
  return path === '/api' ||
    path.startsWith('/api/') ||
    /(?:^|\\/)(?:auth|authentication|oauth|oauth2|token|tokens|openid|openid-configuration)(?:\\/|$)/.test(path) ||
    hasSensitiveParameter;
}

async function getAppShell(cache) {
  const appShell = await cache.match('/index.html');
  if (!appShell) {
    throw new Error('The cached GateLogiq app shell is unavailable.');
  }
  return appShell;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const hasCredentials =
    request.headers.has('authorization') ||
    request.headers.has('proxy-authorization') ||
    request.headers.has('x-api-key');
  if (url.origin !== self.location.origin || hasCredentials || isNetworkOnly(url)) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const response = await fetch(request);
          if (response.ok) return response;
        } catch {
          return getAppShell(cache);
        }
        return getAppShell(cache);
      })(),
    );
    return;
  }

  if (!PRECACHE_PATHS.has(url.pathname)) return;
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cachedResponse = await cache.match(url.pathname);
      return cachedResponse || fetch(request);
    }),
  );
});
`

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source,
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), serviceWorkerPlugin()],
  server: {
    host: true,
    port: 5173,
    strictPort: false,
  },
})
