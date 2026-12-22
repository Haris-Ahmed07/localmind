import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes, Ref } from 'react';
import { cn } from './cn.js';

export const buttonVariants = cva(
  'ux inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-medium transition-[background,color,box-shadow,transform,opacity] duration-150 ease-out-ux active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40',
  {
    variants: {
      variant: {
        primary: 'bg-accent font-semibold text-accent-fg hover:brightness-110',
        solid: 'bg-fg text-bg hover:opacity-90',
        secondary: 'bg-surface text-fg shadow-[inset_0_0_0_1px_var(--border-strong)] hover:bg-surface-2',
        ghost: 'text-muted hover:bg-surface-2 hover:text-fg data-[state=open]:bg-surface-2 data-[state=open]:text-fg',
        danger: 'text-danger hover:bg-danger-soft',
      },
      size: {
        sm: 'h-8 rounded-sm px-3 text-[13px] max-sm:h-11',
        md: 'h-10 rounded-sm px-4 text-sm max-sm:h-11',
        icon: 'size-9 rounded-sm max-sm:size-11',
        'icon-lg': 'size-11 rounded-sm',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

interface Props extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ className, variant, size, type = 'button', ...rest }: Props) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...rest} />;
}
