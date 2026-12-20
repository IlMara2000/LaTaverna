import { defineConfig, loadEnv } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { localApiPlugin } from './scripts/local-api-plugin.js';
import { pdfAssetsPlugin } from './scripts/pdf-assets-plugin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(({ mode }) => {
  // Carica le variabili d'ambiente basate sul "mode" (dev, prod)
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [pdfAssetsPlugin(), localApiPlugin(env)],
    publicDir: 'public', 
    
    resolve: {
      alias: {
        // Mappatura completa per la struttura Factory
        '@': path.resolve(__dirname, './src'),
        '@ui': path.resolve(__dirname, './src/components/ui'),
        '@layout': path.resolve(__dirname, './src/components/layout'),
        '@services': path.resolve(__dirname, './src/services'),
        '@features': path.resolve(__dirname, './src/features'),
        '@hooks': path.resolve(__dirname, './src/hooks'),
        '@styles': path.resolve(__dirname, './src/styles'),
      },
    },

    build: {
      outDir: 'dist',
      emptyOutDir: true,
      // Anche Chrome/WebView Android vecchi devono poter avviare la porta:
      // la sintassi nuova (optional chaining, nullish, ...) viene transpilata.
      target: ['chrome70', 'firefox68', 'safari12', 'edge79'],
      minify: 'terser', // Terser produce file leggermente più piccoli per il web
      terserOptions: {
        compress: {
          drop_console: mode === 'production', // Rimuove i console.log in produzione
          drop_debugger: true,
        },
      },
      rollupOptions: {
        // La pagina Cookie è un ingresso separato: senza questo finisce in `dist` solo in sviluppo.
        input: {
          main: path.resolve(__dirname, 'index.html'),
          cookie: path.resolve(__dirname, 'cookie.html'),
        },
        output: {
          // Organizza i file in sottocartelle pulite nel build finale
          chunkFileNames: 'assets/js/[name]-[hash].js',
          entryFileNames: 'assets/js/[name]-[hash].js',
          assetFileNames: 'assets/[ext]/[name]-[hash].[ext]',
          
          // Divide le librerie esterne (Supabase) dal codice dell'app
          manualChunks(id) {
            if (id.includes('pdfjs-dist')) return 'pdf-reader';
            if (id.includes('node_modules')) {
              if (id.includes('@supabase')) return 'vendor-supabase';
              return 'vendor'; // Altre librerie
            }
          },
        },
      },
    },

    server: {
      host: true,
      port: 3000,
      strictPort: true, // Se la 3000 è occupata, non avviare su un'altra (evita confusione)
    },

    // Definisce costanti globali utili (opzionale)
    define: {
      __APP_VERSION__: JSON.stringify('1.1.0'),
    }
  };
});
