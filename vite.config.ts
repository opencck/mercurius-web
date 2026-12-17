/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import ui from '@nuxt/ui/vite';
import { icons } from './build/icons.js';
import { serviceWorker } from './build/sw.js';

// The web app is served from the agent's own address: absolute paths, files under /assets.
export default defineConfig({
  base: '/',
  // no colour mode of Nuxt UI: its useDark() follows the system and would take the theme of the settings off the root
  // spec: brief/client-app.md#язык-тема-и-вид
  plugins: [vue(), ui({ router: false, colorMode: false, ui: { colors: { primary: 'mercury', secondary: 'gold', neutral: 'slate' } } }), icons(import.meta.dirname), serviceWorker()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
    // the policy of the page takes fonts from its own files only: one put into the styles would not load
    assetsInlineLimit: (path: string) => (/\.woff2?$/.test(path) ? false : undefined),
  },
  test: { include: ['test/**/*.test.ts'], environment: 'happy-dom' },
});
