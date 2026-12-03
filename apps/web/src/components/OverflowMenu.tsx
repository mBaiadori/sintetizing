import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Fragment } from 'react';
import { cn } from '../utils/cn.js';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';

export interface OverflowMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: MaterialIconName | undefined;
  readonly danger?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly dividerBefore?: boolean | undefined;
  readonly onSelect: () => void;
}

export interface OverflowMenuProps {
  readonly items: readonly OverflowMenuItem[];
  readonly label?: string | undefined;
  readonly align?: 'left' | 'right' | undefined;
}

/** Menu de ações secundárias (⋯) sobre Radix DropdownMenu com portal e navegação por teclado. */
export function OverflowMenu({ items, label = 'Mais ações', align = 'right' }: OverflowMenuProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="icon-btn"
          aria-label={label}
          title={label}
          onClick={(e) => e.stopPropagation()}
        >
          <MaterialIcon name="more_vert" />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align === 'left' ? 'start' : 'end'}
          sideOffset={6}
          collisionPadding={12}
          aria-label={label}
          onClick={(e) => e.stopPropagation()}
          className="z-90 flex min-w-[200px] max-w-[min(280px,calc(100vw-24px))] flex-col gap-0.5 rounded-[var(--radius-md)] border border-outline-variant bg-surface-paper p-1.5 shadow-2 outline-none"
        >
          {items.map((item) => (
            <Fragment key={item.id}>
              {item.dividerBefore && (
                <DropdownMenu.Separator className="my-1 h-px bg-border-subtle" />
              )}
              <DropdownMenu.Item
                disabled={Boolean(item.disabled)}
                onSelect={() => {
                  if (!item.disabled) {
                    item.onSelect();
                  }
                }}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[0.84375rem] font-medium outline-none select-none transition-colors md:min-h-9',
                  item.danger
                    ? 'text-removal data-[highlighted]:bg-removal-container/70'
                    : 'text-on-surface data-[highlighted]:bg-surface-container',
                  item.disabled &&
                    'cursor-not-allowed opacity-45 data-[highlighted]:bg-transparent',
                )}
              >
                {item.icon && (
                  <MaterialIcon
                    name={item.icon}
                    className={cn(
                      'text-[18px]',
                      item.danger ? 'text-removal' : 'text-on-surface-variant',
                    )}
                  />
                )}
                <span>{item.label}</span>
              </DropdownMenu.Item>
            </Fragment>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
