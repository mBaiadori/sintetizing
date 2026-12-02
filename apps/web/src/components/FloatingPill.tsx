import type { ReactNode } from 'react';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';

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
  const classes = className
    ? `segmented-tabs feed-mode-tabs floating-pill ${className}`
    : 'segmented-tabs feed-mode-tabs floating-pill';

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
  const classes = active
    ? 'segmented-tab segmented-tab--active floating-pill__btn'
    : showDot
      ? 'segmented-tab workspace-filter-tab floating-pill__btn'
      : 'segmented-tab floating-pill__btn';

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
      {badgeCount !== undefined && <span className="gov-tabular">{badgeCount}</span>}
      {showDot && !active && <span className="workspace-filter-dot" aria-hidden="true" />}
    </button>
  );
}
