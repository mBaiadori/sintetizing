import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '../../utils/cn.js';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium leading-tight whitespace-nowrap',
  {
    variants: {
      variant: {
        neutral: 'bg-surface-container text-on-surface-variant',
        primary: 'bg-primary-container text-on-primary-container',
        consensus: 'bg-consensus-container text-on-consensus-container',
        warning: 'bg-warning-container text-on-warning-container',
        danger: 'bg-removal-container text-on-removal-container',
        outline: 'border border-outline-variant bg-surface-paper text-on-surface-variant',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export type BadgeVariantProps = VariantProps<typeof badgeVariants>;

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  readonly variant?: NonNullable<BadgeVariantProps['variant']> | undefined;
}

/** Selo/chip informativo semântico para status, contagem e categorias. */
export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
