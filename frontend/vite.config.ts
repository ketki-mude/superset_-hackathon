import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The browser only talks to its own origin. Vite forwards:
//   /api/*        → coordination service
//   /owner-api/*  → the resource owner's local node (Researcher A's own console)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': { target: env.COORDINATOR_URL ?? 'http://127.0.0.1:8787', changeOrigin: true },
        '/owner-api': { target: env.OWNER_NODE_URL ?? 'http://127.0.0.1:8790', changeOrigin: true, rewrite: (p) => p.replace(/^\/owner-api/, '') },
      },
    },
  };
});
