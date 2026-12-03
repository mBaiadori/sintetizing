import * as RadixDialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { useViewportMode } from '../../hooks/useViewportMode.js';
import { cn } from '../../utils/cn.js';
import { MaterialIcon } from '../MaterialIcon.js';

export type DialogLayoutMode = 'modal' | 'sheet' | 'adaptive';

export interface DialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: ReactNode;
  readonly description?: ReactNode | undefined;
  readonly children: ReactNode;
  readonly mode?: DialogLayoutMode | undefined;
  readonly className?: string | undefined;
  readonly closeLabel?: string | undefined;
}

/** Diálogo acessível sobre Radix Primitives com suporte a modal desktop e bottom-sheet mobile. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  mode = 'adaptive',
  className,
  closeLabel = 'Fechar',
}: DialogProps) {
  const viewportMode = useViewportMode();
  const isSheet = mode === 'sheet' || (mode === 'adaptive' && viewportMode === 'mobile');

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          className={cn(
            'fixed inset-0 z-80 bg-black/35 backdrop-blur-[1px]',
            isSheet ? 'flex items-end justify-center' : 'flex items-center justify-center p-4',
          )}
        />
        <RadixDialog.Content
          className={cn(
            'fixed z-81 flex flex-col bg-surface-paper text-on-surface shadow-2 outline-none',
            isSheet
              ? 'inset-x-0 bottom-0 max-h-[88dvh] w-full rounded-t-2xl border-t border-outline-variant p-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))]'
              : 'left-1/2 top-1/2 max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-lg)] border border-outline-variant p-5',
            className,
          )}
        >
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <RadixDialog.Title className="m-0 text-lg font-semibold leading-snug text-on-surface">
                {title}
              </RadixDialog.Title>
              {description && (
                <RadixDialog.Description className="mt-1 text-sm text-on-surface-variant">
                  {description}
                </RadixDialog.Description>
              )}
            </div>
            <RadixDialog.Close
              type="button"
              aria-label={closeLabel}
              title={closeLabel}
              className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
            >
              <MaterialIcon name="close" />
            </RadixDialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
