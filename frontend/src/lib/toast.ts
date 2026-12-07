export type ToastTone = 'ok' | 'warning' | 'info'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface AppToastEvent {
  text: string
  tone: ToastTone
  description?: string
  link?: string
  linkLabel?: string
  action?: ToastAction
}

type Listener = (event: AppToastEvent) => void

const listeners = new Set<Listener>()

export function showToast(
  text: string,
  options: {
    tone?: ToastTone
    description?: string
    link?: string
    linkLabel?: string
    action?: ToastAction
  } = {},
) {
  const event: AppToastEvent = {
    text,
    tone: options.tone ?? 'ok',
    description: options.description,
    link: options.link,
    linkLabel: options.linkLabel,
    action: options.action,
  }
  for (const fn of listeners) fn(event)
}

export function onAppToast(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
