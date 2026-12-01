import { Fragment, useEffect, useRef, useState } from 'react';

export interface OverflowMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: string;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly dividerBefore?: boolean;
  readonly onSelect: () => void;
}

export interface OverflowMenuProps {
  readonly items: readonly OverflowMenuItem[];
  readonly label?: string;
  readonly align?: 'left' | 'right';
}

export function OverflowMenu({ items, label = 'Mais ações', align = 'right' }: OverflowMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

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
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (items.length === 0) {
    return null;
  }

  return (
    <div ref={containerRef} className="overflow-menu">
      <button
        ref={triggerRef}
        type="button"
        className="icon-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
      >
        <span className="material-symbols-rounded" aria-hidden="true">
          more_vert
        </span>
      </button>

      {open && (
        <div
          className={
            align === 'left'
              ? 'overflow-menu__popover overflow-menu__popover--left'
              : 'overflow-menu__popover'
          }
          style={align === 'left' ? { left: 0, right: 'auto' } : undefined}
          role="menu"
          aria-label={label}
          onClick={(e) => e.stopPropagation()}
        >
          {items.map((item) => (
            <Fragment key={item.id}>
              {item.dividerBefore && <div className="overflow-menu__divider" role="separator" />}
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                className={
                  item.danger
                    ? 'overflow-menu__item overflow-menu__item--danger'
                    : 'overflow-menu__item'
                }
                onClick={() => {
                  if (item.disabled) {
                    return;
                  }
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.icon && (
                  <span className="material-symbols-rounded" aria-hidden="true">
                    {item.icon}
                  </span>
                )}
                <span>{item.label}</span>
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
