import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Extra hosts come from the environment (per process), never hard-coded.
const extraHosts = (process.env.VITE_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean);

// Tauri expects a fixed port and does not want Vite to clear the screen.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    host: '0.0.0.0',
    port: 3001,
    strictPort: true,
    allowedHosts: ['localhost', '127.0.0.1', ...extraHosts],
  },
  preview: {
    host: '0.0.0.0',
    port: 3001,
    strictPort: true,
  },
  build: {
    target: 'es2021',
    outDir: 'dist',
  },
});
