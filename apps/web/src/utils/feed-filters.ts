import type { HeatInfo } from './format.js';
import type { MaterialIconName } from '../components/MaterialIcon.js';

export type StatusFilter = 'all' | 'needs-my-pick' | 'near-quorum' | 'reached' | 'my-picks';

export const STATUS_FILTER_ORDER: readonly StatusFilter[] = [
  'all',
  'needs-my-pick',
  'near-quorum',
  'reached',
  'my-picks',
];

export interface StatusFilterOption {
  readonly id: Exclude<StatusFilter, 'all'>;
  readonly label: string;
  readonly icon: MaterialIconName;
}

export const STATUS_FILTER_OPTIONS: readonly StatusFilterOption[] = [
  { id: 'needs-my-pick', label: 'Sem apoio', icon: 'how_to_vote' },
  { id: 'near-quorum', label: 'Quase lá', icon: 'local_fire_department' },
  { id: 'reached', label: 'Consenso', icon: 'check_circle' },
  { id: 'my-picks', label: 'Apoiados', icon: 'verified_user' },
];

/**
 * Evaluates whether a subject or proposal item matches the selected status filter.
 */
export function matchesStatusFilter(
  filter: StatusFilter,
  heat: HeatInfo,
  hasMyPick: boolean,
  hasProposals: boolean,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'needs-my-pick':
      return hasProposals && !hasMyPick;
    case 'near-quorum':
      return !heat.quorumReached && heat.quorumProgressPct >= 50;
    case 'reached':
      return heat.quorumReached;
    case 'my-picks':
      return hasMyPick;
  }
}

/**
 * Cycles through status filters on horizontal swipe gestures.
 */
export function cycleStatusFilter(current: StatusFilter, direction: 1 | -1): StatusFilter {
  const currentIndex = STATUS_FILTER_ORDER.indexOf(current);
  const nextIndex =
    (currentIndex + direction + STATUS_FILTER_ORDER.length) % STATUS_FILTER_ORDER.length;
  return STATUS_FILTER_ORDER[nextIndex] ?? 'all';
}
