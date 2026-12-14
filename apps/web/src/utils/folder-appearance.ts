import type { MaterialIconName } from '../components/MaterialIcon.js';

export interface FolderAppearance {
  readonly icon?: MaterialIconName | undefined;
  readonly color?: string | undefined;
}

/**
 * 7 cores do arco-íris × 7 variações de luminosidade/saturação = 49 cores.
 * Organizada em linhas (matizes) e colunas (do mais claro ao mais escuro).
 */
export const FOLDER_COLOR_PALETTE: readonly (readonly string[])[] = [
  // Vermelho
  ['#FEE2E2', '#FCA5A5', '#F87171', '#EF4444', '#DC2626', '#B91C1C', '#7F1D1D'],
  // Laranja
  ['#FFEDD5', '#FDBA74', '#FB923C', '#F97316', '#EA580C', '#C2410C', '#7C2D12'],
  // Amarelo
  ['#FEF9C3', '#FDE047', '#FACC15', '#EAB308', '#CA8A04', '#A16207', '#713F12'],
  // Verde
  ['#DCFCE7', '#86EFAC', '#4ADE80', '#22C55E', '#16A34A', '#15803D', '#14532D'],
  // Azul
  ['#DBEAFE', '#93C5FD', '#60A5FA', '#3B82F6', '#2563EB', '#1D4ED8', '#1E3A8A'],
  // Índigo
  ['#E0E7FF', '#A5B4FC', '#818CF8', '#6366F1', '#4F46E5', '#4338CA', '#312E81'],
  // Violeta
  ['#F3E8FF', '#D8B4FE', '#C084FC', '#A855F7', '#9333EA', '#7E22CE', '#581C87'],
];

export const FOLDER_ICON_OPTIONS: readonly MaterialIconName[] = [
  'folder_open',
  'forum',
  'gavel',
  'groups',
  'account_balance_wallet',
  'account_tree',
  'auto_awesome',
  'ballot',
  'calendar_today',
  'category',
  'chat',
  'check_circle',
  'dataset',
  'description',
  'dynamic_feed',
  'edit_note',
  'filter_list',
  'history',
  'how_to_vote',
  'schedule',
];

const STORAGE_KEY_PREFIX = 'sintetize:folder-appearance:';

export function loadFolderAppearances(
  communityId: string,
): Readonly<Record<string, FolderAppearance>> {
  if (!communityId) return {};
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${communityId}`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const result: Record<string, FolderAppearance> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'object' && val !== null) {
        const entry = val as Record<string, unknown>;
        const icon =
          typeof entry['icon'] === 'string' ? (entry['icon'] as MaterialIconName) : undefined;
        const color = typeof entry['color'] === 'string' ? entry['color'] : undefined;
        if (icon || color) {
          result[key] = { icon, color };
        }
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveFolderAppearance(
  communityId: string,
  categoryId: string,
  appearance: FolderAppearance,
): Readonly<Record<string, FolderAppearance>> {
  const current = { ...loadFolderAppearances(communityId) };
  if (!appearance.icon && !appearance.color) {
    delete current[categoryId];
  } else {
    current[categoryId] = appearance;
  }
  if (communityId) {
    try {
      window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${communityId}`, JSON.stringify(current));
    } catch {
      // ignore storage quota errors
    }
  }
  return current;
}
