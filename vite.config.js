import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function furiganaLicenses() {
  return {
    name: 'furigana-licenses',
    generateBundle() {
      for (const name of ['LICENSE-2.0.txt', 'NOTICE.md']) {
        this.emitFile({
          type: 'asset',
          fileName: `licenses/kuromoji/${name}`,
          source: readFileSync(require.resolve(`@sglkc/kuromoji/${name}`)),
        })
      }
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue(), furiganaLicenses()],
  base: './',
  build: {
    target: 'es2018', // 更新到ES2018以支持async generator functions
    rolldownOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        'desktop-lyric': resolve(__dirname, 'desktop-lyric.html')
      },
      output: {
        // 使用内置 Oxc 压缩，避免额外启动 Terser worker。
        minify: {
          compress: {
            target: 'es2018',
            dropDebugger: true,
            treeshake: {
              // 仅移除调试输出，保留参数副作用以及 warn/error。
              manualPureFunctions: ['console.log', 'console.info', 'console.debug']
            }
          }
        },
        comments: false
      }
    },
    minify: 'oxc',
    // 启用 CSS 代码分割
    cssCodeSplit: true,
    // 减少打包体积阈值警告
    chunkSizeWarningLimit: 1000
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src')
    }
  },
  optimizeDeps: {
    // 预构建优化
    include: [
      'vue',
      'vue-router',
      'pinia',
      'axios',
      'howler',
      '@sglkc/kuromoji/src/loader/DictionaryLoader.js',
      '@sglkc/kuromoji/src/Tokenizer.js'
    ],
    exclude: [
      // 排除 Electron 相关包避免预构建问题
      'electron',
      'fs-extra'
    ]
  },
  // CSS 优化
  css: {
    // 启用 CSS modules（如果需要）
    modules: false,
    // PostCSS 配置（可以添加 autoprefixer 等）
    postcss: {},
    preprocessorOptions: {
      scss: {
        // 静默弃用警告
        quietDeps: true
      }
    }
  },
  // 开发服务器优化
  server: {
    // 启用 gzip 压缩
    open: false,
    cors: true,
    watch: {
      ignored: ['**/release/**']
    }
  },
  // 预览服务器配置
  preview: {
    port: 4173,
    strictPort: true
  }
})
