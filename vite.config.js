import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { workspaceIconTheme } from './vite/workspaceIconTheme.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export default defineConfig({
  plugins: [vue(), workspaceIconTheme()],
  base: './',
  root: __dirname,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'highlight', test: /[\\/]node_modules[\\/]highlight\.js[\\/]/ },
            { name: 'vue', test: /[\\/]node_modules[\\/](?:vue|@vue)[\\/]/ }
          ]
        }
      }
    }
  },
  server: {
    port: 5173
  }
})
