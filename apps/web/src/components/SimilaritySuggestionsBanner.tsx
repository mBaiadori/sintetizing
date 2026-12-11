import { MaterialIcon } from './MaterialIcon.js';
import { Button, Dialog } from './ui/index.js';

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
  readonly count: number;
  readonly tone?: 'warning' | 'info' | undefined;
  readonly ariaLabel: string;
  readonly title?: string | undefined;
  readonly onClick: () => void;
}

/**
 * Ícone chamativo exibido dentro do próprio campo de texto quando há itens parecidos
 * ou alertas de ramificação; ao clicar, abre o modal de comparação.
 */
export function SimilarityInputAlertButton({
  count,
  tone = 'warning',
  ariaLabel,
  title,
  onClick,
}: SimilarityInputAlertButtonProps) {
  const isInfo = tone === 'info';
  const pillClasses = isInfo
    ? 'border-[#365B77]/35 bg-[#D1E4F5] text-[#365B77] hover:bg-[#c2daf0]'
    : 'border-[#785300]/35 bg-[#FEF3DC] text-[#785300] hover:bg-[#fde8be]';
  const dotColor = isInfo ? 'bg-[#365B77]' : 'bg-[#b45309]';

  return (
    <button
      type="button"
      className={`relative inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 text-xs font-semibold shadow-sm transition-transform hover:scale-[1.04] active:scale-[0.98] ${pillClasses}`}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
      onClick={onClick}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 shrink-0 rounded-full animate-pulse ${dotColor}`}
      />
      <MaterialIcon name={isInfo ? 'fork_right' : 'warning'} className="text-[15px]" />
      {count > 0 && <span className="gov-tabular leading-none">{count}</span>}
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
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      mode="modal"
      title={title}
      description={subtitle}
      closeLabel="Fechar alerta de itens parecidos"
    >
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
                    <span className="text-sm font-semibold text-on-surface">{item.title}</span>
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
    </Dialog>
  );
}
