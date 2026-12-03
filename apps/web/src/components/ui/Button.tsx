import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../../utils/cn.js';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 font-medium transition-colors cursor-pointer select-none focus-visible:outline-3 focus-visible:outline-primary focus-visible:outline-offset-2 disabled:opacity-50 disabled:pointer-events-none',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-on-primary hover:opacity-92 active:opacity-85',
        outlined:
          'border border-outline-variant bg-surface-paper text-on-surface hover:bg-surface-container',
        ghost:
          'bg-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
        danger:
          'bg-removal-container text-on-removal-container border border-removal/25 hover:opacity-90',
        consensus:
          'bg-consensus-container text-on-consensus-container border border-consensus/25 hover:opacity-90',
      },
      size: {
        md: 'min-h-10 px-4 py-2 text-sm rounded-[var(--radius-sm)]',
        sm: 'min-h-9 px-3 py-1.5 text-[0.8125rem] rounded-[var(--radius-sm)]',
        icon: 'min-h-10 min-w-10 p-2 rounded-[var(--radius-sm)]',
        'icon-xs': 'min-h-7 min-w-7 p-1 rounded-[var(--radius-sm)]',
      },
    },
    defaultVariants: {
      variant: 'outlined',
      size: 'md',
    },
  },
);

export type ButtonVariantProps = VariantProps<typeof buttonVariants>;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: NonNullable<ButtonVariantProps['variant']> | undefined;
  readonly size?: NonNullable<ButtonVariantProps['size']> | undefined;
}

/** Botão base do Design System conectado aos tokens semânticos. */
export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}
