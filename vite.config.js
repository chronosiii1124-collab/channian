import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Keep demo records and any untracked personal exports out of the local build.
function staticAssets(mode) {
  const files = [
    'china.json', 'cities.json', 'icon-192.png', 'icon-512.png',
    'manifest.webmanifest', 'sw.js',
    ...Array.from({ length: 6 }, (_, i) => 'gestures/gesture-' + (i + 1) + '.png'),
  ];
  if (mode === 'public') files.push('data.sample.json');
  return {
    name: 'channian-static-assets',
    apply: 'build',
    generateBundle() {
      for (const fileName of files) {
        const source = readFileSync(new URL('./public/' + fileName, import.meta.url));
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), staticAssets(mode)],
  build: { copyPublicDir: false },
  server: {
    host: '127.0.0.1',
    port: 8775,
    strictPort: true,
    watch: {
      ignored: ['**/.chrome-headless/**', '**/screenshot*.png'],
    },
  },
}));
