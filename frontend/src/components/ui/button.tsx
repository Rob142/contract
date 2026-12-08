import { type ButtonHTMLAttributes, forwardRef } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'fh-btn-motion inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cb-text)] disabled:pointer-events-none disabled:opacity-50 cursor-pointer no-underline',
  {
    variants: {
      variant: {
        primary:
          'bg-[var(--cb-pill)] text-[var(--cb-on-pill)]',
        secondary:
          'bg-[var(--cb-glass-2)] text-[var(--cb-text)] shadow-[inset_0_0_0_1px_var(--cb-line-2)]',
        ghost:
          'bg-transparent text-[var(--cb-muted)]',
        destructive:
          'fh-btn-danger-trace bg-[var(--cb-down-soft)] text-[var(--cb-down)]',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-[38px] px-4 text-[13px]',
        lg: 'h-10 px-5 text-sm',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
)

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
)
Button.displayName = 'Button'
