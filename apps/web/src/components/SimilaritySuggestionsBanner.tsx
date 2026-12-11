import * as RadixDialog from '@radix-ui/react-dialog';
import { MaterialIcon } from './MaterialIcon.js';
import { Button } from './ui/index.js';

export interface SimilarityNotice {
  readonly tone: 'warning' | 'info';
  readonly title: string;
  readonly description: string;
  readonly actionLabel?: string | undefined;
  readonly onAction?: (() => void) | undefined;
}

export interface SimilaritySuggestionEntry {
  readonly id: string;
  readonly title: string;
  readonly meta: string;
  readonly percent: number;
  readonly badge?: string | undefined;
  readonly actionLabel: string;
  readonly onSelect: () => void;
}

export interface SimilarityInputAlertButtonProps {
  readonly tone?: 'warning' | 'info' | undefined;
  readonly ariaLabel: string;
  readonly title?: string | undefined;
  readonly onClick: () => void;
}

/**
 * Triângulo de alerta pulsante em tom quente exibido dentro do próprio campo de texto
 * quando há itens parecidos ou aviso de ramificação; ao clicar, abre o modal comparativo.
 */
export function SimilarityInputAlertButton({
  tone = 'warning',
  ariaLabel,
  title,
  onClick,
}: SimilarityInputAlertButtonProps) {
  const colorClasses =
    tone === 'info' ? 'text-[#d97706] hover:text-[#b45309]' : 'text-[#ea580c] hover:text-[#c2410c]';

  return (
    <button
      type="button"
      className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent transition-transform hover:scale-110 active:scale-95 ${colorClasses}`}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
      onClick={onClick}
    >
      <MaterialIcon name="warning" filled className="animate-pulse text-[21px]" />
    </button>
  );
}

export interface SimilarityDetailsModalProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly notice?: SimilarityNotice | null | undefined;
  readonly items: readonly SimilaritySuggestionEntry[];
  readonly continueLabel?: string | undefined;
}

/**
 * Modal aberto a partir do alerta no input, listando o que está idêntico ou parecido
 * para o usuário comparar ou ir direto ao item existente sem impedir a criação.
 */
export function SimilarityDetailsModal({
  open,
  onOpenChange,
  title,
  subtitle,
  notice = null,
  items,
  continueLabel = 'Continuar editando',
}: SimilarityDetailsModalProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange} modal>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          data-similarity-modal="true"
          className="fixed inset-0 z-[110] bg-black/40 backdrop-blur-[1px]"
        />
        <RadixDialog.Content
          data-similarity-modal="true"
          className="fixed left-1/2 top-1/2 z-[111] flex max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[var(--radius-lg)] border border-outline-variant bg-surface-paper p-5 text-on-surface shadow-2 outline-none"
        >
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <RadixDialog.Title className="m-0 text-lg font-semibold leading-snug text-on-surface">
                {title}
              </RadixDialog.Title>
              {subtitle && (
                <RadixDialog.Description className="mt-1 text-sm text-on-surface-variant">
                  {subtitle}
                </RadixDialog.Description>
              )}
            </div>
            <RadixDialog.Close
              type="button"
              aria-label="Fechar alerta de itens parecidos"
              title="Fechar"
              className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
            >
              <MaterialIcon name="close" />
            </RadixDialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="flex flex-col gap-3">
              {notice && (
                <div
                  className={`${notice.tone === 'info' ? 'banner banner--info' : 'banner banner--warning'} flex-col items-stretch gap-2`}
                  role="status"
                >
                  <div className="flex items-start gap-2">
                    <MaterialIcon
                      name={notice.tone === 'info' ? 'fork_right' : 'warning'}
                      className="mt-0.5 shrink-0 text-[18px]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-xs font-semibold">{notice.title}</p>
                      <p className="m-0 mt-0.5 text-xs opacity-90">{notice.description}</p>
                    </div>
                  </div>
                  {notice.actionLabel && notice.onAction && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        className="btn btn--outlined !min-h-[32px] !px-3 !text-xs"
                        onClick={notice.onAction}
                      >
                        <span>{notice.actionLabel}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {items.length > 0 && (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2.5 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-lowest p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-on-surface">
                            {item.title}
                          </span>
                          <span className="rounded-full bg-[#FEF3DC] px-2 py-0.5 text-[11px] font-semibold text-[#785300] gov-tabular">
                            {item.percent}% parecido
                          </span>
                          {item.badge && (
                            <span className="rounded-full bg-surface-container px-2 py-0.5 text-[11px] font-medium text-on-surface-variant">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        {item.meta && (
                          <p className="m-0 mt-1 text-xs text-on-surface-variant">{item.meta}</p>
                        )}
                      </div>
                      <Button variant="outlined" size="sm" onClick={item.onSelect}>
                        <span>{item.actionLabel}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-1 flex justify-end">
                <Button variant="primary" size="sm" onClick={() => onOpenChange(false)}>
                  <span>{continueLabel}</span>
                </Button>
              </div>
            </div>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
