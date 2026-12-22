import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const SERVER_URL = process.env.DEV_SERVER_URL ?? 'http://127.0.0.1:3000';

// changeOrigin rewrites Host only. The Origin header must match it, or the server treats the call as cross-site.
const proxied = { target: SERVER_URL, changeOrigin: true, headers: { origin: SERVER_URL } };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': proxied,
      '/v1': proxied,
      '/admin': proxied,
      '/guide.md': proxied,
      '/agent': proxied,
      '/llms.txt': proxied,
    },
  },
});
