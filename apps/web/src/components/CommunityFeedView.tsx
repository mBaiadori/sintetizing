import type {
  CategorySummaryView,
  CommunityConfigVersion,
  CommunityProjection,
  ProposalSummaryView,
  SubjectSummaryView,
} from '@sintetizing/domain';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  cycleStatusFilter,
  matchesStatusFilter,
  STATUS_FILTER_OPTIONS,
  STATUS_FILTER_ORDER,
  type StatusFilter,
} from '../utils/feed-filters.js';
import { computeHeatInfo, GENERAL_CATEGORY_ID, HeatInfo, shortHex } from '../utils/format.js';
import { FloatingPill, FloatingPillButton } from './FloatingPill.js';
import { MaterialIcon } from './MaterialIcon.js';
import { SelectMenu } from './SelectMenu.js';

export interface CommunityFeedViewProps {
  readonly myPubHex: string;
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly hiddenDocIds?: ReadonlySet<string> | undefined;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onOpenSubject: (categoryId: string, scope: string) => void;
  readonly onOpenProposal: (categoryId: string, scope: string, proposalId: string) => void;
  readonly onRequestNewSubject: (categoryId: string) => void;
  readonly onPickProposal: (scope: string, docIdHex: string) => Promise<void>;
  readonly onShareProposal: (proposal: ProposalSummaryView) => Promise<void>;
  readonly onSupportConfigVersion: (targetDocIdHex: string) => Promise<void>;
  readonly onOpenCommunitySettings: () => void;
}

type SortBy = 'quorum' | 'activity' | 'recent' | 'picks';

const ALL_CATEGORIES_FILTER = '__all__';
const FEED_FILTER_STORAGE_PREFIX = 'sintetize:feed-filters:v1:';

interface PersistedFeedFilters {
  readonly statusFilter: StatusFilter;
  readonly categoryFilter: string;
  readonly sortBy: SortBy;
  readonly searchQuery: string;
}

const VALID_STATUS_FILTERS = new Set<StatusFilter>(STATUS_FILTER_ORDER);
const VALID_SORT_BY = new Set<SortBy>(['quorum', 'activity', 'recent', 'picks']);

function loadFeedFilters(communityId: string): PersistedFeedFilters {
  const defaults: PersistedFeedFilters = {
    statusFilter: 'needs-my-pick',
    categoryFilter: ALL_CATEGORIES_FILTER,
    sortBy: 'quorum',
    searchQuery: '',
  };
  if (typeof window === 'undefined') {
    return defaults;
  }
  try {
    const raw = window.localStorage.getItem(`${FEED_FILTER_STORAGE_PREFIX}${communityId}`);
    if (!raw) {
      return defaults;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return defaults;
    }
    const rec = parsed as Record<string, unknown>;
    const statusFilter =
      typeof rec.statusFilter === 'string' &&
      VALID_STATUS_FILTERS.has(rec.statusFilter as StatusFilter)
        ? (rec.statusFilter as StatusFilter)
        : defaults.statusFilter;
    const categoryFilter =
      typeof rec.categoryFilter === 'string' && rec.categoryFilter.length > 0
        ? rec.categoryFilter
        : defaults.categoryFilter;
    const sortBy =
      typeof rec.sortBy === 'string' && VALID_SORT_BY.has(rec.sortBy as SortBy)
        ? (rec.sortBy as SortBy)
        : defaults.sortBy;
    const searchQuery =
      typeof rec.searchQuery === 'string' ? rec.searchQuery : defaults.searchQuery;
    return { statusFilter, categoryFilter, sortBy, searchQuery };
  } catch {
    return defaults;
  }
}

function saveFeedFilters(communityId: string, filters: PersistedFeedFilters): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      `${FEED_FILTER_STORAGE_PREFIX}${communityId}`,
      JSON.stringify(filters),
    );
  } catch {
    // Ignora falhas de quota/storage privado
  }
}

