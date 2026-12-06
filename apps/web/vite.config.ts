import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Dev server configuration.
 *
 * Loopback by default (same as the API server). To open the dev UI from another
 * device on your network:
 *
 *   VITE_HOST=0.0.0.0 pnpm dev
 *
 * and make sure the API server also listens on the LAN (`HOST=0.0.0.0`) and that
 * its `CORS_ORIGIN` allows the dev origin (e.g. `CORS_ORIGIN=*` or
 * `http://192.168.1.10:5188`). `VITE_API_TARGET` overrides the proxied API URL.
 */
export default defineConfig(() => {
  const host = process.env.VITE_HOST ?? '127.0.0.1';
  const apiTarget = process.env.VITE_API_TARGET ?? 'http://127.0.0.1:4319';

  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(dirname, 'src'),
      },
    },
    server: {
      // Opt-in LAN exposure: VITE_HOST=0.0.0.0
      host,
      port: Number.parseInt(process.env.VITE_PORT ?? '5188', 10),
      strictPort: true,
      // The dev UI is only reachable from hosts the operator explicitly opened,
      // so let Vite accept whatever hostname the browser used (LAN IP, mDNS name).
      allowedHosts: true as const,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: false,
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: true,
      chunkSizeWarningLimit: 1500,
    },
  };
});
