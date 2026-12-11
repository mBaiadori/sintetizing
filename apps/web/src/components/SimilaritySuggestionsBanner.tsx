import { MaterialIcon } from './MaterialIcon.js';

export interface SimilaritySuggestionEntry {
  readonly id: string;
  readonly title: string;
  readonly meta: string;
  readonly percent: number;
  readonly actionLabel: string;
  readonly onSelect: () => void;
}

export interface SimilaritySuggestionsBannerProps {
  readonly heading: string;
  readonly subtitle?: string | undefined;
  readonly tone?: 'info' | 'warning' | undefined;
  readonly items: readonly SimilaritySuggestionEntry[];
  readonly onDismiss?: (() => void) | undefined;
}

/**
 * Aviso discreto e não-impeditivo de itens léxica ou estruturalmente parecidos
 * durante a criação de categorias, assuntos, propostas ou modelos.
 */
export function SimilaritySuggestionsBanner({
  heading,
  subtitle,
  tone = 'warning',
  items,
  onDismiss,
}: SimilaritySuggestionsBannerProps) {
  if (items.length === 0) {
    return null;
  }

  const toneClass = tone === 'info' ? 'banner banner--info' : 'banner banner--warning';

  return (
    <div className={`${toneClass} flex-col items-stretch gap-2`} role="status" aria-live="polite">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <MaterialIcon
            name={tone === 'info' ? 'info' : 'warning'}
            className="mt-0.5 shrink-0 text-[18px]"
          />
          <div className="min-w-0">
            <p className="m-0 text-xs font-semibold leading-snug">{heading}</p>
            {subtitle && <p className="m-0 mt-0.5 text-xs opacity-90">{subtitle}</p>}
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-current opacity-75 transition-opacity hover:opacity-100"
            aria-label="Dispensar aviso de itens parecidos"
            title="Dispensar"
            onClick={onDismiss}
          >
            <MaterialIcon name="close" className="text-[16px]" />
          </button>
        )}
      </div>

      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-surface-paper/80 px-2.5 py-1.5 text-on-surface"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-xs font-semibold">{item.title}</span>
                <span className="rounded-full bg-surface-container px-1.5 py-0.5 text-[10px] font-semibold text-on-surface-variant gov-tabular">
                  {item.percent}% parecido
                </span>
              </div>
              {item.meta && (
                <p className="m-0 truncate text-[11px] text-on-surface-variant">{item.meta}</p>
              )}
            </div>
            <button
              type="button"
              className="btn btn--outlined !min-h-[30px] !px-2.5 !text-xs shrink-0"
              onClick={item.onSelect}
            >
              <span>{item.actionLabel}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
