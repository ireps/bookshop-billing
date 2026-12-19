import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  base: '/bookshop-billing/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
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
})
