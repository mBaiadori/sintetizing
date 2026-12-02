import type { ReactNode } from 'react';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';
import { SelectMenu, type SelectMenuOption } from './SelectMenu.js';

export interface FloatingPillProps {
  readonly ariaLabel: string;
  readonly role?: 'group' | 'tablist';
  readonly className?: string;
  readonly children: ReactNode;
}

/** Standard floating action/navigation pill shared across mobile and desktop views. */
export function FloatingPill({
  ariaLabel,
  role = 'group',
  className,
  children,
}: FloatingPillProps) {
  const classes = className ? `floating-pill ${className}` : 'floating-pill';

  return (
    <div className={classes} role={role} aria-label={ariaLabel}>
      {children}
    </div>
  );
}

export interface FloatingPillButtonProps {
  readonly icon: MaterialIconName;
  readonly ariaLabel: string;
  readonly title?: string;
  readonly active?: boolean;
  readonly filled?: boolean;
  readonly badgeCount?: number;
  readonly showDot?: boolean;
  readonly disabled?: boolean;
  readonly role?: 'tab';
  readonly ariaSelected?: boolean;
  readonly ariaPressed?: boolean;
  readonly onClick: () => void;
}

/** Standard uniformly-sized button inside a FloatingPill. */
export function FloatingPillButton({
  icon,
  ariaLabel,
  title,
  active = false,
  filled = false,
  badgeCount,
  showDot = false,
  disabled = false,
  role,
  ariaSelected,
  ariaPressed,
  onClick,
}: FloatingPillButtonProps) {
  const classes = active ? 'floating-pill__btn floating-pill__btn--active' : 'floating-pill__btn';

  return (
    <button
      type="button"
      role={role}
      aria-selected={ariaSelected}
      aria-pressed={ariaPressed}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
      className={classes}
      disabled={disabled}
      onClick={onClick}
    >
      <MaterialIcon name={icon} filled={filled} />
      {badgeCount !== undefined && (
        <span className="floating-pill__badge gov-tabular">{badgeCount}</span>
      )}
      {showDot && !active && <span className="floating-pill__dot" aria-hidden="true" />}
    </button>
  );
}

export interface FloatingPillSelectProps {
  readonly value: string;
  readonly options: readonly SelectMenuOption[];
  readonly onChange: (value: string) => void;
  readonly icon: 'category' | 'sort' | 'filter_list';
  readonly ariaLabel: string;
  readonly active?: boolean;
  readonly align?: 'left' | 'right' | 'center';
  readonly direction?: 'down' | 'up';
}

/** Standard uniformly-sized dropdown selector inside a FloatingPill. */
export function FloatingPillSelect({
  value,
  options,
  onChange,
  icon,
  ariaLabel,
  active = false,
  align = 'center',
  direction = 'up',
}: FloatingPillSelectProps) {
  return (
    <SelectMenu
      variant="floating"
      icon={icon}
      ariaLabel={ariaLabel}
      value={value}
      active={active}
      align={align}
      direction={direction}
      onChange={onChange}
      options={options}
    />
  );
}
