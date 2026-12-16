import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // 네이티브(Capacitor)에서는 SW가 구버전 번들을 캐시하는 문제가 있어
      // main.tsx에서 웹 플랫폼일 때만 수동 등록한다
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.svg', 'masked-icon.svg'],
      manifest: {
        name: '온주',
        short_name: '온주',
        description: '크리스천 직장인을 위한 신앙-업무-공동체 통합 루틴 관리 앱',
        start_url: '/',
        theme_color: '#1F4D3A',
        background_color: '#FAF0E6',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: 'pwa-192x192.svg', sizes: '192x192', type: 'image/svg+xml' },
          { src: 'pwa-512x512.svg', sizes: '512x512', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // 프리텐다드 글자 묶음(92개, 합 약 3MB)은 설치 때 전부 받지 않고, 쓰인 묶음만 처음 받을 때 보관한다
        globIgnores: ['**/PretendardVariable.subset.*.woff2'],
        runtimeCaching: [{
          urlPattern: /\/PretendardVariable\.subset\.[^/]+\.woff2$/,
          handler: 'CacheFirst',
          options: { cacheName: 'onju-fonts', expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 365 } },
        }],
        // Web Push 핸들러(push/notificationclick)를 SW에 주입 — public/push-sw.js
        importScripts: ['push-sw.js'],
        // supabase.co 요청(인증·데이터)은 절대 SW 캐시하지 않는다
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
