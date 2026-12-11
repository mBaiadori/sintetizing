import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';
import { cn } from '../../utils/cn.js';

const controlBaseClasses =
  'w-full rounded-[var(--radius-sm)] border border-outline-variant bg-surface-paper px-3 py-2 text-[0.9375rem] text-on-surface transition-[border-color,box-shadow] placeholder:text-on-surface-variant/65 focus:border-primary focus:outline-none focus:ring-3 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-55';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  readonly monospace?: boolean | undefined;
  readonly rightAdornment?: ReactNode | undefined;
}

/** Campo de texto de linha única estilizado com os tokens semânticos. */
export function Input({ className, monospace = false, rightAdornment, ...props }: InputProps) {
  const hasAdornmentSlot = rightAdornment !== undefined;
  const inputEl = (
    <input
      className={cn(
        controlBaseClasses,
        'min-h-[42px]',
        monospace && 'font-mono text-[0.8125rem]',
        hasAdornmentSlot && rightAdornment !== null && 'pr-11',
        className,
      )}
      {...props}
    />
  );

  if (!hasAdornmentSlot) {
    return inputEl;
  }

  return (
    <div className="relative w-full">
      {inputEl}
      {rightAdornment !== null && (
        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
          {rightAdornment}
        </div>
      )}
    </div>
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  readonly monospace?: boolean | undefined;
  readonly tall?: boolean | undefined;
}

/** Área de texto multilinha estilizada com os tokens semânticos. */
export function Textarea({ className, monospace = false, tall = false, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn(
        controlBaseClasses,
        tall ? 'min-h-[160px]' : 'min-h-[88px]',
        'resize-y',
        monospace && 'font-mono text-[0.8125rem]',
        className,
      )}
      {...props}
    />
  );
}

export interface FieldProps {
  readonly label?: ReactNode | undefined;
  readonly htmlFor?: string | undefined;
  readonly hint?: ReactNode | undefined;
  readonly error?: ReactNode | undefined;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}

/** Grupo de campo de formulário com rótulo, controle, dica e erro opcional. */
export function Field({ label, htmlFor, hint, error, className, children }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label !== undefined && (
        <label htmlFor={htmlFor} className="text-[0.8125rem] font-medium text-on-surface-variant">
          {label}
        </label>
      )}
      {children}
      {hint !== undefined && <span className="text-xs text-on-surface-variant">{hint}</span>}
      {error !== undefined && error !== null && error !== '' && (
        <span className="text-xs font-medium text-removal" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
