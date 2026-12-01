import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Relative asset paths, so the build works from any subpath (e.g. GitHub Pages at /<repo>/)
  base: './',
  server: {
    port: 3000,
    // The app calls Polymarket directly; this only helps when trying the optional API from the browser
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      }
    }
  }
})
