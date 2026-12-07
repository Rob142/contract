import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Maximize2, X } from 'lucide-react'

import type { PhotoSource } from '../api/sharing'

function formatKb(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null
  return `${Math.max(1, Math.round(bytes / 1024))}KB`
}

export function PhotoPreviewGallery({
  files,
  previewUrlOf,
  included,
  selectedLabels,
  selectable = false,
  onToggle,
}: {
  files: PhotoSource[]
  previewUrlOf: (sourceId: string) => string
  included: number | null
  selectedLabels: Set<string>
  selectable?: boolean
  onToggle?: (fullLabel: string) => void
}) {
  const [onlySelected, setOnlySelected] = useState(false)
  const [zoomIndex, setZoomIndex] = useState<number | null>(null)

  const previewFiles = useMemo(() => files.filter((f) => f.has_preview), [files])
  const textOnlyFiles = useMemo(() => files.filter((f) => !f.has_preview), [files])

  const orderById = useMemo(() => {
    const map = new Map<string, number>()
    let order = 0
    for (const f of files) {
      const fullLabel = `${f.source}/${f.filename}`
      if (selectedLabels.has(fullLabel)) {
        order += 1
        map.set(f.id, order)
      }
    }
    return map
  }, [files, selectedLabels])

  const visiblePreviews = useMemo(
    () => (onlySelected ? previewFiles.filter((f) => selectedLabels.has(`${f.source}/${f.filename}`)) : previewFiles),
    [onlySelected, previewFiles, selectedLabels],
  )

  const safeZoomIndex =
    zoomIndex !== null && previewFiles.length > 0 ? Math.min(zoomIndex, previewFiles.length - 1) : null
  const zoomed = safeZoomIndex !== null ? previewFiles[safeZoomIndex] : null

  useEffect(() => {
    if (safeZoomIndex === null || previewFiles.length === 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomIndex(null)
      else if (e.key === 'ArrowLeft') setZoomIndex((i) => (i === null ? null : (i - 1 + previewFiles.length) % previewFiles.length))
      else if (e.key === 'ArrowRight') setZoomIndex((i) => (i === null ? null : (i + 1) % previewFiles.length))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [safeZoomIndex, previewFiles.length])

  if (files.length === 0) return null

  return (
    <div className="stack-sm">
      {previewFiles.length > 0 && (
        <div className="stack-xs">
          <div className="card-head" style={{ margin: 0 }}>
            <span className="field-label" style={{ margin: 0 }}>
              미리보기 썸네일 ({previewFiles.length}장)
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-pressed={onlySelected}
              onClick={() => setOnlySelected((v) => !v)}
            >
              {onlySelected ? '전체 컷 보기' : '선택한 컷만 보기'}
            </button>
          </div>

          {visiblePreviews.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              선택한 미리보기 컷이 없어요.
            </p>
          ) : (
            <div className="photo-gallery-grid" role="group" aria-label="사진 미리보기 갤러리">
              {visiblePreviews.map((file) => {
                const fullLabel = `${file.source}/${file.filename}`
                const order = orderById.get(file.id) ?? 0
                const isPicked = order > 0
                const isOver = isPicked && included !== null && order > included
                const kb = formatKb(file.preview_size_bytes)
                const allIdx = previewFiles.findIndex((x) => x.id === file.id)
                return (
                  <div
                    key={file.id}
                    className={`photo-shot-card${isOver ? ' is-over' : isPicked ? ' is-picked' : ''}${selectable ? ' is-selectable' : ''}`}
                    role={selectable ? 'button' : undefined}
                    tabIndex={selectable ? 0 : undefined}
                    aria-pressed={selectable ? isPicked : undefined}
                    onClick={selectable && onToggle ? () => onToggle(fullLabel) : undefined}
                    onKeyDown={
                      selectable && onToggle
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              onToggle(fullLabel)
                            }
                          }
                        : undefined
                    }
                  >
                    <div className="photo-shot-thumb">
                      <img src={previewUrlOf(file.id)} alt={fullLabel} loading="lazy" />
                      <span className="photo-shot-check" aria-hidden="true">
                        {isPicked ? order : selectable ? '' : '·'}
                      </span>
                      <button
                        type="button"
                        className="photo-shot-zoom"
                        aria-label={`${file.filename} 크게 보기`}
                        onClick={(e) => {
                          e.stopPropagation()
                          setZoomIndex(allIdx >= 0 ? allIdx : 0)
                        }}
                      >
                        <Maximize2 size={12} strokeWidth={2.2} aria-hidden="true" />
                        <span>확대</span>
                      </button>
                      {isOver && included !== null && (
                        <span className="photo-shot-over-tag">초과 +{order - included}</span>
                      )}
                    </div>
                    <div className="photo-shot-meta">
                      <strong className="mono-num">{file.filename}</strong>
                      <span className="muted small">
                        {file.source}
                        {kb ? ` · ${kb}` : ''}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {textOnlyFiles.length > 0 && (
        <div className="stack-xs">
          {previewFiles.length > 0 && (
            <span className="field-label" style={{ margin: 0 }}>
              파일명만 등록된 원본 ({textOnlyFiles.length}개)
            </span>
          )}
          <div className="photo-chip-grid" role="group" aria-label="등록된 원본 파일명 칩 목록">
            {textOnlyFiles.map((file) => {
              const fullLabel = `${file.source}/${file.filename}`
              const order = orderById.get(file.id) ?? 0
              const isPicked = order > 0
              const isOver = isPicked && included !== null && order > included
              if (selectable && onToggle) {
                return (
                  <button
                    key={file.id}
                    type="button"
                    className={`photo-chip photo-chip-btn mono-num${isOver ? ' is-over' : isPicked ? ' is-picked' : ''}`}
                    aria-pressed={isPicked}
                    onClick={() => onToggle(fullLabel)}
                  >
                    <span>{isPicked ? '✓' : '+'}</span>
                    <span>{fullLabel}</span>
                  </button>
                )
              }
              return (
                <span
                  key={file.id}
                  className={`photo-chip mono-num${isOver ? ' is-over' : isPicked ? ' is-picked' : ''}`}
                >
                  <span>{isPicked ? '✓' : '·'}</span>
                  <span>{fullLabel}</span>
                </span>
              )
            })}
          </div>
        </div>
      )}

      {zoomed && safeZoomIndex !== null && (
        <div
          className="photo-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`${zoomed.filename} 크게 보기`}
          onClick={() => setZoomIndex(null)}
        >
          <div className="photo-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="photo-lightbox-media">
              <img src={previewUrlOf(zoomed.id)} alt={`${zoomed.source}/${zoomed.filename}`} />
            </div>
            <div className="photo-lightbox-bar">
              <div>
                <strong className="mono-num">
                  {zoomed.source}/{zoomed.filename}
                </strong>
                <p className="muted small" style={{ margin: 0 }}>
                  {safeZoomIndex + 1} / {previewFiles.length}
                  {formatKb(zoomed.preview_size_bytes) ? ` · ${formatKb(zoomed.preview_size_bytes)} 경량 미리보기` : ''}
                </p>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {previewFiles.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-label="이전 사진"
                      onClick={() =>
                        setZoomIndex((safeZoomIndex - 1 + previewFiles.length) % previewFiles.length)
                      }
                    >
                      <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
                      <span>이전</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-label="다음 사진"
                      onClick={() => setZoomIndex((safeZoomIndex + 1) % previewFiles.length)}
                    >
                      <span>다음</span>
                      <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </>
                )}
                {selectable && onToggle && (
                  <button
                    type="button"
                    className={
                      selectedLabels.has(`${zoomed.source}/${zoomed.filename}`)
                        ? 'btn btn-secondary btn-sm'
                        : 'btn btn-primary btn-sm'
                    }
                    onClick={() => onToggle(`${zoomed.source}/${zoomed.filename}`)}
                  >
                    <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                    <span>
                      {selectedLabels.has(`${zoomed.source}/${zoomed.filename}`) ? '선택 해제' : '이 컷 선택'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label="확대 창 닫기"
                  onClick={() => setZoomIndex(null)}
                >
                  <X size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
