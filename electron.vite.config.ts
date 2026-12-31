import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

/** Built pages may load only their own files. Left out in dev, where live reload needs more. */
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src data:" },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig({
  main: {},
  preload: {
    // A sandboxed preload script must be CommonJS.
    build: { rolldownOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: {
    plugins: [react(), contentSecurityPolicy],
    build: {
      rolldownOptions: { input: { index: 'src/renderer/index.html', overlay: 'src/renderer/overlay.html' } },
    },
  },
});
