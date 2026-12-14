import type { CategorySummaryView, SubjectSummaryView } from '@sintetizing/domain';
import type { CommunityRecord } from '@sintetizing/storage';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { flattenCategoryTree } from '../utils/category-tree.js';
import { GENERAL_CATEGORY_ID } from '../utils/format.js';
import type { AppRoute } from '../utils/router.js';
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  getMaxSidebarWidthForViewport,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
} from '../utils/sidebar-preferences.js';
import { AppLink } from './AppLink.js';
import { CommunitySwitcherSheet } from './CommunitySwitcherSheet.js';
import { MaterialIcon } from './MaterialIcon.js';
import { MemberAvatar } from './ui/index.js';

export type AppViewMode =
  | 'feed'
  | 'subjects'
  | 'graph'
  | 'workspace'
  | 'templates'
  | 'files'
  | 'investments'
  | 'members'
  | 'communities'
  | 'profile'
  | 'storage';

export interface NavigationRailProps {
  readonly activeView: AppViewMode;
  readonly isAddingCommunity: boolean;
  readonly communities: readonly CommunityRecord[];
  readonly selectedCommunityId: string | null;
  readonly selectedCommunityTitle: string | null;
  readonly identityName: string;
  readonly identityAvatarSha256?: string | null | undefined;
  readonly syncState: 'idle' | 'syncing' | 'live';
  readonly categories: readonly CategorySummaryView[];
  readonly subjects: readonly SubjectSummaryView[];
  readonly chatSubjectScopes?: ReadonlySet<string> | undefined;
  readonly hiddenDocIds?: ReadonlySet<string> | undefined;
  readonly selectedCategoryId: string;
  readonly selectedSubjectScope: string | null;
  readonly pendingSupportCount: number;
  readonly pendingOrgSuggestionsCount?: number | undefined;
  readonly invtEnabled: boolean;
  readonly pendingInvestmentCount: number;
  readonly hasCommunity: boolean;
  readonly collapsed: boolean;
  readonly width: number;
  readonly busy: boolean;
  readonly onToggleCollapse: () => void;
  readonly onWidthChange: (width: number) => void;
  readonly onResync: () => void;
  readonly notificationsEnabled?: boolean | undefined;
  readonly onOpenSettings?: (() => void) | undefined;
  readonly onOpenNotifications?: (() => void) | undefined;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onSelectCommunity?: (communityId: string) => void;
  readonly onRequestNewCategory: () => void;
  readonly onRequestNewSubject?: (categoryId: string) => void;
  readonly onOpenOrgModal?: (() => void) | undefined;
}

interface IndexedSubject {
  readonly subject: SubjectSummaryView;
  readonly searchText: string;
}

interface CategoryGroup {
  readonly id: string;
  readonly title: string;
  readonly indentedTitle: string;
  readonly depth: number;
  readonly items: readonly IndexedSubject[];
}

const ALL_CATEGORIES_FILTER = '__all__';
const INITIAL_BROWSE_LIMIT = 6;
const INITIAL_SINGLE_CATEGORY_LIMIT = 12;
const INITIAL_SEARCH_LIMIT = 5;
const LOAD_MORE_STEP = 10;
const AUTO_EXPAND_MAX_CATEGORIES = 4;

