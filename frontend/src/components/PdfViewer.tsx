import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { useEffect, useRef, useState } from 'react'

import {
  mountPdfDocument,
  startPdfPageRender,
  type PdfRenderTaskLike,
} from '../lib/pdfLifecycle'
import { clampPage } from '../lib/pdfPage'

const PDFJS_ASSET_BASE = '/pdfjs/'
GlobalWorkerOptions.workerSrc = `${PDFJS_ASSET_BASE}pdf.worker.min.mjs`

export interface Highlight {
  page: number
  /** PDF 포인트, 왼쪽 위 원점 (추출 블록의 bbox) */
  bbox: { x0: number; top: number; x1: number; bottom: number }
}

interface PdfViewerProps {
  url: string
  page: number
  onPageChange: (page: number) => void
  highlight?: Highlight | null
}

const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2]

/** 원본 PDF 보기. 화면 폭에 맞춘 크기를 100%로 두고, 근거 위치를 노란 상자로 표시한다. */
export function PdfViewer({ url, page, onPageChange, highlight }: PdfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const highlightRef = useRef<HTMLDivElement>(null)
  const activeRendersRef = useRef<Set<PdfRenderTaskLike>>(new Set())
  const [docState, setDocState] = useState<{ url: string; doc: PDFDocumentProxy } | null>(null)
  const [errorUrl, setErrorUrl] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [zoomIndex, setZoomIndex] = useState(1)
  const [scale, setScale] = useState(1)
  const [frameWidth, setFrameWidth] = useState(0)

  const doc = docState?.url === url ? docState.doc : null
  const error = errorUrl === url
  const retry = () => {
    setErrorUrl(null)
    setDocState(null)
    setAttempt((current) => current + 1)
  }

  // 문서 열기 (같은 출처라 세션 쿠키가 함께 간다. 한글 CID 폰트를 위해 CMap과 표준 폰트를 같이 지정한다.)
  useEffect(() => {
    const task = getDocument({
      url,
      withCredentials: true,
      cMapUrl: `${PDFJS_ASSET_BASE}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${PDFJS_ASSET_BASE}standard_fonts/`,
    })
    return mountPdfDocument(task, {
      onLoad: (loaded) => {
        setErrorUrl((prev) => (prev === url ? null : prev))
        setDocState({ url, doc: loaded })
      },
      onError: () => setErrorUrl(url),
      getActiveRenders: () => activeRendersRef.current,
    })
  }, [url, attempt])

  // 화면 폭 변화 추적
  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const observer = new ResizeObserver(([entry]) => setFrameWidth(entry?.contentRect.width ?? 0))
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])

  const total = doc?.numPages ?? 0
  const safePage = clampPage(page, total)

  // 페이지 그리기
  useEffect(() => {
    if (!doc || !canvasRef.current || frameWidth === 0) return
    return startPdfPageRender(
      () => doc.getPage(safePage),
      (pdfPage, isCancelled) => {
        const canvas = canvasRef.current
        if (isCancelled() || !canvas) return null
        const base = pdfPage.getViewport({ scale: 1 })
        const fitScale = (frameWidth - 48) / base.width
        const nextScale = Math.max(fitScale, 0.3) * (ZOOM_STEPS[zoomIndex] ?? 1)
        const viewport = pdfPage.getViewport({ scale: nextScale })
        const ratio = window.devicePixelRatio || 1
        canvas.width = Math.floor(viewport.width * ratio)
        canvas.height = Math.floor(viewport.height * ratio)
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`
        setScale(nextScale)
        return pdfPage.render({
          canvas,
          viewport,
          transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
        })
      },
      {
        onRenderStart: (renderTask) => {
          activeRendersRef.current.add(renderTask)
        },
        onRenderSettled: (renderTask) => {
          activeRendersRef.current.delete(renderTask)
        },
        onError: () => setErrorUrl(url),
      },
    )
  }, [doc, safePage, zoomIndex, frameWidth, url])

  // 근거 위치로 스크롤
  useEffect(() => {
    if (highlight && highlight.page === safePage) {
      highlightRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [highlight, safePage, scale])

  const box = highlight && highlight.page === safePage ? highlight.bbox : null

  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <div className="pdf-controls">
          <button type="button" className="icon-button" aria-label="이전 페이지" disabled={safePage <= 1} onClick={() => onPageChange(safePage - 1)}>
            ‹
          </button>
          <span className="small" aria-live="polite">
            {error ? null : total ? `${safePage} / ${total}쪽` : '불러오는 중'}
          </span>
          <button type="button" className="icon-button" aria-label="다음 페이지" disabled={total === 0 || safePage >= total} onClick={() => onPageChange(safePage + 1)}>
            ›
          </button>
          <button type="button" className="icon-button" aria-label="축소" disabled={zoomIndex === 0} onClick={() => setZoomIndex((z) => z - 1)}>
            −
          </button>
          <span className="small">{Math.round((ZOOM_STEPS[zoomIndex] ?? 1) * 100)}%</span>
          <button
            type="button"
            className="icon-button"
            aria-label="확대"
            disabled={zoomIndex === ZOOM_STEPS.length - 1}
            onClick={() => setZoomIndex((z) => z + 1)}
          >
            +
          </button>
        </div>
      </div>
      <div className="pdf-frame" ref={frameRef}>
        {error ? (
          <div className="center-block">
            <p role="alert">PDF를 표시할 수 없어요.</p>
            <button type="button" className="btn btn-secondary" onClick={retry}>
              다시 불러오기
            </button>
          </div>
        ) : (
          <div className="pdf-page">
            <canvas ref={canvasRef} aria-label={`원본 ${safePage}쪽`} role="img" />
            {box && (
              <div
                ref={highlightRef}
                className="pdf-highlight"
                style={{
                  left: box.x0 * scale - 4,
                  top: box.top * scale - 3,
                  width: (box.x1 - box.x0) * scale + 8,
                  height: (box.bottom - box.top) * scale + 6,
                }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
