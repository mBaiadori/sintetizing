import type { CommunityProjection } from '@sintetizing/domain';
import type { CommunityRecord, ProposalDraftRecord } from '@sintetizing/storage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildCategoryTree, type CategoryTreeNode } from '../utils/category-tree.js';
import { GENERAL_CATEGORY_ID } from '../utils/format.js';
import { formatDraftUpdatedAt } from '../utils/local-drafts.js';
import type { AppRoute } from '../utils/router.js';
import {
  evaluateCommunitySubjects,
  filterAndSortHomeSubjects,
  loadSeenSubjectsMap,
  type EvaluatedSubjectItem,
  type HomeFilterTab,
} from '../utils/subject-attention.js';
import {
  loadFolderAppearances,
  saveFolderAppearance,
  type FolderAppearance,
} from '../utils/folder-appearance.js';
import { CommunitySwitcherSheet } from './CommunitySwitcherSheet.js';
import { FolderAppearanceDialog } from './FolderAppearanceDialog.js';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';

export interface CommunityHomeViewProps {
  readonly myPubHex: string;
  readonly communities: readonly CommunityRecord[];
  readonly selectedCommunityId: string | null;
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly localDrafts?: readonly ProposalDraftRecord[] | undefined;
  readonly hiddenDocIds?: ReadonlySet<string> | undefined;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onSelectCommunity: (communityId: string) => void;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onOpenSubject: (categoryId: string, scope: string) => void;
  readonly onOpenDraft?: ((categoryId: string, scope: string, draftId: string) => void) | undefined;
  readonly onDeleteDraft?: ((draftId: string) => void) | undefined;
  readonly onRequestNewSubject: (categoryId: string) => void;
  readonly onRequestNewCategory: () => void;
}

interface CategoryGroup {
  readonly categoryId: string;
  readonly categoryTitle: string;
  readonly depth: number;
  readonly items: readonly EvaluatedSubjectItem[];
  readonly totalCount: number;
  readonly children: readonly CategoryGroup[];
}

type CategorySortMode = 'alpha' | 'active' | 'recent';

const CAT_SORT_STORAGE_KEY = 'sintetize:home-cat-sort:v1';

function loadCategorySortMode(): CategorySortMode {
  try {
    const raw = globalThis.localStorage?.getItem(CAT_SORT_STORAGE_KEY);
    if (raw === 'alpha' || raw === 'active' || raw === 'recent') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'alpha';
}

const CAT_SORT_LABELS: Record<CategorySortMode, string> = {
  alpha: 'A → Z',
  active: 'Mais ativas',
  recent: 'Mais recentes',
};

const CAT_SORT_ORDER: readonly CategorySortMode[] = ['alpha', 'active', 'recent'];

const FILTER_TABS: ReadonlyArray<{
  readonly id: HomeFilterTab;
  readonly label: string;
  readonly icon: MaterialIconName;
  readonly description: string;
}> = [
  {
    id: 'needs-review',
    label: 'Avaliar',
    icon: 'how_to_vote',
    description: 'Assuntos aguardando sua análise ou voto',
  },
  {
    id: 'all',
    label: 'Todos',
    icon: 'dataset',
    description: 'Todos os assuntos desta comunidade',
  },
  {
    id: 'new-proposals',
    label: 'Novidades',
    icon: 'dynamic_feed',
    description: 'Assuntos novos e propostas recém-publicadas',
  },
  {
    id: 'open',
    label: 'Aberto',
    icon: 'forum',
    description: 'Deliberações em andamento',
  },
  {
    id: 'approved',
    label: 'Aprovados',
    icon: 'check_circle',
    description: 'Decisões já aprovadas pela comunidade',
  },
];

function getEmptyCopy(
  tab: HomeFilterTab,
  hasSearch: boolean,
): { readonly icon: MaterialIconName; readonly title: string; readonly body: string } {
  if (hasSearch) {
    return {
      icon: 'search',
      title: 'Nenhum assunto encontrado',
      body: 'Tente outro termo ou limpe a busca atual.',
    };
  }
  if (tab === 'needs-review') {
    return {
      icon: 'check_circle',
      title: 'Tudo em dia por aqui',
      body: 'Nenhum assunto aguardando seu pick.',
    };
  }
  if (tab === 'new-proposals') {
    return {
      icon: 'check_circle',
      title: 'Sem novidades',
      body: 'Nenhum assunto novo ou proposta nova desde a sua última visita.',
    };
  }
  if (tab === 'open') {
    return {
      icon: 'forum',
      title: 'Nenhum assunto em aberto',
      body: 'Crie um novo assunto para iniciar uma deliberação.',
    };
  }
  if (tab === 'all') {
    return {
      icon: 'forum',
      title: 'Nenhum assunto ainda',
      body: 'Crie o primeiro assunto da comunidade.',
    };
  }
  return {
    icon: 'check_circle',
    title: 'Nenhum assunto aprovado ainda',
    body: 'As decisões que atingirem o quórum aparecerão aqui.',
  };
}

const EXPANDED_CATS_KEY_PREFIX = 'sintetize:home-expanded:';
const LAST_CATEGORY_KEY_PREFIX = 'sintetize:home-last-category:';

function loadExpandedCats(communityId: string): Readonly<Record<string, boolean>> {
  if (!communityId) return {};
  try {
    const raw = window.localStorage.getItem(`${EXPANDED_CATS_KEY_PREFIX}${communityId}`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const result: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'boolean') result[key] = val;
    }
    return result;
  } catch {
    return {};
  }
}

