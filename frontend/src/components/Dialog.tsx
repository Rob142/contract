import { useEffect, useId, useRef, type ReactNode } from 'react'

interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  variant?: 'modal' | 'drawer'
  guardUnsaved?: boolean
  busy?: boolean
}

const modalStack: HTMLDialogElement[] = []

/**
 * 입력하다 만 내용이 있으면 닫기 전에 한 번 묻는다. 닫아도 되면 true.
 * 사용: const close = () => { if (confirmDiscard(dirty)) onClose() }
 */
export function confirmDiscard(dirty: boolean): boolean {
  return !dirty || window.confirm('저장하지 않은 내용이 있어요. 창을 닫으면 입력한 내용이 사라져요. 닫을까요?')
}

/** 네이티브 <dialog> 모달/드로어: 포커스 가두기·Esc 닫기·배경 비활성화를 브라우저가 처리한다. */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  variant = 'modal',
  guardUnsaved = false,
  busy = false,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const pressedOnBackdrop = useRef(false)
  const dirty = useRef(false)

  const requestClose = () => {
    if (modalStack.at(-1) !== ref.current) return
    if (busy || ref.current?.querySelector('form[aria-busy="true"]')) return
    if (guardUnsaved && !confirmDiscard(dirty.current)) return
    onClose()
  }

  useEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    const opener = document.activeElement
    dirty.current = false
    if (!dialog.open) dialog.showModal()
    modalStack.push(dialog)
    return () => {
      const wasTop = modalStack.at(-1) === dialog
      modalStack.splice(modalStack.indexOf(dialog), 1)
      if (dialog.isConnected && dialog.open) dialog.close()
      if (wasTop && opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [open])

  const cls = [
    'dialog',
    wide ? 'dialog-wide' : '',
    variant === 'drawer' ? 'dialog-drawer' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <dialog
      ref={ref}
      className={cls}
      aria-labelledby={titleId}
      onClose={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget && !e.currentTarget.open && modalStack.includes(e.currentTarget)) onClose()
      }}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (e.target === e.currentTarget) requestClose()
      }}
      onPointerDown={(e) => {
        pressedOnBackdrop.current = e.target === ref.current
      }}
      onClick={(e) => {
        // 바깥(배경) 클릭으로 닫기. 누른 곳과 뗀 곳이 모두 배경일 때만 닫는다
        // (창 안에서 글자를 드래그하다 바깥에서 손을 떼도 닫히지 않게)
        const fromBackdrop = pressedOnBackdrop.current
        pressedOnBackdrop.current = false
        if (fromBackdrop && e.target === ref.current) requestClose()
      }}
      onInputCapture={(e) => {
        if (guardUnsaved && (e.target instanceof Element) && e.target.closest('dialog') === e.currentTarget) dirty.current = true
      }}
      onChangeCapture={(e) => {
        if (guardUnsaved && (e.target instanceof Element) && e.target.closest('dialog') === e.currentTarget) dirty.current = true
      }}
    >
      {open && (
        <div className="dialog-body">
          <div className="dialog-head">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="icon-button" aria-label="닫기" onClick={requestClose}>
              ×
            </button>
          </div>
          {children}
          {footer && <div className="dialog-foot">{footer}</div>}
        </div>
      )}
    </dialog>
  )
}

/** 삭제·취소·권한 해제 등 되돌리기 어려운 행동에 쓰는 정갈한 확인 다이얼로그 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = '확인',
  cancelLabel = '취소',
  danger = false,
  pending = false,
  confirmDisabled = false,
  error,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void | Promise<void>
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  pending?: boolean
  confirmDisabled?: boolean
  error?: ReactNode
}) {
  if (!open) return null
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={pending} onClick={onClose}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? 'btn btn-danger' : 'btn btn-primary'}
            disabled={pending || confirmDisabled}
            onClick={() => void onConfirm()}
          >
            {pending ? '처리 중…' : confirmLabel}
          </button>
        </>
      }
    >
      {message && <p className="confirm-dialog-message">{message}</p>}
      {error}
    </Dialog>
  )
}
