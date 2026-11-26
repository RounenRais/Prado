import { defineConfig } from 'vite';
import { cp } from 'node:fs/promises';

// The project keeps its data in /assets (painting, motifs, derived images).
// Vite serves the project root in dev, so /assets/... URLs just work; for a
// production build we copy the folder next to the bundle. The bundle itself
// goes to /_app so it never collides with our /assets folder.
export default defineConfig({
  // three.js alone is ~700 kB minified; one chunk is fine for this app.
  build: { assetsDir: '_app', target: 'es2022', chunkSizeWarningLimit: 1200 },
  worker: { format: 'es' },
  server: { port: 5173 },
  plugins: [{
    name: 'copy-project-assets',
    apply: 'build',
    async closeBundle() {
      await cp('assets', 'dist/assets', { recursive: true,
        filter: (src) => !src.includes('source') });
    },
  }],
});
