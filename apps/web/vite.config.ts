import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The SPA talks to the same origin in production (the API serves the build).
// In dev, Vite forwards the API paths to the local Fastify server.
const API_TARGET = process.env.API_TARGET ?? 'http://localhost:3000';
const apiPaths = ['/auth', '/events', '/fields', '/datatypes', '/assets', '/health', '/version', '/docs'];

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Bind beyond localhost so the dev server answers on the LAN
    // (e.g. http://192.168.0.14:5173); Vite rejects non-local hosts by
    // default, which shows up as a blank/blocked page from other devices.
    host: true,
    allowedHosts: true,
    proxy: Object.fromEntries(apiPaths.map((path) => [path, { target: API_TARGET, changeOrigin: false }])),
  },
  preview: { host: true, allowedHosts: true },
  build: { outDir: 'dist', sourcemap: true },
});
