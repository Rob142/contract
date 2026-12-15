import { createReadStream, existsSync, mkdirSync, cpSync, copyFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// 브라우저는 같은 출처(/api)로 요청하고, 개발 서버가 API로 넘긴다. 그래서 CORS가 필요 없다.
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8010'
const pdfjsRoot = fileURLToPath(new URL('./node_modules/pdfjs-dist', import.meta.url))
const distDir = fileURLToPath(new URL('./dist', import.meta.url))

const PDFJS_MIME_BY_EXT: Record<string, string> = {
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
}

function resolvePdfjsAsset(urlPath: string): string | null {
  const cleanPath = urlPath.split('?')[0] ?? ''
  if (cleanPath === '/pdfjs/pdf.worker.min.mjs') {
    return path.join(pdfjsRoot, 'legacy', 'build', 'pdf.worker.min.mjs')
  }
  for (const dir of ['cmaps', 'standard_fonts'] as const) {
    const prefix = `/pdfjs/${dir}/`
    if (!cleanPath.startsWith(prefix)) continue
    const rel = cleanPath.slice(prefix.length)
    if (!rel || rel.includes('\0')) return null
    const baseDir = path.resolve(pdfjsRoot, dir)
    const target = path.resolve(baseDir, rel)
    if (target.startsWith(`${baseDir}${path.sep}`)) return target
    return null
  }
  return null
}

/**
 * pdf.js 워커와 한글 CMap/표준 폰트를 Vite 모듈 변환(/@vite/client 주입·소스맵 부풀림) 없이
 * 원본 그대로 서빙하고, 프로덕션 빌드 시 dist/pdfjs/로 복사한다.
 */
function pdfjsStaticPlugin(): Plugin {
  return {
    name: 'pdfjs-static-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/pdfjs/')) {
          next()
          return
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.statusCode = 405
          res.end()
          return
        }
        const filePath = resolvePdfjsAsset(req.url)
        if (!filePath || !existsSync(filePath)) {
          next()
          return
        }
        const stat = statSync(filePath)
        if (!stat.isFile()) {
          next()
          return
        }
        const ext = path.extname(filePath).toLowerCase()
        res.statusCode = 200
        res.setHeader('Content-Type', PDFJS_MIME_BY_EXT[ext] ?? 'application/octet-stream')
        res.setHeader('Content-Length', String(stat.size))
        res.setHeader('Cache-Control', 'public, max-age=86400')
        if (req.method === 'HEAD') {
          res.end()
          return
        }
        createReadStream(filePath).pipe(res)
      })
    },
    closeBundle() {
      const targetRoot = path.join(distDir, 'pdfjs')
      const workerSrc = path.join(pdfjsRoot, 'legacy', 'build', 'pdf.worker.min.mjs')
      if (!existsSync(distDir) || !existsSync(workerSrc)) return
      mkdirSync(targetRoot, { recursive: true })
      copyFileSync(workerSrc, path.join(targetRoot, 'pdf.worker.min.mjs'))
      for (const dir of ['cmaps', 'standard_fonts'] as const) {
        const srcDir = path.join(pdfjsRoot, dir)
        if (existsSync(srcDir)) {
          cpSync(srcDir, path.join(targetRoot, dir), { recursive: true })
        }
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfjsStaticPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    // 윈도우 + Docker에서는 파일 변경 알림이 오지 않아 폴링으로 감지한다 (.env의 FILE_POLLING=true)
    watch: process.env.FILE_POLLING === 'true' ? { usePolling: true, interval: 500 } : undefined,
    proxy: {
      // Origin 헤더를 그대로 넘겨 백엔드의 CSRF Origin 검사가 동작하게 한다
      '/api': {
        target: apiTarget,
        changeOrigin: false,
        timeout: 180_000,
        proxyTimeout: 180_000,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
