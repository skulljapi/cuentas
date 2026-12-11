import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Genera sw.js con la lista de archivos de esta compilación.
function serviceWorker(): Plugin {
  return {
    name: 'cuentas-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const archivos = ['./', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
        ...Object.keys(bundle).filter((f) => !f.endsWith('.html') && !f.includes('sqlite3-worker1') && !f.includes('opfs-async-proxy'))];
      const version = createHash('sha256').update(archivos.join('|')).digest('hex').slice(0, 10);
      this.emitFile({
        type: 'asset', fileName: 'sw.js',
        source: readFileSync('sw.plantilla.js', 'utf8').replace('__VERSION__', version).replace('__ARCHIVOS__', JSON.stringify(archivos, null, 2)),
      });
    },
  };
}

export default defineConfig({
  // Rutas relativas: funciona en https://usuario.github.io/cuentas/ y en /cuentas/beta/
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2022',
    rollupOptions: { input: { index: 'index.html' } }, // prueba.html solo se usa con npm run dev
  },
  worker: { format: 'es' },
  // SQLite WASM carga su .wasm por su cuenta: no hay que preempaquetarlo.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  plugins: [serviceWorker()],
});
