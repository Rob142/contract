import { type HTMLAttributes } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

export const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold leading-5',
  {
    variants: {
      tone: {
        neutral: 'bg-[var(--cb-well)] text-[var(--cb-muted)]',
        ink: 'bg-[var(--cb-pill)] text-[var(--cb-on-pill)]',
        good: 'bg-[var(--cb-up-soft)] text-[var(--cb-up)]',
        warn: 'bg-[var(--cb-warn-soft)] text-[var(--cb-warn)]',
        danger: 'bg-[var(--cb-down-soft)] text-[var(--cb-down)]',
      },
    },
    defaultVariants: {
      tone: 'neutral',
    },
  },
)

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />
}
