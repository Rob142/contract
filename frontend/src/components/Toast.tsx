import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { Toaster, toast } from 'sonner'

import { onContractDone, type ContractDoneEvent } from '../lib/contractEvents'
import { onAppToast, type ToastTone } from '../lib/toast'

const EVENT_TEXT: Record<
  ContractDoneEvent['kind'],
  { text: (title: string) => string; link: (id: string) => string; tone: ToastTone }
> = {
  extracted: {
    text: (t) => `'${t}' 텍스트 추출이 끝났어요. 조건을 확인해 주세요.`,
    link: (id) => `/contracts/${id}`,
    tone: 'ok',
  },
  analyzed: {
    text: (t) => `'${t}' 분석이 끝났어요. 결과를 확인해 보세요.`,
    link: (id) => `/contracts/${id}`,
    tone: 'ok',
  },
  failed: {
    text: (t) => `'${t}' 텍스트 추출에 실패했어요.`,
    link: (id) => `/contracts/${id}`,
    tone: 'warning',
  },
  analyze_failed: {
    text: (t) => `'${t}' 분석을 마치지 못했어요.`,
    link: (id) => `/contracts/${id}`,
    tone: 'warning',
  },
}

function readTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light'
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

/** 앱 전역 알림 토스트 (Sonner 기반 · 실행 취소 및 페이지 이동 액션 지원) */
export function ContractToast() {
  const navigate = useNavigate()
  const [theme, setTheme] = useState<'light' | 'dark'>(readTheme)

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(() => setTheme(readTheme()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const emit = (
      tone: ToastTone,
      text: string,
      opts: {
        description?: string
        duration?: number
        action?: { label: string; onClick: () => void }
      },
    ) => {
      const fn = tone === 'warning' ? toast.warning : tone === 'info' ? toast.info : toast.success
      fn(text, {
        id: `${tone}:${text}:${opts.description ?? ''}`,
        description: opts.description,
        duration: opts.duration ?? 3000,
        action: opts.action,
      })
    }

    const offContract = onContractDone((event) => {
      const spec = EVENT_TEXT[event.kind]
      emit(spec.tone, spec.text(event.title), {
        duration: 5200,
        action: {
          label: '계약서 보기',
          onClick: () => navigate(spec.link(event.contractId)),
        },
      })
    })

    const offApp = onAppToast((event) => {
      const action = event.action
        ? event.action
        : event.link
          ? {
              label: (event.linkLabel ?? '바로가기').replace(/\s*→$/, ''),
              onClick: () => navigate(event.link!),
            }
          : undefined
      emit(event.tone, event.text, {
        description: event.description,
        action,
      })
    })

    return () => {
      offContract()
      offApp()
    }
  }, [navigate])

  return (
    <Toaster
      theme={theme}
      position="bottom-center"
      className="fh-contract-toaster"
      offset={{ bottom: 'var(--fh-floating-bottom, 32px)' }}
      mobileOffset={{ bottom: 'var(--fh-floating-bottom, 16px)' }}
      visibleToasts={2}
      closeButton
      richColors
      toastOptions={{
        className: 'fh-sonner-toast',
      }}
    />
  )
}
