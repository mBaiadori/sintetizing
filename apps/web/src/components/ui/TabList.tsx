import { cn } from '../../utils/cn.js';
import { MaterialIcon, type MaterialIconName } from '../MaterialIcon.js';

export interface TabItem<T extends string = string> {
  readonly id: T;
  readonly label: string;
  readonly icon?: MaterialIconName | undefined;
}

export interface TabListProps<T extends string = string> {
  readonly tabs: readonly TabItem<T>[];
  readonly activeId: T;
  readonly onChange: (id: T) => void;
  readonly ariaLabel: string;
  readonly className?: string | undefined;
}

/** Barra de abas rolável no mobile com alvo de toque >= 44px e destaque semântico. */
export function TabList<T extends string>({
  tabs,
  activeId,
  onChange,
  ariaLabel,
  className,
}: TabListProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn('tabs-scroll flex max-w-full min-w-0 items-center gap-1', className)}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={cn(
              'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-[0.8125rem] font-medium whitespace-nowrap transition-colors md:min-h-9',
              isActive
                ? 'bg-primary-container font-semibold text-on-primary-container'
                : 'bg-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
            )}
          >
            {tab.icon && <MaterialIcon name={tab.icon} className="text-[18px]" />}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
