import { useEffect, useRef, type ReactNode } from 'react'

interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  guardUnsaved?: boolean
}

/**
 * 입력하다 만 내용이 있으면 닫기 전에 한 번 묻는다. 닫아도 되면 true.
 * 사용: const close = () => { if (confirmDiscard(dirty)) onClose() }
 */
export function confirmDiscard(dirty: boolean): boolean {
  return !dirty || window.confirm('저장하지 않은 내용이 있어요. 창을 닫으면 입력한 내용이 사라져요. 닫을까요?')
}

/** 네이티브 <dialog> 모달: 포커스 가두기·Esc 닫기·배경 비활성화를 브라우저가 처리한다. */
export function Dialog({ open, onClose, title, children, footer, wide, guardUnsaved = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedOnBackdrop = useRef(false)
  const dirty = useRef(false)

  const requestClose = () => {
    if (ref.current?.querySelector('form[aria-busy="true"]')) return
    if (guardUnsaved && !confirmDiscard(dirty.current)) return
    onClose()
  }

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dirty.current = false
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className={wide ? 'dialog dialog-wide' : 'dialog'}
      aria-labelledby="dialog-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        requestClose()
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
      onInputCapture={() => { if (guardUnsaved) dirty.current = true }}
      onChangeCapture={() => { if (guardUnsaved) dirty.current = true }}
    >
      {open && (
        <div className="dialog-body">
          <div className="dialog-head">
            <h2 id="dialog-title">{title}</h2>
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
