import * as RadixDialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { useDrawerHistory } from '../../hooks/useDrawerHistory.js';
import { useViewportMode } from '../../hooks/useViewportMode.js';
import { cn } from '../../utils/cn.js';
import { MaterialIcon } from '../MaterialIcon.js';

export interface DrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: ReactNode;
  readonly headerExtra?: ReactNode | undefined;
  readonly footer?: ReactNode | undefined;
  readonly children: ReactNode;
  readonly size?: 'md' | 'lg' | 'xl' | undefined;
  readonly className?: string | undefined;
  readonly bodyClassName?: string | undefined;
  readonly closeLabel?: string | undefined;
  readonly preventClose?: boolean | undefined;
}

const sizeMaxWidth: Record<NonNullable<DrawerProps['size']>, string> = {
  md: 'md:max-w-[520px]',
  lg: 'md:max-w-[740px]',
  xl: 'md:max-w-[920px]',
};

function hasNestedSimilarityModalOpen(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.querySelector('[data-similarity-modal="true"]') !== null
  );
}

/** Gaveta lateral no desktop e painel fullscreen/sheet no mobile sobre Radix Dialog. */
export function Drawer({
  open,
  onOpenChange,
  title,
  headerExtra,
  footer,
  children,
  size = 'lg',
  className,
  bodyClassName,
  closeLabel = 'Fechar painel',
  preventClose = false,
}: DrawerProps) {
  const viewportMode = useViewportMode();
  const isMobile = viewportMode === 'mobile';

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && preventClose) {
      return;
    }
    onOpenChange(nextOpen);
  };

  useDrawerHistory(open, () => handleOpenChange(false));

  return (
    <RadixDialog.Root open={open} onOpenChange={handleOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-80 bg-black/35 backdrop-blur-[1px]" />
        <RadixDialog.Content
          onEscapeKeyDown={(event) => {
            if (preventClose || hasNestedSimilarityModalOpen()) {
              event.preventDefault();
            }
          }}
          onPointerDownOutside={(event) => {
            if (preventClose || hasNestedSimilarityModalOpen()) {
              event.preventDefault();
            }
          }}
          onFocusOutside={(event) => {
            if (preventClose || hasNestedSimilarityModalOpen()) {
              event.preventDefault();
            }
          }}
          onInteractOutside={(event) => {
            if (preventClose || hasNestedSimilarityModalOpen()) {
              event.preventDefault();
            }
          }}
          className={cn(
            'fixed z-81 flex flex-col bg-surface-paper text-on-surface shadow-2 outline-none',
            isMobile
              ? 'inset-0 h-[100dvh] w-full'
              : cn(
                  'inset-y-0 right-0 h-[100dvh] w-full border-l border-outline-variant',
                  sizeMaxWidth[size],
                ),
            className,
          )}
        >
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle px-4 py-3 md:px-6">
            <RadixDialog.Title className="m-0 min-w-0 flex-1 truncate text-base font-semibold text-on-surface md:text-lg">
              {title}
            </RadixDialog.Title>
            <div className="flex shrink-0 items-center gap-1.5">
              {headerExtra}
              <RadixDialog.Close
                type="button"
                disabled={preventClose}
                aria-label={closeLabel}
                title={closeLabel}
                className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface disabled:opacity-45"
              >
                <MaterialIcon name="close" />
              </RadixDialog.Close>
            </div>
          </header>

          <div className={cn('min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6', bodyClassName)}>
            {children}
          </div>

          {footer && (
            <footer className="shrink-0 border-t border-border-subtle bg-surface-paper px-4 py-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] md:px-6">
              {footer}
            </footer>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
