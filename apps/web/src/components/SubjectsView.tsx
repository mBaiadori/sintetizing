import type {
  CommunityProjection,
  ProposalSummaryView,
  SubjectSummaryView,
} from '@sintetizing/domain';
import { useMemo, useState } from 'react';
import { GENERAL_CATEGORY_ID, shortHex } from '../utils/format.js';
import { FloatingPill, FloatingPillButton } from './FloatingPill.js';
import { MaterialIcon } from './MaterialIcon.js';
import { SelectMenu } from './SelectMenu.js';

export interface SubjectsViewProps {
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly hiddenDocIds?: ReadonlySet<string> | undefined;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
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
  communityTitle,
  projection,
  hiddenDocIds,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onOpenSubject,
  onOpenProposal,
  onRequestNewSubject,
  onRequestNewCategory,
}: SubjectsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>(ALL_CATEGORIES_FILTER);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [collapsedCategories, setCollapsedCategories] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [expandedSubjects, setExpandedSubjects] = useState<ReadonlySet<string>>(() => new Set());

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

  const expandableScopes = useMemo(
    () =>
      groups.flatMap((g) =>
        g.items.filter((i) => i.proposals.length > 0).map((i) => i.subject.scope),
      ),
    [groups],
  );
  const allExpanded =
    groups.length > 0 &&
    groups.every((g) => !collapsedCategories.has(g.id)) &&
    expandableScopes.every((s) => expandedSubjects.has(s));

  const toggleCategoryExpand = (groupId: string) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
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

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedSubjects(new Set());
    } else {
      setCollapsedCategories(new Set());
      setExpandedSubjects(new Set(expandableScopes));
    }
  };

  const targetNewSubjectCategory =
    categoryFilter !== ALL_CATEGORIES_FILTER ? categoryFilter : GENERAL_CATEGORY_ID;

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
          </div>
        </div>

        <div className="channel-topbar__actions">
          <button
            type="button"
            className="icon-btn icon-btn--xs"
            disabled={busy}
            onClick={onRequestNewCategory}
            title="Nova categoria"
            aria-label="Nova categoria"
          >
            <MaterialIcon name="add" />
          </button>
        </div>
      </header>

      <div className="subview-scroll">
        <div className="subview-container" style={{ paddingTop: 8, paddingBottom: 88 }}>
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
            <div className="tree-list" aria-label="Categorias e assuntos">
              {groups.map((group) => {
                const expanded = normalizedQuery.length > 0 || !collapsedCategories.has(group.id);
                const panelId = `subjects-page-cat-${group.id}`;

                return (
                  <div key={group.id} className="tree-group">
                    <div className="tree-category-row">
                      <button
                        type="button"
                        className="tree-category-toggle"
                        onClick={() => toggleCategoryExpand(group.id)}
                        aria-expanded={expanded}
                        aria-controls={panelId}
                        title={expanded ? `Recolher ${group.title}` : `Expandir ${group.title}`}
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

                      <button
                        type="button"
                        className="icon-btn icon-btn--xs tree-category-add"
                        disabled={busy}
                        onClick={() => onRequestNewSubject(group.id)}
                        title={`Novo assunto em ${group.title}`}
                        aria-label={`Novo assunto em ${group.title}`}
                      >
                        <MaterialIcon name="add" />
                      </button>
                    </div>

                    {expanded && (
                      <div id={panelId} className="tree-channels">
                        {group.items.length === 0 ? (
                          <button
                            type="button"
                            className="tree-empty-btn"
                            disabled={busy}
                            onClick={() => onRequestNewSubject(group.id)}
                          >
                            <MaterialIcon name="add" />
                            <span>Criar assunto</span>
                          </button>
                        ) : (
                          group.items.map(({ subject, proposals }) => {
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
                              <div key={subject.docIdHex}>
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
                                  <div style={{ paddingLeft: 18 }}>
                                    {proposals.map((proposal) => (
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
                                          onOpenProposal(group.id, subject.scope, proposal.docIdHex)
                                        }
                                        title={proposal.title}
                                      >
                                        <span className="tree-channel__title">
                                          {proposal.title}
                                        </span>
                                        <span className="tree-badge gov-tabular">
                                          {proposal.pickCount}
                                        </span>
                                      </button>
                                    ))}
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
        <SelectMenu
          variant="pill"
          icon="category"
          ariaLabel="Filtrar por categoria"
          align="right"
          direction="up"
          value={categoryFilter}
          active={categoryFilter !== ALL_CATEGORIES_FILTER}
          onChange={setCategoryFilter}
          options={[
            { value: ALL_CATEGORIES_FILTER, label: 'Todas categorias' },
            { value: GENERAL_CATEGORY_ID, label: 'Geral' },
            ...categories.map((cat) => ({ value: cat.docIdHex, label: cat.title })),
          ]}
        />
        {expandableScopes.length > 0 && (
          <FloatingPillButton
            icon={allExpanded ? 'unfold_less' : 'unfold_more'}
            ariaPressed={allExpanded}
            ariaLabel={allExpanded ? 'Recolher tudo' : 'Expandir tudo'}
            active={allExpanded}
            onClick={toggleExpandAll}
          />
        )}
        <FloatingPillButton
          icon="add"
          ariaLabel="Novo assunto"
          disabled={busy}
          onClick={() => onRequestNewSubject(targetNewSubjectCategory)}
        />
      </FloatingPill>
    </div>
  );
}
