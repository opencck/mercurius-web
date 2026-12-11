/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import ui from '@nuxt/ui/vite';
import { icons } from './build/icons.js';
import { serviceWorker } from './build/sw.js';

// The web app is served from the agent's own address: absolute paths, files under /assets.
export default defineConfig({
  base: '/',
  plugins: [vue(), ui({ router: false, ui: { colors: { primary: 'mercury', secondary: 'gold', neutral: 'slate' } } }), icons(import.meta.dirname), serviceWorker()],
  build: { outDir: 'dist', emptyOutDir: true, assetsDir: 'assets' },
  test: { include: ['test/**/*.test.ts'], environment: 'happy-dom' },
});
