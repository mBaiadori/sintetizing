import * as RadixSelect from '@radix-ui/react-select';
import { useState } from 'react';
import { cn } from '../utils/cn.js';
import { MaterialIcon } from './MaterialIcon.js';

export interface SelectMenuOption {
  readonly value: string;
  readonly label: string;
}

export interface SelectMenuProps {
  readonly value: string;
  readonly options: readonly SelectMenuOption[];
  readonly onChange: (value: string) => void;
  readonly icon?: 'category' | 'sort' | 'filter_list' | undefined;
  readonly ariaLabel: string;
  readonly variant?: 'pill' | 'tile' | 'floating' | undefined;
  readonly active?: boolean | undefined;
  readonly align?: 'left' | 'right' | 'center' | undefined;
  readonly direction?: 'down' | 'up' | undefined;
}

const EMPTY_VALUE_SENTINEL = '__sintetize_empty__';

function encodeValue(value: string): string {
  return value === '' ? EMPTY_VALUE_SENTINEL : value;
}

function decodeValue(value: string): string {
  return value === EMPTY_VALUE_SENTINEL ? '' : value;
}

/** Seletor de opções acessível sobre Radix Select com suporte a pill, tile e floating. */
export function SelectMenu({
  value,
  options,
  onChange,
  icon,
  ariaLabel,
  variant = 'pill',
  active = false,
  align = 'left',
  direction = 'down',
}: SelectMenuProps) {
  const [open, setOpen] = useState(false);

  const selectedOption = options.find((opt) => opt.value === value) ?? options[0];
  const isIconOnly = variant === 'tile' || variant === 'floating';

  const triggerClass =
    variant === 'floating'
      ? open
        ? 'floating-pill__btn floating-pill__btn--active'
        : 'floating-pill__btn'
      : variant === 'tile'
        ? cn('feed-icon-tile', active && 'feed-icon-tile--active', open && 'feed-icon-tile--open')
        : cn(
            'inline-flex min-h-11 max-w-full flex-1 cursor-pointer items-center justify-between gap-1.5 rounded-[var(--radius-sm)] border border-outline-variant bg-surface-paper px-2.5 text-[0.8125rem] font-medium text-on-surface transition-colors hover:border-primary hover:bg-surface-container sm:min-h-9 sm:flex-initial sm:justify-start',
            open && 'border-primary bg-surface-container',
          );

  const radixAlign = align === 'right' ? 'end' : align === 'center' ? 'center' : 'start';
  const radixSide = direction === 'up' ? 'top' : 'bottom';

  return (
    <RadixSelect.Root
      open={open}
      onOpenChange={setOpen}
      value={encodeValue(value)}
      onValueChange={(next) => {
        const decoded = decodeValue(next);
        if (decoded !== value) {
          onChange(decoded);
        }
      }}
    >
      <RadixSelect.Trigger
        className={triggerClass}
        aria-label={ariaLabel}
        title={selectedOption?.label ?? ariaLabel}
      >
        {isIconOnly ? (
          <>
            {variant === 'floating'
              ? active && !open && <span className="floating-pill__dot" aria-hidden="true" />
              : active && <span className="feed-icon-tile__dot" aria-hidden="true" />}
            {icon && <MaterialIcon name={icon} filled={active || open} />}
          </>
        ) : (
          <>
            <span className="inline-flex min-w-0 items-center gap-1.5">
              {icon && (
                <MaterialIcon
                  name={icon}
                  className="shrink-0 text-[17px] text-on-surface-variant"
                />
              )}
              <span className="truncate">{selectedOption?.label ?? ''}</span>
            </span>
            <MaterialIcon
              name={open ? 'expand_less' : 'expand_more'}
              className="shrink-0 text-[17px] text-on-surface-variant"
            />
          </>
        )}
      </RadixSelect.Trigger>

      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          side={radixSide}
          align={radixAlign}
          sideOffset={variant === 'floating' ? 10 : 6}
          collisionPadding={12}
          className="z-90 max-h-[280px] min-w-[210px] max-w-[min(280px,calc(100vw-32px))] overflow-y-auto rounded-[var(--radius-md)] border border-outline-variant bg-surface-paper p-1.5 shadow-2 outline-none"
        >
          <RadixSelect.Viewport className="flex flex-col gap-0.5">
            {options.map((opt) => (
              <RadixSelect.Item
                key={opt.value}
                value={encodeValue(opt.value)}
                className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[0.84375rem] font-medium text-on-surface outline-none select-none transition-colors data-[highlighted]:bg-surface-container data-[state=checked]:bg-primary-container data-[state=checked]:font-semibold data-[state=checked]:text-on-primary-container sm:min-h-[38px]"
              >
                <RadixSelect.ItemText>{opt.label}</RadixSelect.ItemText>
                <RadixSelect.ItemIndicator>
                  <MaterialIcon name="check" className="text-[18px] text-primary" />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
