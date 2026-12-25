import { defineConfig, type Plugin } from 'vite'

// The shaders are commented for people; the phone does not need that.
const stripShaders: Plugin = {
  name: 'strip-shaders',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/glass/shaders.ts')) return
    return { code: code.replace(/[ \t]*\/\/(?![^\n]*`)[^\n]*/g, '').replace(/^[ \t]+/gm, ''), map: null }
  },
}

export default defineConfig({
  plugins: [stripShaders],
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      // keep the page's Host header: the server compares it with Origin
      '/api': { target: 'http://127.0.0.1:8080', changeOrigin: false }
    }
  },
  build: {
    outDir: '../server/web/dist',
    emptyOutDir: true,
    target: 'es2020',
    // fonts stay as files: cached forever, loaded only when used
    assetsInlineLimit: 0
  }
})
