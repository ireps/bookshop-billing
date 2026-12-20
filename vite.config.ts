import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  base: '/bookshop-billing/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Ask before swapping in a new version, so an update never interrupts a bill (see UpdatePrompt).
      registerType: 'prompt',
      includeAssets: [],
      manifest: {
        name: 'OnlyCartoons Bookshop Billing',
        short_name: 'Bookshop',
        start_url: '/bookshop-billing/',
        scope: '/bookshop-billing/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#167d78',
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        // Libraries change less often than the app, so keep them in their own files: an app update then
        // re-downloads only the app code. Screens other than Home are loaded on demand (see App.tsx).
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'dexie', test: /node_modules[\\/]dexie[\\/]/ },
            { name: 'forms', test: /node_modules[\\/](zod|react-hook-form|@hookform)[\\/]/ },
            { name: 'ui', test: /node_modules[\\/](tailwind-merge|clsx|class-variance-authority|lucide-react|@radix-ui)[\\/]/ },
          ],
        },
      },
    },
  },
})
