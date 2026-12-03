import type { CommunityProjection } from '@sintetizing/domain';
import type { CommunityRecord } from '@sintetizing/storage';
import { useEffect, useMemo, useState } from 'react';
import { GENERAL_CATEGORY_ID } from '../utils/format.js';
import type { AppRoute } from '../utils/router.js';
import {
  evaluateCommunitySubjects,
  filterAndSortHomeSubjects,
  loadSeenSubjectsMap,
  type EvaluatedSubjectItem,
  type HomeFilterTab,
} from '../utils/subject-attention.js';
import { CommunitySwitcherSheet } from './CommunitySwitcherSheet.js';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';

export interface CommunityHomeViewProps {
  readonly myPubHex: string;
  readonly communities: readonly CommunityRecord[];
  readonly selectedCommunityId: string | null;
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly hiddenDocIds?: ReadonlySet<string> | undefined;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onSelectCommunity: (communityId: string) => void;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onOpenSubject: (categoryId: string, scope: string) => void;
  readonly onRequestNewSubject: (categoryId: string) => void;
  readonly onRequestNewCategory: () => void;
  readonly onOpenCommunitySettings: () => void;
}

interface CategoryGroup {
  readonly categoryId: string;
  readonly categoryTitle: string;
  readonly items: readonly EvaluatedSubjectItem[];
}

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
  {
    id: 'all',
    label: 'Todos',
    icon: 'dataset',
    description: 'Todos os assuntos desta comunidade',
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

function resolveDefaultCategoryId(
  communityId: string,
  groups: readonly CategoryGroup[],
  expandedCats: Readonly<Record<string, boolean>>,
): string {
  const validIds = new Set(groups.map((g) => g.categoryId));
  const lastId = loadLastCategoryId(communityId);
  if (lastId && validIds.has(lastId) && expandedCats[lastId]) {
    return lastId;
  }
  const openGroup = groups.find((g) => expandedCats[g.categoryId]);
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
  onOpenSubject,
}: {
  readonly item: EvaluatedSubjectItem;
  readonly onOpenSubject: (categoryId: string, scope: string) => void;
}) {
  const hasPicked = item.mySupportedProposal !== null;
  const badgeLabel =
    item.attention === 'HAS_NEW_PROPOSAL'
      ? 'Nova proposta'
      : item.attention === 'NEW_SUBJECT'
        ? 'Novo assunto'
        : null;
  return (
    <button
      type="button"
      className={item.isUnreadBold ? 'slack-row slack-row--unread' : 'slack-row'}
      onClick={() => onOpenSubject(item.categoryId, item.subject.scope)}
    >
      <div className="slack-row__header">
        <span className="slack-row__title">{item.subject.title}</span>
        <span className="slack-row__indicators">
          {badgeLabel && <span className="slack-row__attention-badge">{badgeLabel}</span>}
          {hasPicked && (
            <span className="slack-row__picked-icon" title="Você já deu pick neste assunto">
              <MaterialIcon name="pick" filled />
            </span>
          )}
        </span>
      </div>
      <div className="slack-row__meta">
        <span className={`urgency-cue urgency-cue--${item.urgency.tone}`}>
          {item.urgency.label}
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
  hiddenDocIds,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onSelectCommunity,
  onNavigate,
  onOpenSubject,
  onRequestNewSubject,
  onRequestNewCategory,
  onOpenCommunitySettings,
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
  const [activeTab, setActiveTab] = useState<HomeFilterTab>(() =>
    needsReviewCount > 0 ? 'needs-review' : 'open',
  );
  const [autoCommunityId, setAutoCommunityId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCats, setExpandedCats] = useState<Readonly<Record<string, boolean>>>(() =>
    loadExpandedCats(communityId),
  );

  useEffect(() => {
    if (!communityId || !projection || autoCommunityId === communityId) return;
    setActiveTab(needsReviewCount > 0 ? 'needs-review' : 'open');
    setSearchOpen(false);
    setSearchQuery('');
    setExpandedCats(loadExpandedCats(communityId));
    setAutoCommunityId(communityId);
  }, [autoCommunityId, communityId, needsReviewCount, projection]);

  const pendingConfigsCount = useMemo(
    () => projection?.configVersions.filter((v) => v.status === 'PENDING').length ?? 0,
    [projection],
  );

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
    const seenCatIds = new Set<string>();
    const hideEmpty =
      (activeTab !== 'open' && activeTab !== 'all') || searchQuery.trim().length > 0;
    for (const cat of projection.categories) {
      const items = itemsByCat.get(cat.docIdHex) ?? [];
      if (hideEmpty && items.length === 0) continue;
      seenCatIds.add(cat.docIdHex);
      groups.push({ categoryId: cat.docIdHex, categoryTitle: cat.title, items });
    }
    const generalItems = itemsByCat.get(GENERAL_CATEGORY_ID) ?? [];
    if (!seenCatIds.has(GENERAL_CATEGORY_ID) && (!hideEmpty || generalItems.length > 0)) {
      groups.push({ categoryId: GENERAL_CATEGORY_ID, categoryTitle: 'Geral', items: generalItems });
    }
    groups.sort((a, b) =>
      a.categoryTitle.localeCompare(b.categoryTitle, 'pt-BR', { sensitivity: 'base' }),
    );
    return groups;
  }, [activeTab, projection, searchQuery, visibleItems]);

  const hasSearch = searchQuery.trim().length > 0;
  const emptyCopy = getEmptyCopy(activeTab, hasSearch);
  const isEmptyList = categoryGroups.length === 0;

  return (
    <div className="subview-frame">
      <header className="channel-topbar">
        <div className="channel-topbar__left">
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
        <div className="channel-topbar__actions">
          <button
            type="button"
            className="icon-btn"
            disabled={busy || !projection}
            onClick={onRequestNewCategory}
            aria-label="Nova categoria"
            title="Nova categoria"
          >
            <MaterialIcon name="create_new_folder" />
          </button>
          <button
            type="button"
            className="icon-btn"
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
        </div>
      </header>

      <div className="subview-scroll home-list-surface">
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

        {pendingConfigsCount > 0 && (
          <button type="button" className="feed-governance-alert" onClick={onOpenCommunitySettings}>
            <span className="feed-governance-alert__main">
              <MaterialIcon name="gavel" />
              <span>
                {pendingConfigsCount === 1
                  ? 'Alteração de regra pendente'
                  : `${pendingConfigsCount} alterações de regra pendentes`}
              </span>
            </span>
            <span className="feed-governance-alert__cta">
              <span>Ver</span>
              <MaterialIcon name="chevron_right" />
            </span>
          </button>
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
              </button>
            );
          })}
        </div>

        {(() => {
          const currentTab = FILTER_TABS.find((t) => t.id === activeTab) ?? FILTER_TABS[0];
          if (!currentTab) return null;
          return (
            <div className="home-filter-caption" aria-live="polite">
              <strong className="home-filter-caption__name">{currentTab.label}</strong>
              <span className="home-filter-caption__sep" aria-hidden="true">
                ·
              </span>
              <span className="home-filter-caption__desc">{currentTab.description}</span>
            </div>
          );
        })()}

        {!projection ? (
          <div className="empty-state">
            <MaterialIcon name="sync" />
            <p className="md-body-medium">Carregando início da comunidade...</p>
          </div>
        ) : evaluatedItems.length === 0 ? (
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
        ) : isEmptyList ? (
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
            {categoryGroups.map((group) => {
              const isExpanded = hasSearch ? true : (expandedCats[group.categoryId] ?? false);
              const isCollapsed = !isExpanded;
              const rows = isCollapsed ? [] : group.items;
              return (
                <section key={group.categoryId} className="slack-category-section home-cat-section">
                  <button
                    type="button"
                    className="slack-category-header"
                    aria-expanded={!isCollapsed}
                    onClick={() => {
                      saveLastCategoryId(communityId, group.categoryId);
                      setExpandedCats((prev) => {
                        const next = {
                          ...prev,
                          [group.categoryId]: !(prev[group.categoryId] ?? false),
                        };
                        saveExpandedCats(communityId, next);
                        return next;
                      });
                    }}
                  >
                    <MaterialIcon name={isCollapsed ? 'chevron_right' : 'expand_more'} />
                    <span className="slack-category-header__title">{group.categoryTitle}</span>
                    <span className="slack-category-header__count">{group.items.length}</span>
                  </button>
                  {rows.map((item) => (
                    <SubjectRow
                      key={item.subject.docIdHex}
                      item={item}
                      onOpenSubject={(catId, scope) => {
                        saveLastCategoryId(communityId, catId);
                        onOpenSubject(catId, scope);
                      }}
                    />
                  ))}
                  {!isCollapsed && (activeTab === 'open' || activeTab === 'all') && (
                    <button
                      type="button"
                      className="slack-category-add-btn"
                      disabled={busy}
                      onClick={() => {
                        saveLastCategoryId(communityId, group.categoryId);
                        onRequestNewSubject(group.categoryId);
                      }}
                    >
                      <MaterialIcon name="add" />
                      <span>Novo assunto</span>
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      <button
        type="button"
        className="slack-fab"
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
  );
}
