import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/@codemirror/') || id.includes('/@lezer/')) {
            if (/\/(@codemirror\/lang-|@lezer\/(java|cpp|python))/.test(id)) return 'languages'
            return 'editor'
          }
        }
      }
    }
  },
  server: { host: '127.0.0.1', proxy: Object.fromEntries(['/api', '/login', '/logout', '/oauth2'].map(path => [path,'http://127.0.0.1:8080'])) }
})
