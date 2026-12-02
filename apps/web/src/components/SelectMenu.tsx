import { useEffect, useId, useRef, useState } from 'react';
import { MaterialIcon } from './MaterialIcon.js';

export interface SelectMenuOption {
  readonly value: string;
  readonly label: string;
}

export interface SelectMenuProps {
  readonly value: string;
  readonly options: readonly SelectMenuOption[];
  readonly onChange: (value: string) => void;
  readonly icon?: 'category' | 'sort' | 'filter_list';
  readonly ariaLabel: string;
  readonly variant?: 'pill' | 'tile' | 'floating';
  readonly active?: boolean;
  readonly align?: 'left' | 'right' | 'center';
  readonly direction?: 'down' | 'up';
}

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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        e.target instanceof Node &&
        !containerRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const selectedOption = options.find((opt) => opt.value === value) ?? options[0];

  const isIconOnly = variant === 'tile' || variant === 'floating';

  const triggerClass =
    variant === 'floating'
      ? open
        ? 'floating-pill__btn floating-pill__btn--active'
        : 'floating-pill__btn'
      : variant === 'tile'
        ? [
            'feed-icon-tile',
            active ? 'feed-icon-tile--active' : '',
            open ? 'feed-icon-tile--open' : '',
          ]
            .filter(Boolean)
            .join(' ')
        : open
          ? 'select-menu__trigger select-menu__trigger--open'
          : 'select-menu__trigger';

  const containerClass =
    variant === 'floating'
      ? 'select-menu select-menu--floating'
      : variant === 'tile'
        ? 'select-menu select-menu--tile'
        : 'select-menu';

  return (
    <div ref={containerRef} className={containerClass}>
      <button
        ref={buttonRef}
        type="button"
        className={triggerClass}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        title={selectedOption?.label ?? ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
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
            {icon && <MaterialIcon name={icon} />}
            <span className="select-menu__label">{selectedOption?.label ?? ''}</span>
            <MaterialIcon name={open ? 'expand_less' : 'expand_more'} />
          </>
        )}
      </button>

      {open && (
        <div
          id={listId}
          className={[
            'select-menu__popover',
            align === 'right'
              ? 'select-menu__popover--right'
              : align === 'center'
                ? 'select-menu__popover--center'
                : '',
            direction === 'up' ? 'select-menu__popover--up' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          role="listbox"
          aria-label={ariaLabel}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={
                  isSelected
                    ? 'select-menu__option select-menu__option--active'
                    : 'select-menu__option'
                }
                onClick={() => {
                  setOpen(false);
                  if (opt.value !== value) {
                    onChange(opt.value);
                  }
                }}
              >
                <span className="select-menu__option-label">{opt.label}</span>
                {isSelected && (
                  <span className="material-symbols-rounded" aria-hidden="true">
                    check
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
