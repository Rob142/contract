import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CB_EXPO, useDocumentTheme } from './ui/corbel-charts'

export type LightboxImage = {
  src: string
  title: string
  caption?: string
  downloadUrl?: string
}

export function isImagePath(value: string | null | undefined) {
  return /\.(png|jpe?g|webp|gif|svg)$/i.test(value?.split(/[?#]/, 1)[0] ?? '')
}

const controlClass = 'inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--cb-line-2)] bg-[var(--cb-glass-3)] text-[var(--cb-text)] hover:bg-[var(--cb-primary-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cb-text)]'

export function ImageLightbox({
  images,
  initialIndex = 0,
  onClose,
}: {
  images: readonly LightboxImage[]
  initialIndex?: number
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const pointerStartedOnBackdrop = useRef(false)
  const reducedMotion = useReducedMotion()
  const theme = useDocumentTheme()
  const [visible, setVisible] = useState(true)
  const [index, setIndex] = useState(initialIndex)
  const image = images[index]
  const hasImage = Boolean(image)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog || !hasImage) return
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [hasImage])

  if (!image || typeof document === 'undefined') return null
  const multiple = images.length > 1
  const close = () => {
    if (reducedMotion) onClose()
    else setVisible(false)
  }
  const move = (offset: number) => setIndex((current) => (current + offset + images.length) % images.length)
  const transition = { duration: reducedMotion ? 0 : 0.22, ease: CB_EXPO }
  const caption = image.caption?.trim()

  return createPortal(
    <AnimatePresence onExitComplete={onClose}>
      {visible && (
        <dialog
          key="lightbox"
          ref={ref}
          data-shadcn=""
          data-theme={theme}
          data-palette="mono"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="cb cb-embedded fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 backdrop:bg-transparent open:grid open:place-items-center"
          onCancel={(event) => {
            event.preventDefault()
            event.stopPropagation()
            close()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              close()
            } else if (multiple && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
              event.preventDefault()
              event.stopPropagation()
              move(event.key === 'ArrowLeft' ? -1 : 1)
            }
          }}
          onPointerDown={(event) => {
            pointerStartedOnBackdrop.current = event.target === event.currentTarget
          }}
          onClick={(event) => {
            if (pointerStartedOnBackdrop.current && event.target === event.currentTarget) {
              event.stopPropagation()
              close()
            }
            pointerStartedOnBackdrop.current = false
          }}
        >
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-black/40 backdrop-blur-sm"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={transition}
          />
          <motion.div
            className="relative grid h-[calc(100dvh-1.5rem)] max-h-[54rem] w-[calc(100%-1.5rem)] max-w-6xl grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] overflow-hidden rounded-[24px] border border-[var(--cb-line-2)] bg-[var(--cb-glass-3)] text-[var(--cb-text)] shadow-[0_24px_60px_rgba(0,0,0,0.22)] sm:h-[calc(100dvh-4rem)] sm:w-[calc(100%-4rem)] md:grid-cols-[minmax(0,1fr)_300px] md:grid-rows-[minmax(0,1fr)]"
            initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={transition}
          >
            <div className="row-start-2 flex min-w-0 max-h-[55dvh] flex-col gap-3 overflow-auto border-t border-[var(--cb-line)] p-4 md:col-start-2 md:row-start-1 md:max-h-none md:gap-5 md:border-t-0 md:border-l md:p-5">
              <header className="flex shrink-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs text-[var(--cb-muted)] tabular-nums" aria-live="polite" aria-atomic="true">
                    {index + 1} / {images.length}
                  </span>
                  <h2 id={titleId} className="m-0 mt-1 truncate text-base font-semibold" title={image.title}>{image.title}</h2>
                </div>
                <button type="button" className={`${controlClass} size-11 p-0`} aria-label="닫기" onClick={close}>
                  <X size={20} aria-hidden="true" />
                </button>
              </header>

              {caption && (
                <motion.div
                  key={index}
                  className="shrink-0 rounded-[16px] border border-[var(--cb-line)] bg-[var(--cb-surface-2)] px-3.5 py-3"
                  initial={reducedMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={transition}
                >
                  <p className="m-0 max-h-[28dvh] overflow-auto text-[13.5px] leading-relaxed whitespace-pre-wrap text-[var(--cb-muted)] [overflow-wrap:anywhere]">
                    {caption}
                  </p>
                </motion.div>
              )}

              {image.downloadUrl && (
                <footer className="mt-auto shrink-0">
                  <a
                    className={`${controlClass} gap-2 px-4 text-sm font-medium no-underline`}
                    href={image.downloadUrl}
                    download
                    target={/^(?:https?:)?\/\//i.test(image.downloadUrl) ? '_blank' : undefined}
                    rel="noopener noreferrer"
                    aria-label="사진 다운로드"
                    title="사진 다운로드"
                  >
                    <Download size={18} aria-hidden="true" />
                    사진 저장
                  </a>
                </footer>
              )}
            </div>

            <div className="relative col-start-1 row-start-1 grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] bg-[var(--cb-well)] p-6 sm:p-10">
              <AnimatePresence initial={false} mode={reducedMotion ? 'sync' : 'wait'}>
                <motion.div
                  key={index}
                  className="grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center"
                  initial={reducedMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={reducedMotion ? undefined : { opacity: 0 }}
                  transition={transition}
                >
                  <LightboxPhoto image={image} />
                </motion.div>
              </AnimatePresence>
              {multiple && (
                <>
                  <button type="button" className={`${controlClass} absolute left-3 top-1/2 size-11 -translate-y-1/2 p-0`} aria-label="이전 사진" onClick={() => move(-1)}>
                    <ChevronLeft size={20} aria-hidden="true" />
                  </button>
                  <button type="button" className={`${controlClass} absolute right-3 top-1/2 size-11 -translate-y-1/2 p-0`} aria-label="다음 사진" onClick={() => move(1)}>
                    <ChevronRight size={20} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </dialog>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function LightboxPhoto({ image }: { image: LightboxImage }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  return (
    <>
      {status !== 'error' && (
        <img
          src={image.src}
          alt={image.title}
          referrerPolicy="no-referrer"
          className="block max-h-full max-w-full rounded-2xl object-contain data-[ready=true]:shadow-[0_10px_28px_rgba(0,0,0,0.12)]"
          data-ready={status === 'ready'}
          onLoad={() => setStatus('ready')}
          onError={() => setStatus('error')}
        />
      )}
      {status === 'loading' && <p className="absolute text-sm text-[var(--cb-muted)]" role="status">사진을 불러오는 중이에요.</p>}
      {status === 'error' && <p className="text-sm text-[var(--cb-muted)]" role="status">사진을 불러오지 못했어요.</p>}
    </>
  )
}

export function AttachmentPhotoLink({
  attachment,
  caption,
  fileUrl,
  previewUrl = fileUrl,
  thumbnail = false,
  className = 'cs-link underline',
  children,
}: {
  attachment: {
    title: string
    url?: string | null
    has_file?: boolean
    mime_type?: string | null
    content_type?: string | null
    filename?: string | null
    file_name?: string | null
    original_name?: string | null
  }
  caption?: string | null
  fileUrl: string
  previewUrl?: string
  thumbnail?: boolean
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const { url, title, has_file, mime_type, content_type, filename, file_name, original_name } = attachment
  const photo = [mime_type, content_type].some((type) => type?.toLowerCase().startsWith('image/'))
    || [url, file_name ?? filename ?? original_name ?? title].some(isImagePath)
  if (!photo || (!url && !has_file)) return children

  const src = url ?? previewUrl
  return (
    <>
      <button
        type="button"
        aria-label={`${title} 사진 보기`}
        className={`${className} max-w-full cursor-zoom-in border-0 bg-transparent p-0 text-left`}
        onClick={() => setOpen(true)}
      >
        {title}
        {thumbnail && (
          <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="mt-2 block max-h-[280px] max-w-full rounded-lg" />
        )}
      </button>
      {open && (
        <ImageLightbox
          images={[{ src, title, caption: caption ?? undefined, downloadUrl: url ?? fileUrl }]}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
