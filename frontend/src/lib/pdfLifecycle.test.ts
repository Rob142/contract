import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  isRenderCancelledError,
  mountPdfDocument,
  startPdfPageRender,
  type PdfDocumentLike,
  type PdfLoadingTaskLike,
  type PdfRenderTaskLike,
} from './pdfLifecycle'

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flushAsync(): Promise<void> {
  await Promise.resolve()
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

function makeCancelledError(): Error {
  const err = new Error('Rendering cancelled')
  err.name = 'RenderingCancelledException'
  return err
}

describe('pdfLifecycle', () => {
  let unhandledRejections: unknown[] = []
  const onUnhandled = (reason: unknown) => {
    unhandledRejections.push(reason)
  }

  beforeEach(() => {
    unhandledRejections = []
    process.on('unhandledRejection', onUnhandled)
  })

  afterEach(() => {
    process.off('unhandledRejection', onUnhandled)
  })

  it('defers destroy when unmounted before task.promise resolves, then destroys doc without calling onLoad', async () => {
    const taskDeferred = createDeferred<PdfDocumentLike>()
    let taskDestroyCalls = 0
    let docDestroyCalls = 0
    let onLoadCalls = 0
    let onErrorCalls = 0

    const task: PdfLoadingTaskLike = {
      promise: taskDeferred.promise,
      destroy: async () => {
        taskDestroyCalls += 1
      },
    }
    const doc: PdfDocumentLike = {
      destroy: async () => {
        docDestroyCalls += 1
      },
    }

    const cleanup = mountPdfDocument(task, {
      onLoad: () => {
        onLoadCalls += 1
      },
      onError: () => {
        onErrorCalls += 1
      },
    })

    // Unmount mid-load (StrictMode / tab switch before task.promise settles)
    cleanup()
    expect(taskDestroyCalls).toBe(0)
    expect(docDestroyCalls).toBe(0)

    taskDeferred.resolve(doc)
    await flushAsync()

    expect(onLoadCalls).toBe(0)
    expect(onErrorCalls).toBe(0)
    expect(docDestroyCalls).toBe(1)
    expect(taskDestroyCalls).toBe(0)
    expect(unhandledRejections).toEqual([])
  })

  it('swallows rejections when unmounted before task.promise rejects', async () => {
    const taskDeferred = createDeferred<PdfDocumentLike>()
    let taskDestroyCalls = 0
    let onErrorCalls = 0

    const task: PdfLoadingTaskLike = {
      promise: taskDeferred.promise,
      destroy: async () => {
        taskDestroyCalls += 1
        throw new Error('Worker was terminated')
      },
    }

    const cleanup = mountPdfDocument(task, {
      onLoad: () => undefined,
      onError: () => {
        onErrorCalls += 1
      },
    })

    cleanup()
    expect(taskDestroyCalls).toBe(0)

    taskDeferred.reject(new Error('Worker was terminated.'))
    await flushAsync()

    expect(onErrorCalls).toBe(0)
    expect(taskDestroyCalls).toBe(1)
    expect(unhandledRejections).toEqual([])
  })

  it('cancels active renderTask and awaits its settlement before calling task.destroy()', async () => {
    const taskDeferred = createDeferred<PdfDocumentLike>()
    const renderDeferred = createDeferred<void>()
    const events: string[] = []

    const task: PdfLoadingTaskLike = {
      promise: taskDeferred.promise,
      destroy: async () => {
        events.push('task.destroy')
      },
    }
    const doc: PdfDocumentLike = {
      destroy: async () => {
        events.push('doc.destroy')
      },
    }
    const renderTask: PdfRenderTaskLike = {
      promise: renderDeferred.promise,
      cancel: () => {
        events.push('render.cancel')
      },
    }

    const activeRenders = new Set<PdfRenderTaskLike>([renderTask])

    const cleanup = mountPdfDocument(task, {
      onLoad: () => {
        events.push('onLoad')
      },
      onError: () => {
        events.push('onError')
      },
      getActiveRenders: () => activeRenders,
    })

    taskDeferred.resolve(doc)
    await flushAsync()
    expect(events).toEqual(['onLoad'])

    cleanup()
    await flushAsync()
    // Render cancelled, but task.destroy() MUST wait until renderTask.promise settles
    expect(events).toEqual(['onLoad', 'render.cancel'])

    renderDeferred.reject(makeCancelledError())
    await flushAsync()

    expect(events).toEqual(['onLoad', 'render.cancel', 'task.destroy'])
    expect(unhandledRejections).toEqual([])
  })

  it('swallows Worker was terminated rejections from task.destroy() and doc.destroy()', async () => {
    // Case A: doc.destroy() rejects when unmounted mid-load
    const midLoadDeferred = createDeferred<PdfDocumentLike>()
    const midLoadCleanup = mountPdfDocument(
      {
        promise: midLoadDeferred.promise,
        destroy: async () => {
          throw new Error('Worker was terminated')
        },
      },
      { onLoad: () => undefined, onError: () => undefined },
    )
    midLoadCleanup()
    midLoadDeferred.resolve({
      destroy: async () => {
        throw new Error('Worker was terminated')
      },
    })
    await flushAsync()

    // Case B: task.destroy() rejects after load
    const loadedDeferred = createDeferred<PdfDocumentLike>()
    const loadedCleanup = mountPdfDocument(
      {
        promise: loadedDeferred.promise,
        destroy: async () => {
          throw new Error('Worker was terminated')
        },
      },
      { onLoad: () => undefined, onError: () => undefined },
    )
    loadedDeferred.resolve({ destroy: async () => undefined })
    await flushAsync()
    loadedCleanup()
    await flushAsync()

    expect(unhandledRejections).toEqual([])
  })

  describe('startPdfPageRender', () => {
    it('ignores Transport destroyed / Worker was terminated errors from getPage() after cleanup', async () => {
      const pageDeferred = createDeferred<{ id: number }>()
      let renderInvoked = false
      let onErrorCalls = 0

      const cleanup = startPdfPageRender(
        () => pageDeferred.promise,
        () => {
          renderInvoked = true
          return null
        },
        {
          onError: () => {
            onErrorCalls += 1
          },
        },
      )

      cleanup()
      pageDeferred.reject(new Error('Transport destroyed'))
      await flushAsync()

      expect(renderInvoked).toBe(false)
      expect(onErrorCalls).toBe(0)
      expect(unhandledRejections).toEqual([])
    })

    it('ignores RenderingCancelledException even before cleanup is marked', async () => {
      const pageDeferred = createDeferred<{ id: number }>()
      const renderDeferred = createDeferred<void>()
      let onErrorCalls = 0
      let settledCount = 0

      startPdfPageRender(
        () => pageDeferred.promise,
        () => ({
          promise: renderDeferred.promise,
          cancel: () => undefined,
        }),
        {
          onRenderSettled: () => {
            settledCount += 1
          },
          onError: () => {
            onErrorCalls += 1
          },
        },
      )

      pageDeferred.resolve({ id: 1 })
      await flushAsync()
      renderDeferred.reject(makeCancelledError())
      await flushAsync()

      expect(settledCount).toBe(1)
      expect(onErrorCalls).toBe(0)
      expect(isRenderCancelledError({ name: 'RenderingCancelledException' })).toBe(true)
      expect(isRenderCancelledError(new Error('Other'))).toBe(false)
      expect(unhandledRejections).toEqual([])
    })

    it('calls onError on genuine getPage() or renderTask failure while mounted', async () => {
      const getPageErrors: unknown[] = []
      const failingPageDeferred = createDeferred<{ id: number }>()

      startPdfPageRender(
        () => failingPageDeferred.promise,
        () => null,
        {
          onError: (err) => getPageErrors.push(err),
        },
      )

      failingPageDeferred.reject(new Error('Corrupt page'))
      await flushAsync()
      expect(getPageErrors).toHaveLength(1)

      const renderErrors: unknown[] = []
      const okPageDeferred = createDeferred<{ id: number }>()
      const failingRenderDeferred = createDeferred<void>()

      startPdfPageRender(
        () => okPageDeferred.promise,
        () => ({
          promise: failingRenderDeferred.promise,
          cancel: () => undefined,
        }),
        {
          onError: (err) => renderErrors.push(err),
        },
      )

      okPageDeferred.resolve({ id: 1 })
      await flushAsync()
      failingRenderDeferred.reject(new Error('Canvas failure'))
      await flushAsync()

      expect(renderErrors).toHaveLength(1)
      expect(unhandledRejections).toEqual([])
    })

    it('does not invoke renderPage when cleanup runs before getPage() resolves (rapid page/zoom change)', async () => {
      const pageDeferred = createDeferred<{ id: number }>()
      let renderCalled = false

      const cleanup = startPdfPageRender(
        () => pageDeferred.promise,
        () => {
          renderCalled = true
          return null
        },
      )

      cleanup()
      pageDeferred.resolve({ id: 2 })
      await flushAsync()

      expect(renderCalled).toBe(false)
      expect(unhandledRejections).toEqual([])
    })
  })

  it('tracks multiple unsettled render tasks across rapid page change + unmount overlap', async () => {
    const taskDeferred = createDeferred<PdfDocumentLike>()
    const activeRenders = new Set<PdfRenderTaskLike>()
    const events: string[] = []

    const task: PdfLoadingTaskLike = {
      promise: taskDeferred.promise,
      destroy: async () => {
        events.push('task.destroy')
      },
    }
    const doc: PdfDocumentLike = {
      destroy: async () => {
        events.push('doc.destroy')
      },
    }

    const unmountDoc = mountPdfDocument(task, {
      onLoad: () => events.push('doc.loaded'),
      onError: () => events.push('doc.error'),
      getActiveRenders: () => activeRenders,
    })

    taskDeferred.resolve(doc)
    await flushAsync()

    // Start page 1 render
    const page1Deferred = createDeferred<{ p: number }>()
    const render1Deferred = createDeferred<void>()
    const render1: PdfRenderTaskLike = {
      promise: render1Deferred.promise,
      cancel: () => events.push('render1.cancel'),
    }
    const cleanupPage1 = startPdfPageRender(
      () => page1Deferred.promise,
      () => render1,
      {
        onRenderStart: (rt) => activeRenders.add(rt),
        onRenderSettled: (rt) => {
          activeRenders.delete(rt)
          events.push('render1.settled')
        },
        onError: () => events.push('render1.error'),
      },
    )
    page1Deferred.resolve({ p: 1 })
    await flushAsync()
    expect(activeRenders.size).toBe(1)

    // Rapid page change to page 2: cleanupPage1 cancels render1, but render1 has NOT settled yet
    cleanupPage1()
    expect(activeRenders.has(render1)).toBe(true)

    const page2Deferred = createDeferred<{ p: number }>()
    const render2Deferred = createDeferred<void>()
    const render2: PdfRenderTaskLike = {
      promise: render2Deferred.promise,
      cancel: () => events.push('render2.cancel'),
    }
    startPdfPageRender(
      () => page2Deferred.promise,
      () => render2,
      {
        onRenderStart: (rt) => activeRenders.add(rt),
        onRenderSettled: (rt) => {
          activeRenders.delete(rt)
          events.push('render2.settled')
        },
        onError: () => events.push('render2.error'),
      },
    )
    page2Deferred.resolve({ p: 2 })
    await flushAsync()
    expect(activeRenders.size).toBe(2)

    // Unmount immediately while BOTH render1 (already cancelled) and render2 are still unsettled!
    unmountDoc()
    await flushAsync()
    expect(events).not.toContain('task.destroy')
    expect(events).toContain('render1.cancel')
    expect(events).toContain('render2.cancel')

    // Settle render1 only -> task.destroy MUST still wait for render2
    render1Deferred.reject(makeCancelledError())
    await flushAsync()
    expect(activeRenders.size).toBe(1)
    expect(events).not.toContain('task.destroy')

    // Now settle render2 -> task.destroy runs, Set is empty
    render2Deferred.reject(makeCancelledError())
    await flushAsync()
    expect(activeRenders.size).toBe(0)
    expect(events).toContain('task.destroy')
    expect(events).not.toContain('render1.error')
    expect(events).not.toContain('render2.error')
    expect(unhandledRejections).toEqual([])
  })
})
