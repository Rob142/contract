import { type HTMLAttributes, forwardRef } from 'react'

import { cn } from '@/lib/utils'

export const Card = forwardRef<HTMLElement, HTMLAttributes<HTMLElement>>(
  ({ className, ...props }, ref) => (
    <section
      ref={ref}
      className={cn(
        'relative min-w-0 rounded-[22px] bg-[var(--cb-glass)] p-5 shadow-[inset_0_0_0_1px_var(--cb-rim),var(--cb-shadow)] max-sm:p-4',
        className,
      )}
      {...props}
    />
  ),
)
Card.displayName = 'Card'

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('mb-4 flex flex-wrap items-center justify-between gap-2.5', className)}
      {...props}
    />
  )
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={cn('text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--cb-text)]', className)}
      {...props}
    />
  )
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('mt-1 text-xs text-[var(--cb-faint)]', className)} {...props} />
}
