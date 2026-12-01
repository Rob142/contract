export interface PdfRenderTaskLike {
  promise: Promise<unknown>
  cancel: () => void
}

export interface PdfDocumentLike {
  destroy: () => Promise<void>
}

export interface PdfLoadingTaskLike<TDoc extends PdfDocumentLike = PdfDocumentLike> {
  promise: Promise<TDoc>
  destroy: () => Promise<void>
}

function safeDestroy(target: { destroy: () => Promise<void> }): void {
  try {
    void target.destroy().catch(() => undefined)
  } catch {
    // ignore synchronous destroy errors
  }
}

function safeCancel(renderTask: PdfRenderTaskLike): void {
  try {
    renderTask.cancel()
  } catch {
    // ignore synchronous cancel errors
  }
}

export function isRenderCancelledError(err: unknown): boolean {
  if (err instanceof Error && err.name === 'RenderingCancelledException') return true
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'RenderingCancelledException'
  )
}

export function mountPdfDocument<TDoc extends PdfDocumentLike>(
  task: PdfLoadingTaskLike<TDoc>,
  handlers: {
    onLoad: (doc: TDoc) => void
    onError: () => void
    getActiveRenders?: () => Iterable<PdfRenderTaskLike>
  },
): () => void {
  let cancelled = false
  let settled = false
  let destroyed = false

  const destroySafely = () => {
    if (destroyed) return
    destroyed = true

    const activeRenders = Array.from(handlers.getActiveRenders?.() ?? [])
    if (activeRenders.length > 0) {
      for (const renderTask of activeRenders) {
        safeCancel(renderTask)
      }
      void Promise.allSettled(activeRenders.map((rt) => Promise.resolve(rt.promise))).finally(() => {
        safeDestroy(task)
      })
    } else {
      safeDestroy(task)
    }
  }

  task.promise.then(
    (doc) => {
      settled = true
      if (cancelled) {
        destroyed = true
        safeDestroy(doc)
        return
      }
      handlers.onLoad(doc)
    },
    () => {
      settled = true
      if (!cancelled) handlers.onError()
      destroySafely()
    },
  )

  return () => {
    cancelled = true
    if (settled) {
      destroySafely()
    }
  }
}

export function startPdfPageRender<TPage>(
  getPage: () => Promise<TPage>,
  renderPage: (page: TPage, isCancelled: () => boolean) => PdfRenderTaskLike | null,
  handlers: {
    onRenderStart?: (renderTask: PdfRenderTaskLike) => void
    onRenderSettled?: (renderTask: PdfRenderTaskLike) => void
    onError?: (err: unknown) => void
  } = {},
): () => void {
  let cancelled = false
  let renderTask: PdfRenderTaskLike | null = null

  void (async () => {
    try {
      const page = await getPage()
      if (cancelled) return
      const nextTask = renderPage(page, () => cancelled)
      if (!nextTask) return
      renderTask = nextTask
      handlers.onRenderStart?.(nextTask)
      await nextTask.promise
    } catch (err) {
      if (!cancelled && !isRenderCancelledError(err)) {
        handlers.onError?.(err)
      }
    } finally {
      if (renderTask) {
        handlers.onRenderSettled?.(renderTask)
      }
    }
  })()

  return () => {
    cancelled = true
    if (renderTask) {
      safeCancel(renderTask)
    }
  }
}