/** Normalizes text for accent- and case-insensitive sidebar subject search. */
function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function NavigationRail({
  activeView,
  isAddingCommunity,
  communities,
  selectedCommunityId,
  selectedCommunityTitle,
  identityName,
  identityAvatarSha256,
  syncState,
  categories,
  subjects,
  chatSubjectScopes,
  hiddenDocIds,
  selectedCategoryId,
  selectedSubjectScope,
  pendingSupportCount,
  pendingOrgSuggestionsCount = 0,
  invtEnabled,
  pendingInvestmentCount,
  hasCommunity,
  collapsed,
  width,
  busy,
  onToggleCollapse,
  onWidthChange,
  onResync,
  notificationsEnabled = false,
  onOpenSettings,
  onOpenNotifications,
  onNavigate,
  onSelectCommunity,
  onRequestNewCategory,
  onRequestNewSubject,
  onOpenOrgModal,
}: NavigationRailProps) {
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [isResizing, setIsResizing] = useState(false);
  const dragStartRef = useRef<{
    readonly startX: number;
    readonly startWidth: number;
  } | null>(null);
  const effectiveWidth = dragWidth ?? width;

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState(ALL_CATEGORIES_FILTER);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const [categoryExpandedOverrides, setCategoryExpandedOverrides] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const [searchExpandedOverrides, setSearchExpandedOverrides] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const [browseVisibleCounts, setBrowseVisibleCounts] = useState<Readonly<Record<string, number>>>(
    {},
  );
  const [searchVisibleCounts, setSearchVisibleCounts] = useState<Readonly<Record<string, number>>>(
    {},
  );

  const deferredSearchQuery = useDeferredValue(searchQuery);
  const normalizedQuery = useMemo(
    () => normalizeSearchText(deferredSearchQuery),
    [deferredSearchQuery],
  );
  const isSearchActive = normalizedQuery.length > 0;
  const isCategoryFiltered = categoryFilter !== ALL_CATEGORIES_FILTER;
  const hasActiveFilter = isSearchActive || isCategoryFiltered;

  // Handle pointer drag resizing on the sidebar right edge.
  useEffect(() => {
    if (!isResizing) {
      return;
    }
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    let latestWidth = dragStartRef.current?.startWidth ?? width;

    const handlePointerMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) {
        return;
      }
      const maxAllowed = getMaxSidebarWidthForViewport();
      const nextWidth = clampSidebarWidth(
        start.startWidth + (e.clientX - start.startX),
        maxAllowed,
      );
      latestWidth = nextWidth;
      setDragWidth(nextWidth);
    };

    const finishResize = () => {
      dragStartRef.current = null;
      setIsResizing(false);
      setDragWidth(null);
      onWidthChange(latestWidth);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);

    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
    };
  }, [isResizing, onWidthChange, width]);

  // Reset sidebar filters and pagination when switching communities.
  useEffect(() => {
    setSearchQuery('');
    setCategoryFilter(ALL_CATEGORIES_FILTER);
    setCategoryMenuOpen(false);
    setCategoryExpandedOverrides({});
    setSearchExpandedOverrides({});
    setBrowseVisibleCounts({});
    setSearchVisibleCounts({});
  }, [selectedCommunityId]);

  // Close category filter popover on outside click or Escape.
  useEffect(() => {
    if (!categoryMenuOpen) {
      return;
    }
    const handlePointerDown = (e: PointerEvent) => {
      if (
        filterMenuRef.current &&
        e.target instanceof Node &&
        !filterMenuRef.current.contains(e.target)
      ) {
        setCategoryMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCategoryMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [categoryMenuOpen]);

  // Reset search pagination and temporary search expansion when query or category filter changes.
  useEffect(() => {
    setSearchExpandedOverrides({});
    setSearchVisibleCounts({});
  }, [normalizedQuery, categoryFilter]);

  // Reset category filter if the selected category no longer exists in projection.
  useEffect(() => {
    if (
      categoryFilter !== ALL_CATEGORIES_FILTER &&
      categoryFilter !== GENERAL_CATEGORY_ID &&
      !categories.some((cat) => cat.docIdHex === categoryFilter)
    ) {
      setCategoryFilter(ALL_CATEGORIES_FILTER);
    }
  }, [categories, categoryFilter]);

  // Keep the active workspace category expanded when navigating directly to a subject or category.
  const activeWorkspaceCategoryId = activeView === 'workspace' ? selectedCategoryId : null;
  useEffect(() => {
    if (!activeWorkspaceCategoryId) {
      return;
    }
    setCategoryExpandedOverrides((prev) =>
      prev[activeWorkspaceCategoryId] === true
        ? prev
        : { ...prev, [activeWorkspaceCategoryId]: true },
    );
  }, [activeWorkspaceCategoryId, selectedSubjectScope]);

  const indexedSubjects = useMemo(() => {
    const result: IndexedSubject[] = [];
    for (const subj of subjects) {
      if (hiddenDocIds?.has(subj.docIdHex) && subj.scope !== selectedSubjectScope) {
        continue;
      }
      result.push({
        subject: subj,
        searchText: normalizeSearchText(`${subj.title} ${subj.body}`),
      });
    }
    return result;
  }, [subjects, hiddenDocIds, selectedSubjectScope]);

  const baseGroups = useMemo<readonly CategoryGroup[]>(() => {
    const knownCategoryIds = new Set(categories.map((c) => c.docIdHex));
    const generalItems: IndexedSubject[] = [];
    const byCategory = new Map<string, IndexedSubject[]>();

    for (const item of indexedSubjects) {
      const catHash = item.subject.categoryHashHex;
      if (!catHash || !knownCategoryIds.has(catHash)) {
        generalItems.push(item);
        continue;
      }
      const list = byCategory.get(catHash);
      if (list) {
        list.push(item);
      } else {
        byCategory.set(catHash, [item]);
      }
    }

    const orderedCategories = flattenCategoryTree(categories);
    return [
      {
        id: GENERAL_CATEGORY_ID,
        title: 'Geral',
        indentedTitle: 'Geral',
        depth: 0,
        items: generalItems,
      },
      ...orderedCategories.map((node) => ({
        id: node.category.docIdHex,
        title: node.category.title,
        indentedTitle: node.indentedTitle,
        depth: node.depth,
        items: byCategory.get(node.category.docIdHex) ?? [],
      })),
    ];
  }, [categories, indexedSubjects]);

  const filteredGroups = useMemo<readonly CategoryGroup[]>(() => {
    const scopedGroups = isCategoryFiltered
      ? baseGroups.filter((group) => group.id === categoryFilter)
      : baseGroups;

    if (!isSearchActive) {
      return scopedGroups;
    }

    const matched: CategoryGroup[] = [];
    for (const group of scopedGroups) {
      const matchingItems = group.items.filter((item) => item.searchText.includes(normalizedQuery));
      if (matchingItems.length > 0) {
        matched.push({
          id: group.id,
          title: group.title,
          indentedTitle: group.indentedTitle,
          depth: group.depth,
          items: matchingItems,
        });
      }
    }
    return matched;
  }, [baseGroups, categoryFilter, isCategoryFiltered, isSearchActive, normalizedQuery]);

  const totalMatchingSubjects = useMemo(
    () => filteredGroups.reduce((sum, group) => sum + group.items.length, 0),
    [filteredGroups],
  );

  const firstNonEmptyGroupId = useMemo(
    () => baseGroups.find((g) => g.items.length > 0)?.id ?? GENERAL_CATEGORY_ID,
    [baseGroups],
  );

  const isGroupExpanded = (group: CategoryGroup): boolean => {
    if (hasActiveFilter) {
      return searchExpandedOverrides[group.id] ?? true;
    }
    const override = categoryExpandedOverrides[group.id];
    if (override !== undefined) {
      return override;
    }
    if (activeView === 'workspace' && selectedCategoryId === group.id) {
      return true;
    }
    if (baseGroups.length <= AUTO_EXPAND_MAX_CATEGORIES) {
      return (
        group.items.length > 0 || (group.id === GENERAL_CATEGORY_ID && indexedSubjects.length === 0)
      );
    }
    return group.id === firstNonEmptyGroupId;
  };

  const toggleCategoryExpand = (group: CategoryGroup) => {
    const currentlyExpanded = isGroupExpanded(group);
    if (hasActiveFilter) {
      setSearchExpandedOverrides((prev) => ({
        ...prev,
        [group.id]: !currentlyExpanded,
      }));
      return;
    }
    setCategoryExpandedOverrides((prev) => ({
      ...prev,
      [group.id]: !currentlyExpanded,
    }));
  };

  const handleLoadMore = (categoryId: string, currentVisible: number) => {
    const nextLimit = currentVisible + LOAD_MORE_STEP;
    if (isSearchActive) {
      setSearchVisibleCounts((prev) => ({
        ...prev,
        [categoryId]: nextLimit,
      }));
      return;
    }
    setBrowseVisibleCounts((prev) => ({
      ...prev,
      [categoryId]: nextLimit,
    }));
  };

  const handleShowLess = (categoryId: string) => {
    if (isSearchActive) {
      setSearchVisibleCounts((prev) => {
        const next = { ...prev };
        delete next[categoryId];
        return next;
      });
      return;
    }
    setBrowseVisibleCounts((prev) => {
      const next = { ...prev };
      delete next[categoryId];
      return next;
    });
  };

  const activeCategoryTitle = useMemo(() => {
    if (!isCategoryFiltered) {
      return null;
    }
    return baseGroups.find((g) => g.id === categoryFilter)?.title ?? null;
  }, [baseGroups, categoryFilter, isCategoryFiltered]);

  const clearFilters = () => {
    setSearchQuery('');
    setCategoryFilter(ALL_CATEGORIES_FILTER);
    setCategoryMenuOpen(false);
  };

  const syncLabel =
    syncState === 'live' ? 'Conectado' : syncState === 'syncing' ? 'Sincronizando...' : 'Offline';

  return (
    <>
      <div
        className={collapsed ? 'sidebar-backdrop sidebar-backdrop--collapsed' : 'sidebar-backdrop'}
        onClick={onToggleCollapse}
        aria-hidden="true"
      />

      <div
        className={collapsed ? 'discord-nav discord-nav--collapsed' : 'discord-nav'}
        aria-label="Navegação principal"
        aria-hidden={collapsed || undefined}
      >
        {/* Sidebar de Assuntos da Comunidade Ativa */}
        <aside
          className={isResizing ? 'channel-sidebar channel-sidebar--resizing' : 'channel-sidebar'}
          style={{ width: `${effectiveWidth}px` }}
          aria-label="Assuntos da comunidade"
        >
          {/* Topo: Seletor de comunidade estilo Slack + Recolher */}
          <div className="sidebar-header">
            <CommunitySwitcherSheet
              communities={communities}
              selectedCommunityId={selectedCommunityId}
              selectedCommunityTitle={selectedCommunityTitle}
              isAddingCommunity={isAddingCommunity}
              onSelectCommunity={onSelectCommunity}
              onNavigate={onNavigate}
              className="sidebar-community-btn"
            />

            <div className="sidebar-header__actions">
              <button
                type="button"
                className="icon-btn"
                onClick={onToggleCollapse}
                title="Recolher barra lateral"
                aria-label="Recolher barra lateral"
              >
                <MaterialIcon name="menu_open" />
              </button>
            </div>
          </div>

          {hasCommunity && selectedCommunityId ? (
            <>
              {/* Navegação principal fixa acima da árvore rolável */}
              <div className="sidebar-primary-nav" aria-label="Seções da comunidade">
                <AppLink
                  to={{ kind: 'feed', communityId: selectedCommunityId }}
                  onNavigate={onNavigate}
                  className={
                    activeView === 'feed'
                      ? 'sidebar-feed-btn sidebar-feed-btn--active'
                      : 'sidebar-feed-btn'
                  }
                  aria-current={activeView === 'feed' ? 'page' : undefined}
                >
                  <MaterialIcon name="dynamic_feed" filled={activeView === 'feed'} />
                  <span className="tree-channel__title">Início</span>
                  {pendingSupportCount > 0 && (
                    <span
                      className="tree-badge gov-tabular"
                      title={`${pendingSupportCount} assunto(s) aguardando seu apoio`}
                    >
                      {pendingSupportCount}
                    </span>
                  )}
                </AppLink>

                <AppLink
                  to={{
                    kind: 'graph',
                    communityId: selectedCommunityId,
                    categoryId: null,
                    subjectScope: null,
                  }}
                  onNavigate={onNavigate}
                  className={
                    activeView === 'graph'
                      ? 'sidebar-feed-btn sidebar-feed-btn--active'
                      : 'sidebar-feed-btn'
                  }
                  aria-current={activeView === 'graph' ? 'page' : undefined}
                >
                  <MaterialIcon name="hub" filled={activeView === 'graph'} />
                  <span className="tree-channel__title">Grafo</span>
                </AppLink>

                <AppLink
                  to={{
                    kind: 'templates',
                    communityId: selectedCommunityId,
                    categoryId: null,
                    templateId: null,
                  }}
                  onNavigate={onNavigate}
                  className={
                    activeView === 'templates'
                      ? 'sidebar-feed-btn sidebar-feed-btn--active'
                      : 'sidebar-feed-btn'
                  }
                  aria-current={activeView === 'templates' ? 'page' : undefined}
                >
                  <MaterialIcon name="edit_note" filled={activeView === 'templates'} />
                  <span className="tree-channel__title">Modelos</span>
                </AppLink>

                <AppLink
                  to={{
                    kind: 'files',
                    communityId: selectedCommunityId,
                  }}
                  onNavigate={onNavigate}
                  className={
                    activeView === 'files'
                      ? 'sidebar-feed-btn sidebar-feed-btn--active'
                      : 'sidebar-feed-btn'
                  }
                  aria-current={activeView === 'files' ? 'page' : undefined}
                >
                  <MaterialIcon name="folder_open" filled={activeView === 'files'} />
                  <span className="tree-channel__title">Arquivos</span>
                </AppLink>

                {(invtEnabled || activeView === 'investments') && (
                  <AppLink
                    to={{
                      kind: 'investments',
                      communityId: selectedCommunityId,
                    }}
                    onNavigate={onNavigate}
                    className={
                      activeView === 'investments'
                        ? 'sidebar-feed-btn sidebar-feed-btn--active'
                        : 'sidebar-feed-btn'
                    }
                    aria-current={activeView === 'investments' ? 'page' : undefined}
                  >
                    <MaterialIcon
                      name="account_balance_wallet"
                      filled={activeView === 'investments'}
                    />
                    <span className="tree-channel__title">Investimentos</span>
                    {pendingInvestmentCount > 0 && (
                      <span
                        className="tree-badge gov-tabular"
                        title={`${pendingInvestmentCount} registro(s) aguardando apoio`}
                      >
                        {pendingInvestmentCount}
                      </span>
                    )}
                  </AppLink>
                )}

                <AppLink
                  to={{ kind: 'members', communityId: selectedCommunityId }}
                  onNavigate={onNavigate}
                  className={
                    activeView === 'members'
                      ? 'sidebar-feed-btn sidebar-feed-btn--active'
                      : 'sidebar-feed-btn'
                  }
                  title="Membros, status na comunidade, picks, propostas e convites"
                  aria-current={activeView === 'members' ? 'page' : undefined}
                >
                  <MaterialIcon name="groups" filled={activeView === 'members'} />
                  <span className="tree-channel__title">Membros</span>
                </AppLink>

                <AppLink
                  to={{ kind: 'community-settings', communityId: selectedCommunityId }}
                  onNavigate={onNavigate}
                  className={
                    activeView === 'communities' && !isAddingCommunity
                      ? 'sidebar-feed-btn sidebar-feed-btn--active'
                      : 'sidebar-feed-btn'
                  }
                  title="Regras e sincronização da comunidade"
                  aria-current={
                    activeView === 'communities' && !isAddingCommunity ? 'page' : undefined
                  }
                >
                  <MaterialIcon
                    name="gavel"
                    filled={activeView === 'communities' && !isAddingCommunity}
                  />
                  <span className="tree-channel__title">Governança</span>
                </AppLink>
              </div>

              {/* Controles de Assuntos: Título e Pesquisa com filtro de categoria integrado */}
              <div className="sidebar-controls">
                <div className="sidebar-section-header">
                  <span className="sidebar-section-title">Assuntos</span>
                  <div className="flex items-center gap-1">
                    {onOpenOrgModal && (
                      <button
                        type="button"
                        className="icon-btn icon-btn--xs relative"
                        onClick={onOpenOrgModal}
                        disabled={busy}
                        title={
                          pendingOrgSuggestionsCount > 0
                            ? `Organizar pastas (${pendingOrgSuggestionsCount} sugestões pendentes)`
                            : 'Organizar pastas e assuntos'
                        }
                        aria-label="Organizar pastas e assuntos"
                      >
                        <MaterialIcon name="account_tree" />
                        {pendingOrgSuggestionsCount > 0 && (
                          <span className="nav-badge gov-tabular">
                            {pendingOrgSuggestionsCount}
                          </span>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn icon-btn--xs"
                      onClick={onRequestNewCategory}
                      disabled={busy}
                      title="Nova categoria"
                      aria-label="Criar nova categoria"
                    >
                      <MaterialIcon name="add" />
                    </button>
                  </div>
                </div>

                <div ref={filterMenuRef} className="sidebar-search-wrap">
                  <div className="sidebar-search">
                    <MaterialIcon name="search" />
                    <input
                      type="search"
                      className="sidebar-search__input"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' && searchQuery) {
                          e.stopPropagation();
                          setSearchQuery('');
                        }
                      }}
                      placeholder={
                        activeCategoryTitle
                          ? `Buscar em ${activeCategoryTitle}...`
                          : 'Buscar assuntos...'
                      }
                      aria-label="Pesquisar assuntos"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        className="icon-btn icon-btn--xs sidebar-search__action"
                        onClick={() => setSearchQuery('')}
                        title="Limpar pesquisa"
                        aria-label="Limpar pesquisa"
                      >
                        <MaterialIcon name="close" />
                      </button>
                    )}
                    {categories.length > 0 && (
                      <button
                        type="button"
                        className={
                          isCategoryFiltered || categoryMenuOpen
                            ? 'icon-btn icon-btn--xs sidebar-search__action sidebar-search__filter--active'
                            : 'icon-btn icon-btn--xs sidebar-search__action'
                        }
                        onClick={() => setCategoryMenuOpen((prev) => !prev)}
                        aria-haspopup="listbox"
                        aria-expanded={categoryMenuOpen}
                        title={
                          activeCategoryTitle
                            ? `Categoria: ${activeCategoryTitle}`
                            : 'Filtrar por categoria'
                        }
                        aria-label="Filtrar por categoria"
                      >
                        <MaterialIcon name="filter_list" />
                      </button>
                    )}
                  </div>

                  {categoryMenuOpen && categories.length > 0 && (
                    <div
                      className="sidebar-filter-menu"
                      role="listbox"
                      aria-label="Filtrar por categoria"
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={!isCategoryFiltered}
                        className={
                          !isCategoryFiltered
                            ? 'sidebar-filter-menu__item sidebar-filter-menu__item--active'
                            : 'sidebar-filter-menu__item'
                        }
                        onClick={() => {
                          setCategoryFilter(ALL_CATEGORIES_FILTER);
                          setCategoryMenuOpen(false);
                        }}
                      >
                        <span className="sidebar-filter-menu__label">Todas as categorias</span>
                      </button>

                      {baseGroups.map((group) => {
                        const isSelected = categoryFilter === group.id;
                        return (
                          <button
                            key={group.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            className={
                              isSelected
                                ? 'sidebar-filter-menu__item sidebar-filter-menu__item--active'
                                : 'sidebar-filter-menu__item'
                            }
                            onClick={() => {
                              setCategoryFilter(group.id);
                              setCategoryMenuOpen(false);
                            }}
                          >
                            <span className="sidebar-filter-menu__label">
                              {group.indentedTitle}
                            </span>
                            <span className="sidebar-filter-menu__count gov-tabular">
                              {group.items.length}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {hasActiveFilter && (
                  <div className="sidebar-filter-status">
                    <span className="sidebar-filter-status__text gov-tabular">
                      {isCategoryFiltered && activeCategoryTitle
                        ? isSearchActive
                          ? `${activeCategoryTitle} · ${totalMatchingSubjects}`
                          : activeCategoryTitle
                        : `${totalMatchingSubjects} ${
                            totalMatchingSubjects === 1 ? 'resultado' : 'resultados'
                          }`}
                    </span>
                    <button
                      type="button"
                      className="sidebar-filter-status__clear"
                      onClick={clearFilters}
                    >
                      Limpar
                    </button>
                  </div>
                )}
              </div>

              {/* Árvore rolável de Categorias e Assuntos */}
              <div className="sidebar-tree" aria-label="Categorias e assuntos">
                {filteredGroups.length === 0 ? (
                  <div className="sidebar-tree-empty">
                    <MaterialIcon name="search_off" />
                    <p className="sidebar-tree-empty__text">
                      Nenhum assunto encontrado para os filtros atuais.
                    </p>
                    <button
                      type="button"
                      className="sidebar-tree-empty__btn"
                      onClick={clearFilters}
                    >
                      Limpar filtros
                    </button>
                  </div>
                ) : (
                  <div className="tree-list">
                    {filteredGroups.map((group) => {
                      const expanded = isGroupExpanded(group);
                      const isCatActive =
                        activeView === 'workspace' && selectedCategoryId === group.id;
                      const containsSelectedSubject =
                        activeView === 'workspace' &&
                        selectedSubjectScope !== null &&
                        group.items.some((item) => item.subject.scope === selectedSubjectScope);

                      const defaultInitialLimit = isSearchActive
                        ? INITIAL_SEARCH_LIMIT
                        : isCategoryFiltered
                          ? INITIAL_SINGLE_CATEGORY_LIMIT
                          : INITIAL_BROWSE_LIMIT;
                      const storedLimit = isSearchActive
                        ? searchVisibleCounts[group.id]
                        : browseVisibleCounts[group.id];
                      const baseLimit = storedLimit ?? defaultInitialLimit;
                      const activeIndex = selectedSubjectScope
                        ? group.items.findIndex(
                            (item) => item.subject.scope === selectedSubjectScope,
                          )
                        : -1;
                      const effectiveLimit =
                        activeIndex >= 0 ? Math.max(baseLimit, activeIndex + 1) : baseLimit;

                      const visibleItems = group.items.slice(0, effectiveLimit);
                      const remainingCount = Math.max(0, group.items.length - visibleItems.length);
                      const canShowLess =
                        storedLimit !== undefined &&
                        storedLimit > defaultInitialLimit &&
                        activeIndex < defaultInitialLimit;
                      const panelId = `sidebar-cat-${group.id}`;

                      return (
                        <div
                          key={group.id}
                          className="tree-group"
                          style={
                            group.depth > 0
                              ? { paddingLeft: `${Math.min(group.depth, 5) * 12}px` }
                              : undefined
                          }
                        >
                          <div className="tree-category-row">
                            <button
                              type="button"
                              className={
                                isCatActive || containsSelectedSubject
                                  ? 'tree-category-toggle tree-category-toggle--active'
                                  : 'tree-category-toggle'
                              }
                              onClick={() => toggleCategoryExpand(group)}
                              aria-expanded={expanded}
                              aria-controls={panelId}
                              title={
                                expanded ? `Recolher ${group.title}` : `Expandir ${group.title}`
                              }
                            >
                              <span
                                className={
                                  expanded
                                    ? 'tree-category-toggle__chevron tree-category-toggle__chevron--expanded'
                                    : 'tree-category-toggle__chevron'
                                }
                                aria-hidden="true"
                              >
                                <MaterialIcon name="chevron_right" />
                              </span>
                              <span className="tree-category-name">{group.title}</span>
                              <span className="tree-category-count gov-tabular">
                                {group.items.length}
                              </span>
                            </button>

                            <AppLink
                              to={{
                                kind: 'workspace',
                                communityId: selectedCommunityId,
                                categoryId: group.id,
                                subjectScope: null,
                                proposalId: null,
                                newSubject: true,
                              }}
                              onNavigate={onNavigate}
                              className="icon-btn icon-btn--xs tree-category-add"
                              title={`Novo assunto em ${group.title}`}
                              aria-label={`Novo assunto em ${group.title}`}
                            >
                              <MaterialIcon name="add" />
                            </AppLink>
                          </div>

                          {expanded && (
                            <div id={panelId} className="tree-channels">
                              {group.items.length === 0 ? (
                                onRequestNewSubject ? (
                                  <button
                                    type="button"
                                    className="tree-empty-btn"
                                    disabled={busy}
                                    onClick={() => onRequestNewSubject(group.id)}
                                  >
                                    <MaterialIcon name="add" />
                                    <span>Novo assunto</span>
                                  </button>
                                ) : (
                                  <AppLink
                                    to={{
                                      kind: 'workspace',
                                      communityId: selectedCommunityId,
                                      categoryId: group.id,
                                      subjectScope: null,
                                      proposalId: null,
                                      newSubject: true,
                                    }}
                                    onNavigate={onNavigate}
                                    className="tree-empty-btn"
                                  >
                                    <MaterialIcon name="add" />
                                    <span>Criar assunto</span>
                                  </AppLink>
                                )
                              ) : (
                                <>
                                  {visibleItems.map(({ subject: subj }) => {
                                    const isSelected =
                                      activeView === 'workspace' &&
                                      selectedSubjectScope === subj.scope;
                                    const hasChat = chatSubjectScopes?.has(subj.scope) ?? false;
                                    return (
                                      <AppLink
                                        key={subj.docIdHex}
                                        to={{
                                          kind: 'workspace',
                                          communityId: selectedCommunityId,
                                          categoryId: group.id,
                                          subjectScope: subj.scope,
                                          proposalId: null,
                                          newSubject: false,
                                        }}
                                        onNavigate={onNavigate}
                                        className={
                                          isSelected
                                            ? 'tree-channel tree-channel--active'
                                            : 'tree-channel'
                                        }
                                        title={subj.title}
                                        aria-current={isSelected ? 'page' : undefined}
                                      >
                                        <span className="tree-channel__title">{subj.title}</span>
                                        {hasChat && (
                                          <span
                                            className="tree-channel__chat"
                                            title="Conversa ativa no chat"
                                            aria-label="Conversa ativa no chat"
                                          >
                                            <MaterialIcon name="chat_bubble" />
                                          </span>
                                        )}
                                        <span className="tree-badge gov-tabular">
                                          {subj.proposalCount}
                                        </span>
                                      </AppLink>
                                    );
                                  })}

                                  {(remainingCount > 0 || canShowLess) && (
                                    <div className="tree-more-row">
                                      {remainingCount > 0 && (
                                        <button
                                          type="button"
                                          className="tree-more-btn"
                                          onClick={() =>
                                            handleLoadMore(group.id, visibleItems.length)
                                          }
                                          aria-label={`Ver mais assuntos em ${group.title}`}
                                        >
                                          <MaterialIcon name="expand_more" />
                                          <span>Ver mais</span>
                                        </button>
                                      )}
                                      {canShowLess && (
                                        <button
                                          type="button"
                                          className="tree-more-btn tree-more-btn--compact"
                                          onClick={() => handleShowLess(group.id)}
                                          title="Mostrar menos"
                                          aria-label={`Mostrar menos assuntos em ${group.title}`}
                                        >
                                          <MaterialIcon name="expand_less" />
                                          {remainingCount === 0 && <span>Ver menos</span>}
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  {onRequestNewSubject && (
                                    <button
                                      type="button"
                                      className="tree-empty-btn"
                                      disabled={busy}
                                      onClick={() => onRequestNewSubject(group.id)}
                                    >
                                      <MaterialIcon name="add" />
                                      <span>Novo assunto</span>
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="sidebar-tree">
              <div className="sidebar-empty-hint">
                <p className="md-body-medium">
                  Selecione uma comunidade no topo ou crie uma nova para começar.
                </p>
                <AppLink
                  to={{ kind: 'add-community' }}
                  onNavigate={onNavigate}
                  className="tree-empty-btn mt-2"
                >
                  <MaterialIcon name="add" />
                  <span>Entrar ou criar comunidade</span>
                </AppLink>
              </div>
            </div>
          )}

          {/* Rodapé estilo Discord User Panel */}
          <div className="sidebar-footer">
            <AppLink
              to={{ kind: 'profile' }}
              onNavigate={onNavigate}
              className={
                activeView === 'profile' ? 'sidebar-user sidebar-user--active' : 'sidebar-user'
              }
              title="Meu perfil e histórico de apoios"
              aria-current={activeView === 'profile' ? 'page' : undefined}
            >
              <MemberAvatar
                displayName={identityName}
                avatarSha256={identityAvatarSha256}
                fallbackInitials="EU"
                className="sidebar-user__avatar"
              />
              <span className="sidebar-user__info">
                <span className="sidebar-user__name">{identityName}</span>
                <span className="sidebar-user__status">
                  <span className={`sync-dot sync-dot--${syncState}`} aria-hidden="true" />
                  <span>{syncLabel}</span>
                </span>
              </span>
            </AppLink>

            <div className="flex shrink-0 items-center gap-0.5">
              {onOpenNotifications && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={onOpenNotifications}
                  title={notificationsEnabled ? 'Notificações (Ativas)' : 'Notificações'}
                  aria-label="Notificações"
                >
                  <MaterialIcon
                    name={notificationsEnabled ? 'notifications_active' : 'notifications'}
                  />
                </button>
              )}
              {onOpenSettings && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={onOpenSettings}
                  disabled={!hasCommunity}
                  title="Configurações"
                  aria-label="Configurações"
                >
                  <MaterialIcon name="tune" />
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                onClick={onResync}
                disabled={!hasCommunity || busy}
                title="Sincronizar agora"
                aria-label="Sincronizar agora"
              >
                <MaterialIcon name="refresh" />
              </button>
            </div>
          </div>

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Redimensionar largura do menu lateral"
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            aria-valuenow={effectiveWidth}
            tabIndex={0}
            className={isResizing ? 'sidebar-resizer sidebar-resizer--active' : 'sidebar-resizer'}
            title="Arraste para redimensionar (duplo clique para restaurar)"
            onPointerDown={(e) => {
              if (e.button !== 0) {
                return;
              }
              e.preventDefault();
              dragStartRef.current = {
                startX: e.clientX,
                startWidth: effectiveWidth,
              };
              setDragWidth(effectiveWidth);
              setIsResizing(true);
            }}
            onDoubleClick={() => onWidthChange(DEFAULT_SIDEBAR_WIDTH)}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 32 : 12;
              const maxAllowed = getMaxSidebarWidthForViewport();
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                onWidthChange(clampSidebarWidth(effectiveWidth + step, maxAllowed));
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onWidthChange(clampSidebarWidth(effectiveWidth - step, maxAllowed));
              } else if (e.key === 'Home') {
                e.preventDefault();
                onWidthChange(MIN_SIDEBAR_WIDTH);
              } else if (e.key === 'End') {
                e.preventDefault();
                onWidthChange(maxAllowed);
              }
            }}
          />
        </aside>
      </div>
    </>
  );
}
