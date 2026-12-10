import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';

/**
 * Vite Plugin สำหรับสร้าง Service Worker (`dist/sw.js`) รองรับ GitHub Pages Relative Path (`./`)
 * - Precache App Shell ครบทั้ง index.html, classroom.html, JS/CSS chunks, fonts, icons, curriculum.json
 * - บังคับ NetworkOnly สำหรับ API ภายนอกทั้งหมด (*.googleapis.com, accounts.google.com, *.workers.dev, script.google.com, generativelanguage.googleapis.com)
 */
function eduplanPwaServiceWorkerPlugin(): Plugin {
  let outDirAbs = '';
  return {
    name: 'eduplan-pwa-sw',
    apply: 'build',
    configResolved(config) {
      outDirAbs = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!outDirAbs || !fs.existsSync(outDirAbs)) return;

      const precacheUrls: string[] = [];
      const hashSeed = crypto.createHash('sha256');

      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
            continue;
          }
          const rel = path.relative(outDirAbs, full).replace(/\\/g, '/');
          // Precache เฉพาะ App Shell, Chunks, Fonts, Icons, Manifest และ curriculum.json (ข้ามไฟล์ใหญ่พิเศษ เช่น guides/*.mp4/.gif และ templates/*.docx)
          const shouldPrecache =
            rel === 'index.html' ||
            rel === 'classroom.html' ||
            rel === 'manifest.webmanifest' ||
            rel === 'data/curriculum.json' ||
            rel.startsWith('assets/') ||
            rel.startsWith('fonts/') ||
            rel.startsWith('icons/');

          if (shouldPrecache) {
            const stat = fs.statSync(full);
            precacheUrls.push(`./${rel}`);
            hashSeed.update(`${rel}:${stat.size}:${stat.mtimeMs};`);
          }
        }
      };

      walk(outDirAbs);
      precacheUrls.sort();
      const cacheVersion = `eduplan-pwa-${hashSeed.digest('hex').slice(0, 10)}`;

      const swSource = `/* EduPlan AI Suite — Offline-First PWA Service Worker (Auto-generated at build) */
const CACHE_NAME = ${JSON.stringify(cacheVersion)};
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

const NETWORK_ONLY_HOST_SUFFIXES = [
  'googleapis.com',
  'accounts.google.com',
  'workers.dev',
  'script.google.com',
  'script.googleusercontent.com',
  'generativelanguage.googleapis.com',
];

function isNetworkOnlyUrl(urlObj) {
  const host = urlObj.hostname.toLowerCase();
  if (NETWORK_ONLY_HOST_SUFFIXES.some(s => host === s || host.endsWith('.' + s))) {
    return true;
  }
  // ห้ามแคชคำขอ OAuth Callback
  if (urlObj.searchParams.has('code') && urlObj.searchParams.has('state')) {
    return true;
  }
  return false;
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async cache => {
        // แคชทีละรายการอย่างปลอดภัย เพื่อไม่ให้ไฟล์ใดไฟล์หนึ่งทำให้ install ล้มเหลวทั้งชุด
        await Promise.allSettled(
          PRECACHE_URLS.map(url => cache.add(new Request(url, { cache: 'reload' })))
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(k => k.startsWith('eduplan-pwa-') && k !== CACHE_NAME)
            .map(k => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let urlObj;
  try {
    urlObj = new URL(req.url);
  } catch {
    return;
  }

  // บังคับ NetworkOnly (ไม่แตะ Cache เด็ดขาด) สำหรับ API ภายนอกและ OAuth ทั้งหมด
  if (urlObj.origin !== self.location.origin || isNetworkOnlyUrl(urlObj)) {
    return;
  }

  // Navigation (index.html / classroom.html): Network-First เพื่อได้เวอร์ชันล่าสุดเสมอ พร้อม fallback เมื่อ Offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cachedExact = await caches.match(req, { ignoreSearch: true });
          if (cachedExact) return cachedExact;
          const fallbackTarget = urlObj.pathname.endsWith('classroom.html')
            ? './classroom.html'
            : './index.html';
          return (await caches.match(fallbackTarget)) || Response.error();
        })
    );
    return;
  }

  // Same-Origin Static Assets (JS/CSS/Fonts/Icons/curriculum.json): Cache-First พร้อม fallback เครือข่าย
  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, clone)).catch(() => {});
        }
        return res;
      });
    })
  );
});
`;

      fs.writeFileSync(path.join(outDirAbs, 'sw.js'), swSource, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [eduplanPwaServiceWorkerPlugin()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    minify: 'esbuild',
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        classroom: fileURLToPath(new URL('./classroom.html', import.meta.url)),
      },
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (!norm.includes('/node_modules/')) return undefined;
          if (norm.includes('/node_modules/exceljs/')) return 'vendor-exceljs';
          if (norm.includes('/node_modules/docx/')) return 'vendor-docx';
          if (
            norm.includes('/node_modules/mammoth/') ||
            norm.includes('/node_modules/lop/') ||
            norm.includes('/node_modules/dingbat-to-unicode/')
          ) {
            return 'vendor-mammoth';
          }
          if (
            norm.includes('/node_modules/pizzip/') ||
            norm.includes('/node_modules/file-saver/')
          ) {
            return 'vendor-zip';
          }
          if (norm.includes('/node_modules/dexie/')) return 'vendor-dexie';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    open: true,
  },
});
