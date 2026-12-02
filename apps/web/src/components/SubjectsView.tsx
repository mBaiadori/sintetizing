import type {
  CommunityProjection,
  ProposalSummaryView,
  SubjectSummaryView,
} from '@sintetizing/domain';
import type { CommunityRecord } from '@sintetizing/storage';
import { useEffect, useMemo, useState } from 'react';
import { GENERAL_CATEGORY_ID, getInitials, shortHex } from '../utils/format.js';
import { FloatingPill, FloatingPillButton, FloatingPillSelect } from './FloatingPill.js';
import { MaterialIcon } from './MaterialIcon.js';

const EXPANDED_CATEGORIES_STORAGE_PREFIX = 'sintetize.subjects.expandedCategories.v1:';

function loadExpandedCategories(communityId: string): ReadonlySet<string> {
  if (typeof window === 'undefined' || !communityId) {
    return new Set();
  }
  try {
    const raw = window.localStorage.getItem(`${EXPANDED_CATEGORIES_STORAGE_PREFIX}${communityId}`);
    if (!raw) {
      return new Set();
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return new Set();
    }
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

function saveExpandedCategories(communityId: string, expanded: ReadonlySet<string>): void {
  if (typeof window === 'undefined' || !communityId) {
    return;
  }
  try {
    window.localStorage.setItem(
      `${EXPANDED_CATEGORIES_STORAGE_PREFIX}${communityId}`,
      JSON.stringify([...expanded]),
    );
  } catch {
    // Ignore storage quota or private-mode access errors.
  }
}

export interface SubjectsViewProps {
  readonly myPubHex: string;
  readonly communityTitle: string;
  readonly communities: readonly CommunityRecord[];
  readonly selectedCommunityId: string | null;
  readonly projection: CommunityProjection | null;
  readonly hiddenDocIds?: ReadonlySet<string> | undefined;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onSelectCommunity: (communityId: string) => void;
  readonly onAddCommunity: () => void;
  readonly onOpenGraph: () => void;
  readonly onOpenSubject: (categoryId: string, scope: string) => void;
  readonly onOpenProposal: (categoryId: string, scope: string, proposalId: string) => void;
  readonly onRequestNewSubject: (categoryId: string) => void;
  readonly onRequestNewCategory: () => void;
}

const ALL_CATEGORIES_FILTER = '__all__';

interface SubjectWithProposals {
  readonly subject: SubjectSummaryView;
  readonly proposals: readonly ProposalSummaryView[];
}

interface CategoryGroup {
  readonly id: string;
  readonly title: string;
  readonly items: readonly SubjectWithProposals[];
}

export function SubjectsView({
  myPubHex,
  communityTitle,
  communities,
  selectedCommunityId,
  projection,
  hiddenDocIds,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onSelectCommunity,
  onAddCommunity,
  onOpenGraph,
  onOpenSubject,
  onOpenProposal,
  onRequestNewSubject,
  onRequestNewCategory,
}: SubjectsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>(ALL_CATEGORIES_FILTER);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const communityId = projection?.communityId ?? '';
  const [expandedCategories, setExpandedCategories] = useState<ReadonlySet<string>>(() =>
    loadExpandedCategories(communityId),
  );
  const [expandedSubjects, setExpandedSubjects] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    setExpandedCategories(loadExpandedCategories(communityId));
  }, [communityId]);

  const categories = projection?.categories ?? [];
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const groups = useMemo((): readonly CategoryGroup[] => {
    if (!projection) {
      return [];
    }

    const visibleSubjects = hiddenDocIds
      ? projection.subjects.filter((s) => !hiddenDocIds.has(s.docIdHex))
      : projection.subjects;
    const visibleProposals = projection.proposals.filter(
      (p) => (!hiddenDocIds || !hiddenDocIds.has(p.docIdHex)) && p.supersededByDocIdHex === null,
    );

    const proposalsByScope = new Map<string, ProposalSummaryView[]>();
    for (const proposal of visibleProposals) {
      const list = proposalsByScope.get(proposal.scope);
      if (list) {
        list.push(proposal);
      } else {
        proposalsByScope.set(proposal.scope, [proposal]);
      }
    }

    const catIds = new Set(projection.categories.map((c) => c.docIdHex));
    const subjectsByCategory = new Map<string, SubjectWithProposals[]>();
    for (const subject of visibleSubjects) {
      const catId =
        subject.categoryHashHex && catIds.has(subject.categoryHashHex)
          ? subject.categoryHashHex
          : GENERAL_CATEGORY_ID;
      const proposals = [...(proposalsByScope.get(subject.scope) ?? [])].sort(
        (a, b) => b.pickCount - a.pickCount || b.timestampMs - a.timestampMs,
      );
      const list = subjectsByCategory.get(catId);
      if (list) {
        list.push({ subject, proposals });
      } else {
        subjectsByCategory.set(catId, [{ subject, proposals }]);
      }
    }

    const allGroups: CategoryGroup[] = [
      {
        id: GENERAL_CATEGORY_ID,
        title: 'Geral',
        items: subjectsByCategory.get(GENERAL_CATEGORY_ID) ?? [],
      },
      ...projection.categories.map((cat) => ({
        id: cat.docIdHex,
        title: cat.title,
        items: subjectsByCategory.get(cat.docIdHex) ?? [],
      })),
    ];

    return allGroups
      .filter((g) => categoryFilter === ALL_CATEGORIES_FILTER || g.id === categoryFilter)
      .map((g) => {
        if (!normalizedQuery) {
          return g;
        }
        const groupMatches = g.title.toLowerCase().includes(normalizedQuery);
        if (groupMatches) {
          return g;
        }
        const filteredItems = g.items.filter(({ subject, proposals }) => {
          const haystack = [
            subject.title,
            subject.body,
            ...proposals.flatMap((p) => [p.title, p.body, shortHex(p.authorPubHex)]),
          ]
            .join(' ')
            .toLowerCase();
          return haystack.includes(normalizedQuery);
        });
        return { ...g, items: filteredItems };
      })
      .filter((g) => !normalizedQuery || g.items.length > 0);
  }, [projection, hiddenDocIds, categoryFilter, normalizedQuery]);

  const toggleCategoryExpand = (groupId: string) => {
    setActiveCategoryId(groupId);
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      saveExpandedCategories(communityId, next);
      return next;
    });
  };

  const toggleSubjectExpanded = (scope: string) => {
    setExpandedSubjects((prev) => {
      const next = new Set(prev);
      if (next.has(scope)) {
        next.delete(scope);
      } else {
        next.add(scope);
      }
      return next;
    });
  };

  const effectiveCategoryId =
    categoryFilter !== ALL_CATEGORIES_FILTER ? categoryFilter : activeCategoryId;

  const targetNewSubjectCategory = effectiveCategoryId ?? GENERAL_CATEGORY_ID;

  const activeCategoryLabel = useMemo(() => {
    if (!effectiveCategoryId) {
      return 'Todas categorias';
    }
    if (effectiveCategoryId === GENERAL_CATEGORY_ID) {
      return 'Geral';
    }
    return categories.find((cat) => cat.docIdHex === effectiveCategoryId)?.title ?? 'Geral';
  }, [effectiveCategoryId, categories]);

  return (
    <div className="subview-frame">
      <header className="channel-topbar">
        <div className="channel-topbar__left">
          <button
            type="button"
            className={sidebarCollapsed ? 'icon-btn' : 'icon-btn channel-topbar__menu-mobile'}
            onClick={onToggleSidebar}
            title="Mostrar barra lateral"
            aria-label="Mostrar barra lateral"
          >
            <MaterialIcon name="menu" />
          </button>

          <div className="channel-heading">
            <div className="channel-title-wrap">
              <MaterialIcon name="forum" />
              <h1 className="channel-title">{communityTitle}</h1>
            </div>
            <span className="channel-topbar__divider" aria-hidden="true" />
            <p className="channel-topbar__topic">Assuntos</p>
            <span className="channel-topbar__divider" aria-hidden="true" />
            <span className="subjects-header-category" title={activeCategoryLabel}>
              <MaterialIcon name="category" />
              <span>{activeCategoryLabel}</span>
            </span>
          </div>
        </div>
      </header>

      <nav
        className={
          sidebarCollapsed
            ? 'server-rail subjects-server-rail subjects-server-rail--visible'
            : 'server-rail subjects-server-rail'
        }
        aria-label="Comunidades"
      >
        {communities.map((comm) => {
          const isActive = comm.communityId === selectedCommunityId;
          return (
            <div
              key={comm.communityId}
              className={isActive ? 'server-item server-item--active' : 'server-item'}
            >
              <span className="server-item__pill" aria-hidden="true" />
              <button
                type="button"
                className={isActive ? 'server-icon server-icon--active' : 'server-icon'}
                onClick={() => onSelectCommunity(comm.communityId)}
                title={comm.title}
                aria-label={`Comunidade ${comm.title}`}
                aria-current={isActive ? 'true' : undefined}
              >
                {getInitials(comm.title)}
              </button>
            </div>
          );
        })}

        {communities.length > 0 && <div className="server-rail__divider" aria-hidden="true" />}

        <div className="server-item">
          <span className="server-item__pill" aria-hidden="true" />
          <button
            type="button"
            className="server-icon server-icon--action"
            onClick={onAddCommunity}
            title="Criar ou entrar em comunidade"
            aria-label="Criar ou entrar em comunidade"
          >
            <MaterialIcon name="add" />
          </button>
        </div>
      </nav>

      <div className="subview-scroll">
        <div className="subview-container" style={{ paddingTop: 12, paddingBottom: 88 }}>
          {!projection ? (
            <div className="sidebar-tree-empty">
              <MaterialIcon name="sync" />
              <p className="sidebar-tree-empty__text">Carregando assuntos...</p>
            </div>
          ) : groups.length === 0 ? (
            <div className="sidebar-tree-empty">
              <MaterialIcon name="search_off" />
              <p className="sidebar-tree-empty__text">
                Nenhum assunto ou proposta encontrado para os filtros atuais.
              </p>
              <button
                type="button"
                className="sidebar-tree-empty__btn"
                onClick={() => {
                  setCategoryFilter(ALL_CATEGORIES_FILTER);
                  setSearchQuery('');
                }}
              >
                Limpar filtros
              </button>
            </div>
          ) : (
            <div className="tree-list subjects-tree" aria-label="Categorias e assuntos">
              {groups.map((group) => {
                const expanded = normalizedQuery.length > 0 || expandedCategories.has(group.id);
                const isActiveCategory = effectiveCategoryId === group.id;
                const panelId = `subjects-page-cat-${group.id}`;

                return (
                  <div
                    key={group.id}
                    className={[
                      'tree-group',
                      expanded ? 'subjects-group--expanded' : '',
                      isActiveCategory ? 'subjects-group--active' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <div className="tree-category-row">
                      <button
                        type="button"
                        className="tree-category-toggle"
                        onClick={() => toggleCategoryExpand(group.id)}
                        aria-expanded={expanded}
                        aria-controls={panelId}
                        title={expanded ? `Recolher ${group.title}` : `Expandir ${group.title}`}
                      >
                        <span className="tree-category-name">{group.title}</span>
                        <span className="tree-category-count gov-tabular">
                          {group.items.length}
                        </span>
                      </button>
                    </div>

                    {expanded && (
                      <div id={panelId} className="tree-channels">
                        {group.items.length === 0 ? (
                          <p className="subjects-empty-text">Nenhum assunto nesta categoria.</p>
                        ) : (
                          group.items.map(({ subject, proposals }) => {
                            const isSubjectPickedByMe = proposals.some((p) =>
                              p.supporterPubs.includes(myPubHex),
                            );
                            const isSubjExpanded =
                              proposals.length > 0 &&
                              (expandedSubjects.has(subject.scope) ||
                                (normalizedQuery.length > 0 &&
                                  proposals.some((p) =>
                                    [p.title, p.body, shortHex(p.authorPubHex)]
                                      .join(' ')
                                      .toLowerCase()
                                      .includes(normalizedQuery),
                                  )));

                            return (
                              <div
                                key={subject.docIdHex}
                                className={
                                  isSubjExpanded
                                    ? 'subjects-subject subjects-subject--expanded'
                                    : 'subjects-subject'
                                }
                              >
                                <div className="tree-channel" style={{ paddingRight: 6 }}>
                                  <button
                                    type="button"
                                    className="tree-channel__title"
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      padding: 0,
                                      textAlign: 'left',
                                      color: 'inherit',
                                      font: 'inherit',
                                      cursor: 'pointer',
                                      flex: 1,
                                    }}
                                    onClick={() => onOpenSubject(group.id, subject.scope)}
                                    title={subject.title}
                                  >
                                    {subject.title}
                                  </button>
                                  {isSubjectPickedByMe && (
                                    <span
                                      className="subjects-proposal-picked"
                                      title="Você deu pick neste assunto"
                                      aria-label="Você deu pick neste assunto"
                                    >
                                      <MaterialIcon name="pick" filled />
                                    </span>
                                  )}
                                  <span className="tree-badge gov-tabular">{proposals.length}</span>
                                  {proposals.length > 0 && (
                                    <button
                                      type="button"
                                      className="icon-btn icon-btn--xs"
                                      aria-expanded={isSubjExpanded}
                                      aria-label={
                                        isSubjExpanded ? 'Recolher propostas' : 'Expandir propostas'
                                      }
                                      title={
                                        isSubjExpanded ? 'Recolher propostas' : 'Expandir propostas'
                                      }
                                      onClick={() => toggleSubjectExpanded(subject.scope)}
                                    >
                                      <MaterialIcon
                                        name={isSubjExpanded ? 'expand_more' : 'chevron_right'}
                                      />
                                    </button>
                                  )}
                                </div>

                                {isSubjExpanded && (
                                  <div className="subjects-proposals-list">
                                    {proposals.map((proposal) => {
                                      const isPickedByMe =
                                        proposal.supporterPubs.includes(myPubHex);
                                      return (
                                        <button
                                          key={proposal.docIdHex}
                                          type="button"
                                          className="tree-channel"
                                          style={{
                                            width: '100%',
                                            background: 'none',
                                            border: 'none',
                                            textAlign: 'left',
                                          }}
                                          onClick={() =>
                                            onOpenProposal(
                                              group.id,
                                              subject.scope,
                                              proposal.docIdHex,
                                            )
                                          }
                                          title={proposal.title}
                                        >
                                          <span className="tree-channel__title">
                                            {proposal.title}
                                          </span>
                                          {isPickedByMe && (
                                            <span
                                              className="subjects-proposal-picked"
                                              title="Você deu pick"
                                              aria-label="Você deu pick"
                                            >
                                              <MaterialIcon name="pick" filled />
                                            </span>
                                          )}
                                          <span className="tree-badge gov-tabular">
                                            {proposal.pickCount}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {searchOpen && (
        <section className="feed-dock-bottom workspace-dock-bottom" aria-label="Busca de assuntos">
          <div className="feed-container feed-toolbar">
            <div className="feed-search-bar">
              <div className="feed-search feed-search--prominent">
                <MaterialIcon name="search" />
                <input
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  className="feed-search__input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar assuntos ou propostas..."
                  aria-label="Buscar assuntos ou propostas"
                />
                <button
                  type="button"
                  className="icon-btn icon-btn--xs"
                  onClick={() => {
                    if (searchQuery) {
                      setSearchQuery('');
                    } else {
                      setSearchOpen(false);
                    }
                  }}
                  aria-label={searchQuery ? 'Limpar busca' : 'Fechar busca'}
                  title={searchQuery ? 'Limpar busca' : 'Fechar busca'}
                >
                  <MaterialIcon name="close" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      <FloatingPill ariaLabel="Ações de assuntos">
        <FloatingPillButton
          icon="search"
          ariaPressed={searchOpen}
          ariaLabel="Buscar assuntos ou propostas"
          active={searchOpen || normalizedQuery.length > 0}
          onClick={() => setSearchOpen((prev) => !prev)}
        />
        <FloatingPillSelect
          icon="category"
          ariaLabel="Filtrar por categoria"
          align="right"
          direction="up"
          value={categoryFilter}
          active={categoryFilter !== ALL_CATEGORIES_FILTER}
          onChange={(nextFilter) => {
            setCategoryFilter(nextFilter);
            setActiveCategoryId(nextFilter === ALL_CATEGORIES_FILTER ? null : nextFilter);
          }}
          options={[
            { value: ALL_CATEGORIES_FILTER, label: 'Todas categorias' },
            { value: GENERAL_CATEGORY_ID, label: 'Geral' },
            ...categories.map((cat) => ({ value: cat.docIdHex, label: cat.title })),
          ]}
        />
        <FloatingPillButton
          icon="add_circle"
          ariaLabel="Criar categoria"
          title="Criar categoria"
          disabled={busy}
          onClick={onRequestNewCategory}
        />
        <FloatingPillButton
          icon="add"
          ariaLabel="Criar assunto"
          title="Criar assunto"
          disabled={busy}
          onClick={() => onRequestNewSubject(targetNewSubjectCategory)}
        />
        <FloatingPillButton
          icon="hub"
          ariaLabel="Ver grafo"
          title="Ver grafo"
          onClick={onOpenGraph}
        />
      </FloatingPill>
    </div>
  );
}
