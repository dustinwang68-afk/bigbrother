/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
// GitHub Pages 项目页部署在 /<repo>/ 子路径下，不是域名根路径，
// 所以这里需要显式告诉 Vite 和 PWA 插件这个子路径前缀。
// 本地 `npm run dev` 不受影响（dev server 永远跑在根路径）。
var BASE_PATH = '/big-brother-sim/';
export default defineConfig({
    base: BASE_PATH,
    plugins: [
        react(),
        VitePWA({
            registerType: 'autoUpdate',
            includeAssets: ['icons/icon-192.png', 'icons/icon-512.png'],
            manifest: {
                name: 'Big Brother Simulator',
                short_name: 'BB Sim',
                description: 'Big Brother 美版游戏模拟器（本地优先 PWA）',
                theme_color: '#1a1a2e',
                background_color: '#1a1a2e',
                display: 'standalone',
                start_url: BASE_PATH,
                scope: BASE_PATH,
                icons: [
                    {
                        src: 'icons/icon-192.png',
                        sizes: '192x192',
                        type: 'image/png',
                    },
                    {
                        src: 'icons/icon-512.png',
                        sizes: '512x512',
                        type: 'image/png',
                    },
                    {
                        src: 'icons/icon-512.png',
                        sizes: '512x512',
                        type: 'image/png',
                        purpose: 'maskable',
                    },
                ],
            },
            workbox: {
                // App shell 预缓存：默认 globPatterns 已覆盖构建产物（js/css/html/png/svg/ico/webmanifest）
                globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest}'],
                // 离线导航兜底页：任何未命中缓存的页面导航都回落到 offline.html，
                // 但已预缓存的真实路由应优先命中缓存，而不是被 fallback 拦截
                navigateFallback: "".concat(BASE_PATH, "offline.html"),
                navigateFallbackDenylist: [new RegExp("^".concat(BASE_PATH, "offline\\.html$"))],
                runtimeCaching: [
                    {
                        // Supabase 的所有请求（REST/Auth/Realtime）一律不缓存，
                        // 避免离线时读到“看似成功”的过期数据
                        urlPattern: function (_a) {
                            var url = _a.url;
                            return url.hostname.endsWith('supabase.co');
                        },
                        handler: 'NetworkOnly',
                    },
                ],
            },
            devOptions: {
                enabled: false,
            },
        }),
    ],
    test: {
        environment: 'jsdom',
        globals: true,
    },
});