function saveExpandedCats(communityId: string, map: Readonly<Record<string, boolean>>): void {
  if (!communityId) return;
  try {
    window.localStorage.setItem(`${EXPANDED_CATS_KEY_PREFIX}${communityId}`, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function loadLastCategoryId(communityId: string): string | null {
  if (!communityId) return null;
  try {
    return window.localStorage.getItem(`${LAST_CATEGORY_KEY_PREFIX}${communityId}`);
  } catch {
    return null;
  }
}

export function saveLastCategoryId(communityId: string, categoryId: string): void {
  if (!communityId || !categoryId) return;
  try {
    window.localStorage.setItem(`${LAST_CATEGORY_KEY_PREFIX}${communityId}`, categoryId);
  } catch {
    // ignore storage quota errors
  }
}

export function expandHomeCategory(communityId: string, categoryId: string): void {
  if (!communityId || !categoryId) return;
  const current = loadExpandedCats(communityId);
  if (current[categoryId]) return;
  saveExpandedCats(communityId, { ...current, [categoryId]: true });
}

function collectGroupIds(groups: readonly CategoryGroup[]): CategoryGroup[] {
  const result: CategoryGroup[] = [];
  for (const group of groups) {
    result.push(group);
    if (group.children.length > 0) {
      result.push(...collectGroupIds(group.children));
    }
  }
  return result;
}

function resolveDefaultCategoryId(
  communityId: string,
  groups: readonly CategoryGroup[],
  expandedCats: Readonly<Record<string, boolean>>,
): string {
  const flatGroups = collectGroupIds(groups);
  const validIds = new Set(flatGroups.map((g) => g.categoryId));
  const lastId = loadLastCategoryId(communityId);
  if (lastId && validIds.has(lastId) && expandedCats[lastId]) {
    return lastId;
  }
  const openGroup = flatGroups.find((g) => expandedCats[g.categoryId]);
  if (openGroup) {
    return openGroup.categoryId;
  }
  if (lastId && validIds.has(lastId)) {
    return lastId;
  }
  return GENERAL_CATEGORY_ID;
}

function SubjectRow({
  item,
  hasLocalDraft,
  onOpenSubject,
}: {
  readonly item: EvaluatedSubjectItem;
  readonly hasLocalDraft: boolean;
  readonly onOpenSubject: (categoryId: string, scope: string) => void;
}) {
  const hasPicked = item.mySupportedProposal !== null;
  const badgeLabel =
    item.attention === 'HAS_NEW_PROPOSAL'
      ? 'Nova proposta'
      : item.attention === 'NEW_SUBJECT'
        ? 'Novo assunto'
        : null;
  const topPicks = item.leadingProposal?.pickCount ?? 0;
  const missingPicks =
    item.subject.quorumPct !== null && item.subject.requiredVotes > 0
      ? Math.max(0, item.subject.requiredVotes - topPicks)
      : null;
  const deadlineShortLabel = item.urgency.label.startsWith('Encerra hoje')
    ? 'hoje'
    : (/^Encerra em (\d+d)/.exec(item.urgency.label)?.[1] ?? null);

  return (
    <button
      type="button"
      className={item.isUnreadBold ? 'slack-row slack-row--unread' : 'slack-row'}
      onClick={() => onOpenSubject(item.categoryId, item.subject.scope)}
    >
      <div className="slack-row__header">
        <span className="slack-row__title">{item.subject.title}</span>
        <span className="slack-row__indicators">
          {hasLocalDraft && (
            <span className="slack-row__draft-icon" title="Você tem um rascunho local">
              <MaterialIcon name="edit_note" className="gov-icon-xs" />
            </span>
          )}
          {badgeLabel && <span className="slack-row__attention-badge">{badgeLabel}</span>}
          {item.urgency.tone === 'consensus' && (
            <span
              className="home-row-status home-row-status--consensus"
              title={item.urgency.label}
              aria-label={item.urgency.label}
            >
              <MaterialIcon name="check_circle" />
            </span>
          )}
          {deadlineShortLabel !== null && item.urgency.tone !== 'consensus' && (
            <span
              className={
                item.urgency.tone === 'warning'
                  ? 'home-row-status home-row-status--warning'
                  : 'home-row-status'
              }
              title={item.urgency.label}
              aria-label={item.urgency.label}
            >
              <MaterialIcon name="schedule" />
              <span className="home-row-status__badge">{deadlineShortLabel}</span>
            </span>
          )}
          {item.urgency.tone === 'primary' && missingPicks !== null && missingPicks > 0 && (
            <span
              className="home-row-status home-row-status--primary"
              title={item.urgency.label}
              aria-label={item.urgency.label}
            >
              <MaterialIcon name="how_to_vote" />
              <span className="home-row-status__badge">{missingPicks}</span>
            </span>
          )}
          {hasPicked && (
            <span className="slack-row__picked-icon" title="Você já deu pick neste assunto">
              <MaterialIcon name="pick" filled />
            </span>
          )}
        </span>
      </div>
    </button>
  );
}

export function CommunityHomeView({
  myPubHex,
  communities,
  selectedCommunityId,
  communityTitle,
  projection,
  localDrafts = [],
  hiddenDocIds,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onSelectCommunity,
  onNavigate,
  onOpenSubject,
  onOpenDraft,
  onDeleteDraft,
  onRequestNewSubject,
  onRequestNewCategory,
}: CommunityHomeViewProps) {
  const communityId = projection?.communityId ?? '';
  const seenMap = useMemo(() => loadSeenSubjectsMap(communityId), [communityId]);

  const evaluatedItems = useMemo(
    () =>
      projection
        ? evaluateCommunitySubjects({ projection, myPubHex, seenMap, hiddenDocIds })
        : ([] as readonly EvaluatedSubjectItem[]),
    [projection, myPubHex, seenMap, hiddenDocIds],
  );

  const tabCounts = useMemo(() => {
    let needsReview = 0;
    let newProposals = 0;
    let open = 0;
    let approved = 0;
    for (const item of evaluatedItems) {
      if (item.attention === 'NEEDS_FIRST_SUPPORT') needsReview += 1;
      if (item.attention === 'HAS_NEW_PROPOSAL' || item.attention === 'NEW_SUBJECT') {
        newProposals += 1;
      }
      if (item.attention === 'DECIDED') approved += 1;
      else if (item.attention !== 'EXPIRED_NO_WINNER') open += 1;
    }
    return {
      'needs-review': needsReview,
      'new-proposals': newProposals,
      open,
      approved,
      all: evaluatedItems.length,
    } as const;
  }, [evaluatedItems]);

  const needsReviewCount = tabCounts['needs-review'];
  const [activeTab, setActiveTabState] = useState<HomeFilterTab>(() => {
    if (communityId && typeof window !== 'undefined') {
      const saved = window.sessionStorage.getItem(`sintetize:home-tab:${communityId}`);
      if (
        saved === 'needs-review' ||
        saved === 'new-proposals' ||
        saved === 'open' ||
        saved === 'approved' ||
        saved === 'all'
      ) {
        return saved;
      }
    }
    return needsReviewCount > 0 ? 'needs-review' : 'open';
  });

  const setActiveTab = (tab: HomeFilterTab) => {
    setActiveTabState(tab);
    if (communityId && typeof window !== 'undefined') {
      window.sessionStorage.setItem(`sintetize:home-tab:${communityId}`, tab);
    }
  };

  const swipeStartRef = useRef<{ readonly x: number; readonly y: number } | null>(null);

  const handleSurfaceTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      swipeStartRef.current = null;
      return;
    }
    if (
      e.target instanceof Element &&
      e.target.closest('input, textarea, [contenteditable="true"]')
    ) {
      swipeStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleSurfaceTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start) return;
    if (e.touches.length !== 1) {
      swipeStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    const dx = Math.abs(touch.clientX - start.x);
    const dy = Math.abs(touch.clientY - start.y);
    if (dy > 32 && dy > dx) {
      swipeStartRef.current = null;
    }
  };

  const handleSurfaceTouchCancel = () => {
    swipeStartRef.current = null;
  };

  const handleSurfaceTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    const touch = e.changedTouches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) {
      return;
    }
    const direction: 1 | -1 = dx < 0 ? 1 : -1;
    const currentIndex = FILTER_TABS.findIndex((t) => t.id === activeTab);
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextTab = FILTER_TABS[(baseIndex + direction + FILTER_TABS.length) % FILTER_TABS.length];
    if (nextTab) {
      setActiveTab(nextTab.id);
    }
  };
  const [autoCommunityId, setAutoCommunityId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [catSortMode, setCatSortMode] = useState<CategorySortMode>(() => loadCategorySortMode());
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sortMenuOpen) {
      return;
    }
    const handlePointerDown = (e: PointerEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSortMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [sortMenuOpen]);
  const [draftsExpanded, setDraftsExpanded] = useState(true);
  const [expandedCats, setExpandedCats] = useState<Readonly<Record<string, boolean>>>(() =>
    loadExpandedCats(communityId),
  );
  const [folderAppearances, setFolderAppearances] = useState<
    Readonly<Record<string, FolderAppearance>>
  >(() => loadFolderAppearances(communityId));
  const [editingFolder, setEditingFolder] = useState<{
    readonly categoryId: string;
    readonly categoryTitle: string;
  } | null>(null);

  useEffect(() => {
    if (!communityId || !projection || autoCommunityId === communityId) return;
    const saved =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem(`sintetize:home-tab:${communityId}`)
        : null;
    if (
      saved === 'needs-review' ||
      saved === 'new-proposals' ||
      saved === 'open' ||
      saved === 'approved' ||
      saved === 'all'
    ) {
      setActiveTabState(saved);
    } else {
      setActiveTabState(needsReviewCount > 0 ? 'needs-review' : 'open');
    }
    setSearchOpen(false);
    setSearchQuery('');
    setExpandedCats(loadExpandedCats(communityId));
    setFolderAppearances(loadFolderAppearances(communityId));
    setAutoCommunityId(communityId);
  }, [autoCommunityId, communityId, needsReviewCount, projection]);

  const visibleItems = useMemo(
    () => filterAndSortHomeSubjects(evaluatedItems, activeTab, searchQuery),
    [evaluatedItems, activeTab, searchQuery],
  );

  const categoryGroups = useMemo((): readonly CategoryGroup[] => {
    if (!projection) return [];
    const itemsByCat = new Map<string, EvaluatedSubjectItem[]>();
    for (const item of visibleItems) {
      const list = itemsByCat.get(item.categoryId);
      if (list) list.push(item);
      else itemsByCat.set(item.categoryId, [item]);
    }
    const groups: CategoryGroup[] = [];
    const hideEmpty =
      (activeTab !== 'open' && activeTab !== 'all') || searchQuery.trim().length > 0;
    const generalItems = itemsByCat.get(GENERAL_CATEGORY_ID) ?? [];
    if (!hideEmpty || generalItems.length > 0) {
      groups.push({
        categoryId: GENERAL_CATEGORY_ID,
        categoryTitle: 'Geral',
        depth: 0,
        items: generalItems,
        totalCount: generalItems.length,
        children: [],
      });
    }

    const toGroup = <
      T extends {
        readonly docIdHex: string;
        readonly title: string;
        readonly timestampMs: number;
        readonly parentCategoryHashHex: string | null;
        readonly absorbedIntoHashHex: string | null;
      },
    >(
      node: CategoryTreeNode<T>,
    ): CategoryGroup | null => {
      const items = itemsByCat.get(node.category.docIdHex) ?? [];
      const builtChildren: CategoryGroup[] = [];
      let childrenTotal = 0;
      for (const child of node.children) {
        const childGroup = toGroup(child);
        if (childGroup) {
          builtChildren.push(childGroup);
          childrenTotal += childGroup.totalCount;
        }
      }
      if (catSortMode === 'active') {
        builtChildren.sort((a, b) => {
          const diff = b.totalCount - a.totalCount;
          if (diff !== 0) return diff;
          return a.categoryTitle.localeCompare(b.categoryTitle, 'pt-BR', { sensitivity: 'base' });
        });
      }
      const totalCount = items.length + childrenTotal;
      if (hideEmpty && totalCount === 0) {
        return null;
      }
      return {
        categoryId: node.category.docIdHex,
        categoryTitle: node.category.title,
        depth: node.depth,
        items,
        totalCount,
        children: builtChildren,
      };
    };

    const tree = buildCategoryTree(projection.categories, (a, b) => {
      if (catSortMode === 'recent') {
        const diff = b.timestampMs - a.timestampMs;
        if (diff !== 0) return diff;
      }
      return a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' });
    });

    const rootGroups: CategoryGroup[] = [];
    for (const root of tree) {
      const built = toGroup(root);
      if (built) rootGroups.push(built);
    }
    if (catSortMode === 'active') {
      rootGroups.sort((a, b) => {
        const diff = b.totalCount - a.totalCount;
        if (diff !== 0) return diff;
        return a.categoryTitle.localeCompare(b.categoryTitle, 'pt-BR', { sensitivity: 'base' });
      });
    }

    groups.push(...rootGroups);
    return groups;
  }, [activeTab, catSortMode, projection, searchQuery, visibleItems]);

  const hasSearch = searchQuery.trim().length > 0;
  const emptyCopy = getEmptyCopy(activeTab, hasSearch);
  const isEmptyList = categoryGroups.length === 0;

  const subjectLookup = useMemo(() => {
    const byScope = new Map<string, { readonly title: string; readonly categoryId: string }>();
    if (!projection) {
      return byScope;
    }
    const knownCatIds = new Set(projection.categories.map((c) => c.docIdHex));
    for (const subj of projection.subjects) {
      if (hiddenDocIds?.has(subj.docIdHex)) {
        continue;
      }
      const catId =
        subj.categoryHashHex && knownCatIds.has(subj.categoryHashHex)
          ? subj.categoryHashHex
          : GENERAL_CATEGORY_ID;
      byScope.set(subj.scope, { title: subj.title, categoryId: catId });
    }
    return byScope;
  }, [hiddenDocIds, projection]);

  const draftScopes = useMemo(() => new Set(localDrafts.map((d) => d.subjectScope)), [localDrafts]);

  const visibleDrafts = useMemo(() => {
    if (!projection || localDrafts.length === 0) {
      return [];
    }
    const needle = searchQuery.trim().toLowerCase();
    return localDrafts.filter((draft) => {
      const subj = subjectLookup.get(draft.subjectScope);
      if (!subj) {
        return false;
      }
      if (!needle) {
        return true;
      }
      return (
        draft.title.toLowerCase().includes(needle) || subj.title.toLowerCase().includes(needle)
      );
    });
  }, [localDrafts, projection, searchQuery, subjectLookup]);

  const showDraftsSection = visibleDrafts.length > 0 && Boolean(onOpenDraft);

  return (
    <div className="subview-frame">
      <header className="channel-topbar">
        <div className="channel-topbar__left flex-1 min-w-0">
          {sidebarCollapsed && (
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleSidebar}
              title="Mostrar barra lateral"
              aria-label="Mostrar barra lateral"
            >
              <MaterialIcon name="menu" />
            </button>
          )}
          <CommunitySwitcherSheet
            communities={communities}
            selectedCommunityId={selectedCommunityId}
            selectedCommunityTitle={communityTitle}
            onSelectCommunity={onSelectCommunity}
            onNavigate={onNavigate}
          />
        </div>
      </header>

      <div
        className="subview-scroll home-list-surface pb-28"
        onTouchStart={handleSurfaceTouchStart}
        onTouchMove={handleSurfaceTouchMove}
        onTouchEnd={handleSurfaceTouchEnd}
        onTouchCancel={handleSurfaceTouchCancel}
      >
        {searchOpen && (
          <div className="home-search-bar">
            <input
              type="search"
              className="home-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar assunto, categoria ou proposta..."
              aria-label="Buscar assunto, categoria ou proposta"
              autoFocus
            />
          </div>
        )}

        <div className="home-filter-pills" role="tablist" aria-label="Filtros de assuntos">
          {FILTER_TABS.map((tab) => {
            const count = tabCounts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-label={`${tab.label} (${count})`}
                title={tab.label}
                className={
                  activeTab === tab.id
                    ? 'home-filter-pill home-filter-pill--active'
                    : 'home-filter-pill'
                }
                onClick={() => setActiveTab(tab.id)}
              >
                <span className="home-filter-pill__icon">
                  <MaterialIcon name={tab.icon} />
                </span>
                <span
                  className={
                    count === 0
                      ? 'home-filter-pill__badge home-filter-pill__badge--zero'
                      : 'home-filter-pill__badge'
                  }
                >
                  {count}
                </span>
                {activeTab === tab.id && (
                  <span className="home-filter-pill__label">{tab.label}</span>
                )}
              </button>
            );
          })}
        </div>

        {!projection ? (
          <div className="empty-state">
            <MaterialIcon name="sync" />
            <p className="md-body-medium">Carregando início da comunidade...</p>
          </div>
        ) : evaluatedItems.length === 0 && !showDraftsSection ? (
          <div className="empty-state">
            <MaterialIcon name="forum" />
            <h2 className="md-title-medium">Nenhum assunto nesta comunidade ainda</h2>
            <p className="md-body-medium">Abra o primeiro assunto para iniciar as deliberações.</p>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() =>
                onRequestNewSubject(
                  resolveDefaultCategoryId(communityId, categoryGroups, expandedCats),
                )
              }
            >
              <MaterialIcon name="add" />
              <span>Criar primeiro assunto</span>
            </button>
          </div>
        ) : isEmptyList && !showDraftsSection ? (
          <div className="empty-state">
            <MaterialIcon name={emptyCopy.icon} />
            <h2 className="md-title-medium">{emptyCopy.title}</h2>
            <p className="md-body-medium">{emptyCopy.body}</p>
            {hasSearch && (
              <button
                type="button"
                className="btn btn--outlined"
                onClick={() => setSearchQuery('')}
              >
                <MaterialIcon name="close" />
                <span>Limpar busca</span>
              </button>
            )}
          </div>
        ) : (
          <div>
            {showDraftsSection && onOpenDraft && (
              <section
                className="slack-category-section home-cat-section"
                aria-label="Meus Rascunhos"
              >
                <button
                  type="button"
                  className="slack-category-header"
                  aria-expanded={draftsExpanded}
                  onClick={() => setDraftsExpanded((prev) => !prev)}
                >
                  <MaterialIcon
                    name="chevron_right"
                    className={
                      draftsExpanded
                        ? 'home-cat-chevron home-cat-chevron--expanded'
                        : 'home-cat-chevron'
                    }
                  />
                  <span className="slack-category-header__title">Meus Rascunhos</span>
                  <span className="slack-category-header__count">{visibleDrafts.length}</span>
                </button>
                {draftsExpanded &&
                  visibleDrafts.map((draft) => {
                    const subj = subjectLookup.get(draft.subjectScope)!;
                    return (
                      <div key={draft.draftId} className="slack-row home-draft-row">
                        <button
                          type="button"
                          className="home-draft-row__main"
                          disabled={busy}
                          onClick={() =>
                            onOpenDraft(subj.categoryId, draft.subjectScope, draft.draftId)
                          }
                        >
                          <div className="slack-row__header">
                            <span className="slack-row__title home-draft-row__title">
                              {draft.title.trim() || 'Rascunho sem título'}
                            </span>
                          </div>
                          <div className="slack-row__meta">
                            <span className="slack-row__category">{subj.title}</span>
                            <span>Salvo {formatDraftUpdatedAt(draft.updatedAtMs)}</span>
                          </div>
                        </button>
                        {onDeleteDraft && (
                          <button
                            type="button"
                            className="icon-btn home-draft-row__delete"
                            disabled={busy}
                            aria-label="Descartar rascunho"
                            title="Descartar rascunho"
                            onClick={() => onDeleteDraft(draft.draftId)}
                          >
                            <MaterialIcon name="delete" className="gov-icon-xs" />
                          </button>
                        )}
                      </div>
                    );
                  })}
              </section>
            )}

            {(() => {
              const hasSavedExpandState = Object.keys(expandedCats).length > 0;
              const autoOpenRootId = !hasSavedExpandState
                ? (categoryGroups.find((g) => g.totalCount > 0)?.categoryId ??
                  categoryGroups[0]?.categoryId)
                : undefined;

              const renderCategoryNode = (group: CategoryGroup) => {
                const isExpanded = hasSearch
                  ? true
                  : hasSavedExpandState
                    ? (expandedCats[group.categoryId] ?? false)
                    : group.categoryId === autoOpenRootId;
                const isCollapsed = !isExpanded;
                const rows = isCollapsed ? [] : group.items;
                const appearance = folderAppearances[group.categoryId];
                const folderIcon = appearance?.icon ?? (appearance?.color ? 'folder_open' : null);
                return (
                  <section
                    key={group.categoryId}
                    data-depth={Math.min(group.depth, 2)}
                    className={
                      isExpanded
                        ? 'slack-category-section home-cat-section home-cat-section--expanded'
                        : 'slack-category-section home-cat-section'
                    }
                  >
                    <div className="slack-category-header-row">
                      <button
                        type="button"
                        className="slack-category-header"
                        aria-expanded={!isCollapsed}
                        onClick={() => {
                          saveLastCategoryId(communityId, group.categoryId);
                          setExpandedCats((prev) => {
                            const base = hasSavedExpandState
                              ? prev
                              : autoOpenRootId
                                ? { [autoOpenRootId]: true }
                                : {};
                            const currentlyExpanded = base[group.categoryId] ?? false;
                            const next = {
                              ...base,
                              [group.categoryId]: !currentlyExpanded,
                            };
                            saveExpandedCats(communityId, next);
                            return next;
                          });
                        }}
                      >
                        <MaterialIcon
                          name="chevron_right"
                          className={
                            isCollapsed
                              ? 'home-cat-chevron'
                              : 'home-cat-chevron home-cat-chevron--expanded'
                          }
                        />
                        {folderIcon && (
                          <span
                            className="home-cat-custom-icon"
                            style={appearance?.color ? { color: appearance.color } : undefined}
                          >
                            <MaterialIcon name={folderIcon} />
                          </span>
                        )}
                        <span className="slack-category-header__title">{group.categoryTitle}</span>
                        <span className="slack-category-header__count">{group.totalCount}</span>
                      </button>
                      <button
                        type="button"
                        className="home-cat-customize-btn"
                        title={`Personalizar ${group.categoryTitle}`}
                        aria-label={`Personalizar ${group.categoryTitle}`}
                        onClick={() =>
                          setEditingFolder({
                            categoryId: group.categoryId,
                            categoryTitle: group.categoryTitle,
                          })
                        }
                      >
                        <MaterialIcon name="edit" className="gov-icon-xs" />
                      </button>
                    </div>
                    {!isCollapsed && (group.children.length > 0 || rows.length > 0) && (
                      <div className="home-cat-body">
                        {group.children.length > 0 && (
                          <div
                            className={
                              group.depth < 4
                                ? 'home-cat-children home-cat-children--indented'
                                : 'home-cat-children'
                            }
                          >
                            {group.children.map(renderCategoryNode)}
                          </div>
                        )}
                        {rows.map((item) => (
                          <SubjectRow
                            key={item.subject.docIdHex}
                            item={item}
                            hasLocalDraft={draftScopes.has(item.subject.scope)}
                            onOpenSubject={(catId, scope) => {
                              saveLastCategoryId(communityId, catId);
                              onOpenSubject(catId, scope);
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                );
              };

              return categoryGroups.map(renderCategoryNode);
            })()}
          </div>
        )}
      </div>

      <div className="workshop-corner-docks" aria-label="Ações da comunidade">
        <button
          type="button"
          className={
            searchOpen ? 'workshop-corner-btn workshop-corner-btn--active' : 'workshop-corner-btn'
          }
          onClick={() =>
            setSearchOpen((prev) => {
              if (prev) setSearchQuery('');
              return !prev;
            })
          }
          aria-label={searchOpen ? 'Fechar busca' : 'Buscar assuntos'}
          aria-expanded={searchOpen}
          title={searchOpen ? 'Fechar busca' : 'Buscar assuntos'}
        >
          <MaterialIcon name={searchOpen ? 'search_off' : 'search'} />
        </button>

        <button
          type="button"
          className="workshop-corner-btn"
          disabled={busy || !projection}
          onClick={onRequestNewCategory}
          aria-label="Nova categoria"
          title="Nova categoria"
        >
          <MaterialIcon name="create_new_folder" />
        </button>

        <div ref={sortMenuRef} className="relative">
          {sortMenuOpen && (
            <div
              role="menu"
              aria-label="Ordenar pastas"
              className="absolute bottom-full right-0 mb-2 min-w-40 rounded-xl border border-border-subtle bg-[#ffffff] p-1 shadow-lg"
            >
              {CAT_SORT_ORDER.map((mode) => {
                const isSelected = catSortMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium ${
                      isSelected
                        ? 'bg-surface-muted text-fg'
                        : 'text-fg-muted hover:bg-surface-muted'
                    }`}
                    onClick={() => {
                      setCatSortMode(mode);
                      setSortMenuOpen(false);
                      try {
                        globalThis.localStorage?.setItem(CAT_SORT_STORAGE_KEY, mode);
                      } catch {
                        // ignore storage errors
                      }
                    }}
                  >
                    <span>{CAT_SORT_LABELS[mode]}</span>
                    {isSelected && <MaterialIcon name="check" className="gov-icon-xs" />}
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            className={
              sortMenuOpen
                ? 'workshop-corner-btn workshop-corner-btn--active'
                : 'workshop-corner-btn'
            }
            onClick={() => setSortMenuOpen((prev) => !prev)}
            title={`Ordenar pastas: ${CAT_SORT_LABELS[catSortMode]}`}
            aria-label={`Ordenar pastas: ${CAT_SORT_LABELS[catSortMode]}`}
            aria-expanded={sortMenuOpen}
          >
            <MaterialIcon name="sort" />
          </button>
        </div>

        <button
          type="button"
          className="workshop-corner-btn workshop-corner-btn--primary"
          disabled={busy || !projection}
          onClick={() =>
            onRequestNewSubject(resolveDefaultCategoryId(communityId, categoryGroups, expandedCats))
          }
          title="Novo assunto"
          aria-label="Novo assunto"
        >
          <MaterialIcon name="add" />
        </button>
      </div>

      {editingFolder && (
        <FolderAppearanceDialog
          key={editingFolder.categoryId}
          open
          categoryTitle={editingFolder.categoryTitle}
          initialAppearance={folderAppearances[editingFolder.categoryId] ?? {}}
          onClose={() => setEditingFolder(null)}
          onSave={(appearance) => {
            setFolderAppearances(
              saveFolderAppearance(communityId, editingFolder.categoryId, appearance),
            );
          }}
        />
      )}
    </div>
  );
}