interface SubjectFeedItem {
  readonly subject: SubjectSummaryView;
  readonly categoryId: string;
  readonly categoryTitle: string;
  readonly requiredVotes: number;
  readonly proposals: readonly ProposalSummaryView[];
  readonly leadingProposal: ProposalSummaryView | null;
  readonly myPickedProposal: ProposalSummaryView | null;
  readonly heat: HeatInfo;
  readonly lastActivityMs: number;
}

interface ProposalFeedItem {
  readonly proposal: ProposalSummaryView;
  readonly subject: SubjectSummaryView | null;
  readonly categoryId: string;
  readonly categoryTitle: string;
  readonly authorLabel: string;
  readonly requiredVotes: number;
  readonly heat: HeatInfo;
  readonly isMyPick: boolean;
  readonly isFork: boolean;
  readonly lastActivityMs: number;
}

function compareBySort(
  sortBy: SortBy,
  aHeat: HeatInfo,
  bHeat: HeatInfo,
  aPicks: number,
  bPicks: number,
  aCreatedMs: number,
  bCreatedMs: number,
  aActivityMs: number,
  bActivityMs: number,
): number {
  switch (sortBy) {
    case 'quorum':
      return (
        bHeat.quorumProgressPct - aHeat.quorumProgressPct ||
        bPicks - aPicks ||
        bActivityMs - aActivityMs
      );
    case 'activity':
      return bActivityMs - aActivityMs || bPicks - aPicks;
    case 'recent':
      return bCreatedMs - aCreatedMs;
    case 'picks':
      return bPicks - aPicks || bActivityMs - aActivityMs;
  }
}

