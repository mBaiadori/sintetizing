import * as RadixDialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { useViewportMode } from '../../hooks/useViewportMode.js';
import { cn } from '../../utils/cn.js';
import { MaterialIcon } from '../MaterialIcon.js';

export type DialogLayoutMode = 'modal' | 'sheet' | 'adaptive';

function hasNestedSimilarityModalOpen(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.querySelector('[data-similarity-modal="true"]') !== null
  );
}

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
    <RadixDialog.Root open={open} onOpenChange={onOpenChange} modal={!isSheet}>
      <RadixDialog.Portal>
        {isSheet ? (
          <div
            aria-hidden="true"
            onClick={() => onOpenChange(false)}
            className="sheet-backdrop-fade fixed inset-x-0 top-0 z-30 bottom-[calc(var(--gov-bottom-nav-height)+env(safe-area-inset-bottom,0px))] backdrop-blur-[2px]"
          />
        ) : (
          <RadixDialog.Overlay className="fixed inset-0 z-80 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]" />
        )}
        <RadixDialog.Content
          onOpenAutoFocus={(e) => {
            if (isSheet) e.preventDefault();
          }}
          onEscapeKeyDown={(e) => {
            if (hasNestedSimilarityModalOpen()) {
              e.preventDefault();
            }
          }}
          onPointerDownOutside={(e) => {
            if (hasNestedSimilarityModalOpen()) {
              e.preventDefault();
            }
          }}
          onFocusOutside={(e) => {
            if (hasNestedSimilarityModalOpen()) {
              e.preventDefault();
            }
          }}
          onInteractOutside={(e) => {
            if (hasNestedSimilarityModalOpen()) {
              e.preventDefault();
            }
          }}
          className={cn(
            'fixed flex flex-col bg-surface-paper text-on-surface outline-none',
            isSheet
              ? 'sheet-slide-up z-31 inset-x-0 bottom-[calc(var(--gov-bottom-nav-height)+env(safe-area-inset-bottom,0px))] max-h-[calc(88dvh-var(--gov-bottom-nav-height)-env(safe-area-inset-bottom,0px))] w-full rounded-t-2xl border-t border-outline-variant p-4 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]'
              : 'z-81 left-1/2 top-1/2 max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-lg)] border border-outline-variant p-5 shadow-2',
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
