import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds without crashing on Vercel ephemeral filesystem.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(): void {
          try {
            const rootDir = process.cwd();
            const srcAssets = path.resolve(rootDir, 'src/assets');
            const distAssets = path.resolve(rootDir, 'dist/src/assets');
            if (fs.existsSync(srcAssets)) {
              fs.mkdirSync(path.dirname(distAssets), { recursive: true });
              fs.cpSync(srcAssets, distAssets, { recursive: true, force: true, dereference: true });
            }
          } catch (err) {
            console.warn('[copy-unbundled-src-assets] Non-fatal filesystem warning:', err);
          }
        },
      },
    ],
    server: {
      port: 3000,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-is', 'recharts', 'lucide-react', 'jspdf', 'xlsx'],
    },
    build: {
      outDir: 'dist',
      target: 'esnext',
      chunkSizeWarningLimit: 3000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/recharts') || id.includes('node_modules/react-is')) {
              return 'vendor-charts';
            }
            if (
              id.includes('node_modules/jspdf') ||
              id.includes('node_modules/jspdf-autotable') ||
              id.includes('node_modules/html2canvas')
            ) {
              return 'vendor-pdf';
            }
            if (id.includes('node_modules/xlsx')) {
              return 'vendor-excel';
            }
            if (id.includes('node_modules/firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
          },
        },
      },
    },
  };
});
