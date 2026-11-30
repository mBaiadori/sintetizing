export interface SidebarPreferences {
  readonly width: number;
  readonly collapsed: boolean;
}

export const DEFAULT_SIDEBAR_WIDTH = 268;
export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 460;

const SIDEBAR_STORAGE_KEY = "sintetize.sidebar.preferences.v1";
const SERVER_RAIL_WIDTH_PX = 68;
const MIN_MAIN_STAGE_WIDTH_PX = 280;

/** Computes the maximum sidebar width allowed by the current viewport. */
export function getMaxSidebarWidthForViewport(): number {
  if (typeof window === "undefined") {
    return MAX_SIDEBAR_WIDTH;
  }
  const available =
    window.innerWidth - SERVER_RAIL_WIDTH_PX - MIN_MAIN_STAGE_WIDTH_PX;
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, available));
}

/** Clamps a candidate sidebar width to safe bounds. */
export function clampSidebarWidth(
  width: number,
  maxAllowed = MAX_SIDEBAR_WIDTH
): number {
  if (!Number.isFinite(width)) {
    return DEFAULT_SIDEBAR_WIDTH;
  }
  const effectiveMax = Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(MAX_SIDEBAR_WIDTH, maxAllowed)
  );
  return Math.round(Math.min(effectiveMax, Math.max(MIN_SIDEBAR_WIDTH, width)));
}

/** Loads persisted sidebar width and open/collapsed state from localStorage. */
export function loadSidebarPreferences(
  defaultCollapsed: boolean
): SidebarPreferences {
  const fallback: SidebarPreferences = {
    width: DEFAULT_SIDEBAR_WIDTH,
    collapsed: defaultCollapsed,
  };
  if (typeof window === "undefined") {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return fallback;
    }
    const widthVal =
      "width" in parsed && typeof parsed.width === "number"
        ? clampSidebarWidth(parsed.width)
        : DEFAULT_SIDEBAR_WIDTH;
    const collapsedVal =
      "collapsed" in parsed && typeof parsed.collapsed === "boolean"
        ? parsed.collapsed
        : defaultCollapsed;
    return {
      width: widthVal,
      collapsed: collapsedVal,
    };
  } catch {
    return fallback;
  }
}

/** Persists sidebar width and open/collapsed state to localStorage. */
export function saveSidebarPreferences(prefs: SidebarPreferences): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const sanitized: SidebarPreferences = {
      width: clampSidebarWidth(prefs.width),
      collapsed: Boolean(prefs.collapsed),
    };
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or private-mode access errors.
  }
}