export function CommunityFeedView({
  myPubHex,
  communityTitle,
  projection,
  hiddenDocIds,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onOpenSubject,
  onOpenProposal,
  onRequestNewSubject,
  onPickProposal,
  onShareProposal,
  onSupportConfigVersion: _onSupportConfigVersion,
  onOpenCommunitySettings,
}: CommunityFeedViewProps) {
  const communityId = projection?.communityId ?? null;
  const initialFilters = useMemo(
    () => (communityId ? loadFeedFilters(communityId) : null),
    [communityId],
  );

  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    () => initialFilters?.statusFilter ?? 'needs-my-pick',
  );
  const [categoryFilter, setCategoryFilter] = useState<string>(
    () => initialFilters?.categoryFilter ?? ALL_CATEGORIES_FILTER,
  );
  const [sortBy, setSortBy] = useState<SortBy>(() => initialFilters?.sortBy ?? 'quorum');
  const [searchQuery, setSearchQuery] = useState(() => initialFilters?.searchQuery ?? '');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(() =>
    Boolean(initialFilters?.searchQuery && initialFilters.searchQuery.trim().length > 0),
  );
  const [hydratedCommunityId, setHydratedCommunityId] = useState<string | null>(communityId);
  const [expandedSubjects, setExpandedSubjects] = useState<ReadonlySet<string>>(() => new Set());
  const swipeStartRef = useRef<{ readonly x: number; readonly y: number } | null>(null);

  const handleFilterTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) {
      return;
    }
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleFilterTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    const touch = e.changedTouches[0];
    if (!start || !touch) {
      return;
    }
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.3) {
      return;
    }
    const step = dx < 0 ? 1 : -1;
    setStatusFilter((prev) => cycleStatusFilter(prev, step));
  };

  useEffect(() => {
    if (!communityId || communityId === hydratedCommunityId) {
      return;
    }
    const restored = loadFeedFilters(communityId);
    setStatusFilter(restored.statusFilter);
    setCategoryFilter(restored.categoryFilter);
    setSortBy(restored.sortBy);
    setSearchQuery(restored.searchQuery);
    setHydratedCommunityId(communityId);
  }, [communityId, hydratedCommunityId]);

  useEffect(() => {
    if (!communityId || communityId !== hydratedCommunityId) {
      return;
    }
    saveFeedFilters(communityId, {
      statusFilter,
      categoryFilter,
      sortBy,
      searchQuery,
    });
  }, [communityId, hydratedCommunityId, statusFilter, categoryFilter, sortBy, searchQuery]);

  useEffect(() => {
    if (
      categoryFilter !== ALL_CATEGORIES_FILTER &&
      categoryFilter !== GENERAL_CATEGORY_ID &&
      projection &&
      !projection.categories.some((c) => c.docIdHex === categoryFilter)
    ) {
      setCategoryFilter(ALL_CATEGORIES_FILTER);
    }
  }, [categoryFilter, projection]);

  const {
    subjectItems,
    proposalItems: _proposalItems,
    pendingConfigs,
  } = useMemo(() => {
    if (!projection) {
      return {
        subjectItems: [] as SubjectFeedItem[],
        proposalItems: [] as ProposalFeedItem[],
        pendingConfigs: [] as CommunityConfigVersion[],
      };
    }

    const categoryMap = new Map<string, CategorySummaryView>();
    for (const cat of projection.categories) {
      categoryMap.set(cat.docIdHex, cat);
    }

    const resolveCategory = (categoryHashHex: string | null): { id: string; title: string } => {
      if (categoryHashHex) {
        const matched = categoryMap.get(categoryHashHex);
        if (matched) {
          return { id: matched.docIdHex, title: matched.title };
        }
      }
      return { id: GENERAL_CATEGORY_ID, title: 'Geral' };
    };

    const memberNameMap = new Map<string, string>();
    for (const m of projection.members) {
      if (m.displayName) {
        memberNameMap.set(m.pubHex, m.displayName);
      }
    }

    const visibleSubjectRecords = projection.subjects.filter((s) => !hiddenDocIds?.has(s.docIdHex));
    const visibleProposalRecords = projection.proposals.filter(
      (p) => !hiddenDocIds?.has(p.docIdHex) && p.supersededByDocIdHex === null,
    );

    const subjectByScope = new Map<string, SubjectSummaryView>();
    const lastActivityByScope = new Map<string, number>();
    for (const subj of visibleSubjectRecords) {
      subjectByScope.set(subj.scope, subj);
      lastActivityByScope.set(subj.scope, subj.timestampMs);
    }

    const lastActivityByProposal = new Map<string, number>();
    const proposalsByScope = new Map<string, ProposalSummaryView[]>();
    for (const prop of visibleProposalRecords) {
      lastActivityByProposal.set(prop.docIdHex, prop.timestampMs);

      const prevScopeTs = lastActivityByScope.get(prop.scope) ?? 0;
      if (prop.timestampMs > prevScopeTs) {
        lastActivityByScope.set(prop.scope, prop.timestampMs);
      }

      const list = proposalsByScope.get(prop.scope);
      if (list) {
        list.push(prop);
      } else {
        proposalsByScope.set(prop.scope, [prop]);
      }
    }

    for (const entry of projection.pickHistory) {
      if (entry.kind !== 'PROPOSAL') {
        continue;
      }
      const prevScopeTs = lastActivityByScope.get(entry.scope) ?? 0;
      if (entry.timestampMs > prevScopeTs) {
        lastActivityByScope.set(entry.scope, entry.timestampMs);
      }
      const prevPropTs = lastActivityByProposal.get(entry.targetHashHex) ?? 0;
      if (entry.timestampMs > prevPropTs) {
        lastActivityByProposal.set(entry.targetHashHex, entry.timestampMs);
      }
    }

    const builtSubjects: SubjectFeedItem[] = visibleSubjectRecords.map((subject) => {
      const cat = resolveCategory(subject.categoryHashHex);
      const requiredVotes = subject.requiredVotes;
      const sortedProposals = [...(proposalsByScope.get(subject.scope) ?? [])].sort(
        (a, b) => b.pickCount - a.pickCount || b.timestampMs - a.timestampMs,
      );
      const leadingProposal = sortedProposals[0] ?? null;
      const myPickedProposal =
        sortedProposals.find((p) => p.supporterPubs.includes(myPubHex)) ?? null;
      const heat =
        subject.quorumPct === null
          ? { quorumProgressPct: 0, quorumReached: false }
          : computeHeatInfo(leadingProposal?.pickCount ?? 0, requiredVotes);
      const lastActivityMs = lastActivityByScope.get(subject.scope) ?? subject.timestampMs;

      return {
        subject,
        categoryId: cat.id,
        categoryTitle: cat.title,
        requiredVotes,
        proposals: sortedProposals,
        leadingProposal,
        myPickedProposal,
        heat,
        lastActivityMs,
      };
    });

    const builtProposals: ProposalFeedItem[] = visibleProposalRecords.map((proposal) => {
      const subject = subjectByScope.get(proposal.scope) ?? null;
      const cat = resolveCategory(subject?.categoryHashHex ?? null);
      const requiredVotes = proposal.requiredVotes;
      const heat =
        proposal.quorumPct === null
          ? { quorumProgressPct: 0, quorumReached: false }
          : computeHeatInfo(proposal.pickCount, requiredVotes);
      const authorLabel =
        proposal.authorName ??
        memberNameMap.get(proposal.authorPubHex) ??
        shortHex(proposal.authorPubHex);
      const lastActivityMs = lastActivityByProposal.get(proposal.docIdHex) ?? proposal.timestampMs;

      return {
        proposal,
        subject,
        categoryId: cat.id,
        categoryTitle: cat.title,
        authorLabel,
        requiredVotes,
        heat,
        isMyPick: proposal.supporterPubs.includes(myPubHex),
        isFork: proposal.parentHashHex !== null,
        lastActivityMs,
      };
    });

    return {
      subjectItems: builtSubjects,
      proposalItems: builtProposals,
      pendingConfigs: projection.configVersions.filter((v) => v.status === 'PENDING'),
    };
  }, [projection, myPubHex, hiddenDocIds]);

  const categories = projection?.categories ?? [];

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const statusCounts = useMemo(
    () => ({
      all: subjectItems.length,
      needsMyPick: subjectItems.filter((i) => i.proposals.length > 0 && i.myPickedProposal === null)
        .length,
      nearQuorum: subjectItems.filter(
        (i) => !i.heat.quorumReached && i.heat.quorumProgressPct >= 50,
      ).length,
      reached: subjectItems.filter((i) => i.heat.quorumReached).length,
      myPicks: subjectItems.filter((i) => i.myPickedProposal !== null).length,
    }),
    [subjectItems],
  );

  const visibleSubjects = useMemo(() => {
    const filtered = subjectItems.filter((item) => {
      if (
        !matchesStatusFilter(
          statusFilter,
          item.heat,
          item.myPickedProposal !== null,
          item.proposals.length > 0,
        )
      ) {
        return false;
      }
      if (categoryFilter !== ALL_CATEGORIES_FILTER && item.categoryId !== categoryFilter) {
        return false;
      }
      if (normalizedQuery) {
        const haystack = [
          item.subject.title,
          item.subject.body,
          item.categoryTitle,
          ...item.proposals.flatMap((p) => [p.title, p.body, shortHex(p.authorPubHex)]),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) {
          return false;
        }
      }
      return true;
    });

    return [...filtered].sort((a, b) =>
      compareBySort(
        sortBy,
        a.heat,
        b.heat,
        a.leadingProposal?.pickCount ?? 0,
        b.leadingProposal?.pickCount ?? 0,
        a.subject.timestampMs,
        b.subject.timestampMs,
        a.lastActivityMs,
        b.lastActivityMs,
      ),
    );
  }, [subjectItems, statusFilter, categoryFilter, normalizedQuery, sortBy]);

  const hasActiveFilters =
    statusFilter !== 'needs-my-pick' ||
    categoryFilter !== ALL_CATEGORIES_FILTER ||
    sortBy !== 'quorum' ||
    normalizedQuery.length > 0;

  const clearFilters = () => {
    setStatusFilter('needs-my-pick');
    setCategoryFilter(ALL_CATEGORIES_FILTER);
    setSortBy('quorum');
    setSearchQuery('');
  };

  const targetNewSubjectCategory =
    categoryFilter !== ALL_CATEGORIES_FILTER ? categoryFilter : GENERAL_CATEGORY_ID;

  const totalItemsInMode = subjectItems.length;
  const visibleItemsCount = visibleSubjects.length;

  const expandableScopes = useMemo(
    () => visibleSubjects.filter((i) => i.proposals.length > 0).map((i) => i.subject.scope),
    [visibleSubjects],
  );
  const allExpanded =
    expandableScopes.length > 0 && expandableScopes.every((s) => expandedSubjects.has(s));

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
      setExpandedSubjects(new Set(expandableScopes));
    }
  };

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
              <MaterialIcon name="dynamic_feed" />
              <h1 className="channel-title">{communityTitle}</h1>
            </div>
            <span className="channel-topbar__divider" aria-hidden="true" />
            <p className="channel-topbar__topic">Home</p>
          </div>
        </div>
      </header>

      <div className="subview-scroll">
        <div className="subview-container feed-container">
          {/* Alerta compacto de alteração de estatuto pendente */}
          {pendingConfigs.length > 0 && (
            <button
              type="button"
              className="feed-governance-alert"
              onClick={onOpenCommunitySettings}
            >
              <span className="feed-governance-alert__main">
                <MaterialIcon name="gavel" />
                <span>
                  {pendingConfigs.length === 1
                    ? 'Alteração pendente'
                    : `${pendingConfigs.length} alterações pendentes`}
                </span>
              </span>
              <span className="feed-governance-alert__cta">
                <span>Ver</span>
                <MaterialIcon name="chevron_right" />
              </span>
            </button>
          )}

          {/* Lista densa da Home */}
          {!projection ? (
            <div className="empty-state">
              <MaterialIcon name="sync" />
              <p className="md-body-medium">Carregando home da comunidade...</p>
            </div>
          ) : totalItemsInMode === 0 ? (
            <div className="empty-state">
              <MaterialIcon name="forum" />
              <h2 className="md-title-medium">Nenhum assunto nesta comunidade ainda</h2>
              <p className="md-body-medium">
                Abra o primeiro assunto para iniciar as deliberações e colher picks da comunidade.
              </p>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={() => onRequestNewSubject(targetNewSubjectCategory)}
              >
                <MaterialIcon name="add" />
                <span>Criar primeiro assunto</span>
              </button>
            </div>
          ) : visibleItemsCount === 0 ? (
            <div className="empty-state">
              <MaterialIcon name="search" />
              <h2 className="md-title-medium">Nenhum item com esses filtros</h2>
              <p className="md-body-medium">
                Ajuste a busca ou limpe os filtros para ver todo o movimento da comunidade.
              </p>
              {hasActiveFilters && (
                <button type="button" className="btn btn--outlined" onClick={clearFilters}>
                  <MaterialIcon name="close" />
                  <span>Limpar filtros</span>
                </button>
              )}
            </div>
          ) : (
            <div className="feed-table">
              {visibleSubjects.map((item) => {
                const { subject, leadingProposal, myPickedProposal, heat } = item;
                const needsMyPick = item.proposals.length > 0 && myPickedProposal === null;
                const proposalCountLabel =
                  item.proposals.length === 0
                    ? 'Nenhuma proposta ainda'
                    : item.proposals.length === 1
                      ? '1 proposta'
                      : `${item.proposals.length} propostas`;

                const rowClass = [
                  'feed-row',
                  subject.isExpired
                    ? 'feed-row--expired'
                    : heat.quorumReached || myPickedProposal !== null
                      ? 'feed-row--consensus'
                      : needsMyPick
                        ? 'feed-row--pending'
                        : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                const isExpanded =
                  item.proposals.length > 0 &&
                  (expandedSubjects.has(subject.scope) ||
                    (normalizedQuery.length > 0 &&
                      item.proposals.some((p) =>
                        [p.title, p.body, shortHex(p.authorPubHex)]
                          .join(' ')
                          .toLowerCase()
                          .includes(normalizedQuery),
                      )));

                return (
                  <div key={subject.docIdHex} className="feed-subject-group">
                    <article
                      className={rowClass}
                      title={
                        subject.isExpired
                          ? 'Prazo encerrado'
                          : needsMyPick
                            ? 'Aguardando seu pick'
                            : undefined
                      }
                      onClick={() => onOpenSubject(item.categoryId, subject.scope)}
                    >
                      <div className="feed-row__main">
                        <div className="feed-row__title-line">
                          <button
                            type="button"
                            className="feed-row__title"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenSubject(item.categoryId, subject.scope);
                            }}
                          >
                            <span>{subject.title}</span>
                          </button>

                          {heat.quorumReached && (
                            <span className="feed-status feed-status--consensus">Consenso</span>
                          )}
                        </div>

                        <div className="feed-row__subline">
                          <button
                            type="button"
                            className="feed-row__cat"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCategoryFilter(item.categoryId);
                            }}
                            title={`Filtrar por ${item.categoryTitle}`}
                          >
                            {item.categoryTitle}
                          </button>
                          <span className="feed-row__muted gov-tabular">
                            · {proposalCountLabel}
                          </span>
                          {item.proposals.length > 0 && (
                            <button
                              type="button"
                              className="icon-btn icon-btn--xs"
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? 'Recolher propostas' : 'Expandir propostas'}
                              title={isExpanded ? 'Recolher propostas' : 'Expandir propostas'}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSubjectExpanded(subject.scope);
                              }}
                            >
                              <MaterialIcon name={isExpanded ? 'expand_more' : 'chevron_right'} />
                            </button>
                          )}
                          {myPickedProposal && (
                            <span className="feed-row__my-pick">· Você picku</span>
                          )}
                        </div>
                      </div>

                      <div className="feed-row__quorum">
                        {subject.quorumPct === null ? (
                          <span className="feed-quorum-num gov-tabular">
                            {leadingProposal?.pickCount ?? 0} pick(s)
                          </span>
                        ) : (
                          <span
                            className={
                              heat.quorumReached
                                ? 'feed-quorum-num feed-quorum-num--consensus gov-tabular'
                                : 'feed-quorum-num gov-tabular'
                            }
                          >
                            {leadingProposal?.pickCount ?? 0}/{item.requiredVotes}
                          </span>
                        )}
                      </div>
                    </article>

                    {isExpanded && (
                      <div className="feed-subject-proposals">
                        {item.proposals.map((proposal) => {
                          const isMyPick = myPickedProposal?.docIdHex === proposal.docIdHex;
                          const isExpired = proposal.status === 'EXPIRED';
                          const proposalHeat = computeHeatInfo(
                            proposal.pickCount,
                            proposal.quorumPct ?? 0,
                          );
                          return (
                            <article
                              key={proposal.docIdHex}
                              className="feed-row feed-row--nested"
                              onClick={() =>
                                onOpenProposal(item.categoryId, subject.scope, proposal.docIdHex)
                              }
                            >
                              <div className="feed-row__main">
                                <div className="feed-row__title-line">
                                  <span
                                    className={`feed-dot ${
                                      isExpired
                                        ? 'feed-dot--muted'
                                        : proposalHeat.quorumReached
                                          ? 'feed-dot--consensus'
                                          : proposalHeat.quorumProgressPct >= 50
                                            ? 'feed-dot--warm'
                                            : 'feed-dot--cool'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span className="feed-row__title">{proposal.title}</span>
                                </div>
                                <p className="feed-row__sub">
                                  {shortHex(proposal.authorPubHex)}
                                  {isExpired ? ' · Expirado' : ''}
                                </p>
                              </div>

                              <div
                                className="feed-row__actions"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  className={isMyPick ? 'feed-pick-btn is-picked' : 'feed-pick-btn'}
                                  disabled={busy || !proposal.isVotingOpen}
                                  title={isMyPick ? 'Você deu pick' : 'Dar pick'}
                                  aria-label={isMyPick ? 'Você deu pick' : 'Dar pick'}
                                  onClick={() =>
                                    void onPickProposal(subject.scope, proposal.docIdHex)
                                  }
                                >
                                  <MaterialIcon name="verified_user" filled={isMyPick} />
                                  <span>{proposal.pickCount}</span>
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn icon-btn--xs"
                                  disabled={busy}
                                  title="Compartilhar proposta no chat"
                                  aria-label="Compartilhar proposta no chat"
                                  onClick={() => void onShareProposal(proposal)}
                                >
                                  <MaterialIcon name="share" />
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Barra de busca e filtros fixada na base (zona do polegar, acima do menu inferior) */}
      {filtersOpen && (
        <section
          className="feed-dock-bottom workspace-dock-bottom"
          aria-label="Filtros e busca da home"
        >
          <div className="feed-container feed-toolbar">
            {searchOpen && (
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
                    aria-label="Buscar na home"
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
            )}

            <div
              className="feed-icon-grid"
              role="group"
              aria-label="Filtros e ordenação"
              onTouchStart={handleFilterTouchStart}
              onTouchEnd={handleFilterTouchEnd}
            >
              <button
                type="button"
                className={
                  searchOpen || searchQuery.trim().length > 0
                    ? 'feed-icon-tile feed-icon-tile--active'
                    : 'feed-icon-tile'
                }
                aria-pressed={searchOpen}
                aria-label="Buscar por texto"
                title="Buscar por texto"
                onClick={() => setSearchOpen((prev) => !prev)}
              >
                {searchQuery.trim().length > 0 && (
                  <span className="feed-icon-tile__dot" aria-hidden="true" />
                )}
                <MaterialIcon name="search" filled={searchOpen || searchQuery.trim().length > 0} />
              </button>
              {STATUS_FILTER_OPTIONS.map((opt) => {
                const count =
                  opt.id === 'needs-my-pick'
                    ? statusCounts.needsMyPick
                    : opt.id === 'near-quorum'
                      ? statusCounts.nearQuorum
                      : opt.id === 'reached'
                        ? statusCounts.reached
                        : statusCounts.myPicks;
                const active = statusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={active ? 'feed-icon-tile feed-icon-tile--active' : 'feed-icon-tile'}
                    aria-pressed={active}
                    aria-label={`${opt.label} (${count})`}
                    title={`${opt.label} (${count})`}
                    onClick={() => setStatusFilter(active ? 'all' : opt.id)}
                  >
                    <span className="feed-icon-tile__count gov-tabular">{count}</span>
                    <MaterialIcon name={opt.icon} filled={active} />
                  </button>
                );
              })}

              <SelectMenu
                variant="tile"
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

              <SelectMenu
                variant="tile"
                icon="sort"
                ariaLabel="Ordenar home"
                align="right"
                direction="up"
                value={sortBy}
                active={sortBy !== 'quorum'}
                onChange={(next) => setSortBy(next as SortBy)}
                options={[
                  { value: 'quorum', label: 'Mais perto do quórum' },
                  { value: 'activity', label: 'Atividade recente' },
                  { value: 'recent', label: 'Mais recentes' },
                  { value: 'picks', label: 'Mais apoiadas' },
                ]}
              />
            </div>
          </div>
        </section>
      )}

      <FloatingPill ariaLabel="Ações da home">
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
          icon="filter_list"
          ariaPressed={filtersOpen}
          ariaLabel="Filtros e busca"
          active={filtersOpen}
          showDot={hasActiveFilters}
          onClick={() => setFiltersOpen((prev) => !prev)}
        />
      </FloatingPill>
    </div>
  );
}
