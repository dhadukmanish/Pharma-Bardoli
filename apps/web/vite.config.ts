import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Vite 6, deliberately, not 7: the production box runs Node 20.18.1 and must not be
 * upgraded (two other businesses' apps share it), while Vite 7 needs Node >= 20.19.
 * Vite 6 allows ^20.0.0, and unlike Vite 5 it is clear of the dev-server path-traversal
 * advisories - worth having, since the dev server runs on the client's own machine.
 *
 * Tailwind 4 arrives as a Vite plugin rather than through PostCSS, so there is no
 * postcss.config and no tailwind.config - the theme lives in src/index.css.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // The panel calls /api/... on its own origin in development, and nginx does the same
    // job in production. One shape of URL, both places.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4400',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://127.0.0.1:4400',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
