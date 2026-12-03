import { MaterialIcon } from './MaterialIcon.js';

export type PickButtonSize = 'sm' | 'md' | 'lg';

export interface PickButtonProps {
  readonly count: number;
  readonly picked: boolean;
  readonly disabled?: boolean | undefined;
  readonly size?: PickButtonSize | undefined;
  readonly onClick?: (() => void) | undefined;
  readonly ariaLabel?: string | undefined;
  readonly title?: string | undefined;
}

export function PickButton({
  count,
  picked,
  disabled = false,
  size = 'md',
  onClick,
  ariaLabel,
  title,
}: PickButtonProps) {
  return (
    <button
      type="button"
      className={['pick-btn', `pick-btn--${size}`, picked ? 'pick-btn--active' : '']
        .filter(Boolean)
        .join(' ')}
      disabled={picked || disabled}
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={picked}
      title={title}
    >
      <MaterialIcon name="pick" filled={picked} />
      <span className="pick-btn__count gov-tabular">{count}</span>
    </button>
  );
}
