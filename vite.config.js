import { createLogger, defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { workspaceIconTheme } from './vite/workspaceIconTheme.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const logger = createLogger()
const warn = logger.warn.bind(logger)
logger.warn = (message, options) => {
  // Lightning CSS 暂时误报合法的 Custom Highlight API，其他 CSS 警告仍正常显示。
  if (message.includes('[lightningcss minify]') &&
      message.includes("'highlight' is not recognized as a valid pseudo-element") &&
      /::highlight\(file-(?:results|current)\)/.test(message)) return
  warn(message, options)
}

export default defineConfig({
  customLogger: logger,
  plugins: [vue(), workspaceIconTheme()],
  base: './',
  root: __dirname,
  build: {
    // PPTX 渲染器发布为单模块，目前压缩后约 728 kB。
    chunkSizeWarningLimit: 800,
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // 演示文稿的图表引擎独立分包，避免与 PPTX 解析器合并。
            // 按模块边界拆分，按体积切开 ECharts 会导致类继承的循环依赖。
            { name: 'charts', test: /[\\/]node_modules[\\/]echarts[\\/]/, priority: 10 },
            { name: 'zrender', test: /[\\/]node_modules[\\/]zrender[\\/]/, priority: 10 },
            { name: 'pdf-core', test: /[\\/]node_modules[\\/]pdfjs-dist[\\/]build[\\/]/ },
            { name: 'pdf-viewer', test: /[\\/]node_modules[\\/]pdfjs-dist[\\/]web[\\/]/ },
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
