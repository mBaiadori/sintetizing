import type {
  CategorySummaryView,
  CommunityConfigVersion,
  CommunityProjection,
  ProposalSummaryView,
  SubjectSummaryView,
} from '@sintetizing/domain';
import { useEffect, useMemo, useRef, useState } from 'react';
import { computeHeatInfo, GENERAL_CATEGORY_ID, HeatInfo, shortHex } from '../utils/format.js';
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

type FeedMode = 'subjects' | 'proposals';
type StatusFilter = 'all' | 'needs-my-pick' | 'near-quorum' | 'reached' | 'my-picks';
type SortBy = 'quorum' | 'activity' | 'recent' | 'picks';

const ALL_CATEGORIES_FILTER = '__all__';
const FEED_FILTER_STORAGE_PREFIX = 'sintetize:feed-filters:v1:';

interface PersistedFeedFilters {
  readonly feedMode: FeedMode;
  readonly statusFilter: StatusFilter;
  readonly categoryFilter: string;
  readonly sortBy: SortBy;
  readonly searchQuery: string;
}

const VALID_FEED_MODES = new Set<FeedMode>(['subjects', 'proposals']);
const VALID_STATUS_FILTERS = new Set<StatusFilter>([
  'all',
  'needs-my-pick',
  'near-quorum',
  'reached',
  'my-picks',
]);
const VALID_SORT_BY = new Set<SortBy>(['quorum', 'activity', 'recent', 'picks']);
const VALID_STATUS_ORDER: readonly StatusFilter[] = [
  'all',
  'needs-my-pick',
  'near-quorum',
  'reached',
  'my-picks',
];

function loadFeedFilters(communityId: string): PersistedFeedFilters {
  const defaults: PersistedFeedFilters = {
    feedMode: 'subjects',
    statusFilter: 'all',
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
    const feedMode =
      typeof rec.feedMode === 'string' && VALID_FEED_MODES.has(rec.feedMode as FeedMode)
        ? (rec.feedMode as FeedMode)
        : defaults.feedMode;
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
    return { feedMode, statusFilter, categoryFilter, sortBy, searchQuery };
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

function matchesStatusFilter(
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
  onPickProposal: _onPickProposal,
  onShareProposal: _onShareProposal,
  onSupportConfigVersion: _onSupportConfigVersion,
  onOpenCommunitySettings,
}: CommunityFeedViewProps) {
  const communityId = projection?.communityId ?? null;
  const initialFilters = useMemo(
    () => (communityId ? loadFeedFilters(communityId) : null),
    [communityId],
  );

  const [feedMode, setFeedMode] = useState<FeedMode>(() => initialFilters?.feedMode ?? 'subjects');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    () => initialFilters?.statusFilter ?? 'all',
  );
  const [categoryFilter, setCategoryFilter] = useState<string>(
    () => initialFilters?.categoryFilter ?? ALL_CATEGORIES_FILTER,
  );
  const [sortBy, setSortBy] = useState<SortBy>(() => initialFilters?.sortBy ?? 'quorum');
  const [searchQuery, setSearchQuery] = useState(() => initialFilters?.searchQuery ?? '');
  const [searchOpen, setSearchOpen] = useState(() =>
    Boolean(initialFilters?.searchQuery && initialFilters.searchQuery.trim().length > 0),
  );
  const [hydratedCommunityId, setHydratedCommunityId] = useState<string | null>(communityId);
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
    const currentIndex = VALID_STATUS_ORDER.indexOf(statusFilter);
    const step = dx < 0 ? 1 : -1;
    const nextIndex = (currentIndex + step + VALID_STATUS_ORDER.length) % VALID_STATUS_ORDER.length;
    setStatusFilter(VALID_STATUS_ORDER[nextIndex] ?? 'all');
  };

  useEffect(() => {
    if (!communityId || communityId === hydratedCommunityId) {
      return;
    }
    const restored = loadFeedFilters(communityId);
    setFeedMode(restored.feedMode);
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
      feedMode,
      statusFilter,
      categoryFilter,
      sortBy,
      searchQuery,
    });
  }, [
    communityId,
    hydratedCommunityId,
    feedMode,
    statusFilter,
    categoryFilter,
    sortBy,
    searchQuery,
  ]);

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

  const { subjectItems, proposalItems, pendingConfigs } = useMemo(() => {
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

  const statusCounts = useMemo(() => {
    if (feedMode === 'subjects') {
      return {
        all: subjectItems.length,
        needsMyPick: subjectItems.filter(
          (i) => i.proposals.length > 0 && i.myPickedProposal === null,
        ).length,
        nearQuorum: subjectItems.filter(
          (i) => !i.heat.quorumReached && i.heat.quorumProgressPct >= 50,
        ).length,
        reached: subjectItems.filter((i) => i.heat.quorumReached).length,
        myPicks: subjectItems.filter((i) => i.myPickedProposal !== null).length,
      };
    }

    return {
      all: proposalItems.length,
      needsMyPick: proposalItems.filter((i) => !i.isMyPick).length,
      nearQuorum: proposalItems.filter(
        (i) => !i.heat.quorumReached && i.heat.quorumProgressPct >= 50,
      ).length,
      reached: proposalItems.filter((i) => i.heat.quorumReached).length,
      myPicks: proposalItems.filter((i) => i.isMyPick).length,
    };
  }, [feedMode, subjectItems, proposalItems]);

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
          item.leadingProposal?.title ?? '',
          item.leadingProposal?.body ?? '',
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

  const visibleProposals = useMemo(() => {
    const filtered = proposalItems.filter((item) => {
      if (!matchesStatusFilter(statusFilter, item.heat, item.isMyPick, true)) {
        return false;
      }
      if (categoryFilter !== ALL_CATEGORIES_FILTER && item.categoryId !== categoryFilter) {
        return false;
      }
      if (normalizedQuery) {
        const haystack = [
          item.proposal.title,
          item.proposal.body,
          item.authorLabel,
          item.categoryTitle,
          item.subject?.title ?? '',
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
        a.proposal.pickCount,
        b.proposal.pickCount,
        a.proposal.timestampMs,
        b.proposal.timestampMs,
        a.lastActivityMs,
        b.lastActivityMs,
      ),
    );
  }, [proposalItems, statusFilter, categoryFilter, normalizedQuery, sortBy]);

  const hasActiveFilters =
    statusFilter !== 'all' ||
    categoryFilter !== ALL_CATEGORIES_FILTER ||
    sortBy !== 'quorum' ||
    normalizedQuery.length > 0;

  const clearFilters = () => {
    setStatusFilter('all');
    setCategoryFilter(ALL_CATEGORIES_FILTER);
    setSortBy('quorum');
    setSearchQuery('');
  };

  const targetNewSubjectCategory =
    categoryFilter !== ALL_CATEGORIES_FILTER ? categoryFilter : GENERAL_CATEGORY_ID;

  const totalItemsInMode = feedMode === 'subjects' ? subjectItems.length : proposalItems.length;
  const visibleItemsCount =
    feedMode === 'subjects' ? visibleSubjects.length : visibleProposals.length;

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
              <h2 className="md-title-medium">
                {feedMode === 'subjects'
                  ? 'Nenhum assunto nesta comunidade ainda'
                  : 'Nenhuma proposta publicada ainda'}
              </h2>
              <p className="md-body-medium">
                Abra o primeiro assunto para iniciar as deliberações e colher apoios da comunidade.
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
              {feedMode === 'subjects'
                ? visibleSubjects.map((item) => {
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

                    return (
                      <article
                        key={subject.docIdHex}
                        className={rowClass}
                        title={
                          subject.isExpired
                            ? 'Prazo encerrado'
                            : needsMyPick
                              ? 'Aguardando seu apoio'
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
                            {myPickedProposal && (
                              <span className="feed-row__my-pick">· Você apoiou</span>
                            )}
                          </div>
                        </div>

                        <div className="feed-row__quorum">
                          {subject.quorumPct === null ? (
                            <span className="feed-quorum-num gov-tabular">
                              {leadingProposal?.pickCount ?? 0} apoio(s)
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
                    );
                  })
                : visibleProposals.map((item) => {
                    const { proposal, subject, heat, isFork } = item;
                    const isExpired = proposal.status === 'EXPIRED';
                    const isPickedOrApproved =
                      item.isMyPick || proposal.status === 'APPROVED' || heat.quorumReached;
                    const needsMyPick = !item.isMyPick && proposal.isVotingOpen;
                    const rowClass = [
                      'feed-row',
                      isExpired
                        ? 'feed-row--expired'
                        : isPickedOrApproved
                          ? 'feed-row--consensus'
                          : needsMyPick
                            ? 'feed-row--pending'
                            : '',
                    ]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <article
                        key={proposal.docIdHex}
                        className={rowClass}
                        title={
                          isExpired
                            ? 'Prazo encerrado'
                            : item.isMyPick
                              ? 'Você apoiou esta proposta'
                              : needsMyPick
                                ? 'Aguardando seu apoio'
                                : undefined
                        }
                        onClick={() =>
                          onOpenProposal(item.categoryId, proposal.scope, proposal.docIdHex)
                        }
                      >
                        <div className="feed-row__main">
                          <div className="feed-row__title-line">
                            <button
                              type="button"
                              className="feed-row__title"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenProposal(item.categoryId, proposal.scope, proposal.docIdHex);
                              }}
                            >
                              <span>{proposal.title}</span>
                            </button>

                            {proposal.status === 'APPROVED' ? (
                              <span className="feed-status feed-status--consensus">Aprovada</span>
                            ) : isExpired ? null : heat.quorumReached ? (
                              <span className="feed-status feed-status--consensus">Consenso</span>
                            ) : isFork ? (
                              <span className="feed-row__muted">Fork</span>
                            ) : null}
                          </div>

                          <div className="feed-row__subline">
                            {subject && (
                              <>
                                <button
                                  type="button"
                                  className="feed-row__link feed-row__link--muted"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenSubject(item.categoryId, subject.scope);
                                  }}
                                >
                                  em #{subject.title}
                                </button>
                                <span
                                  className="feed-row__muted"
                                  style={{ flexShrink: 0 }}
                                  aria-hidden="true"
                                >
                                  ·
                                </span>
                              </>
                            )}

                            <button
                              type="button"
                              className="feed-row__link feed-row__link--muted"
                              style={{ flexShrink: 0 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setCategoryFilter(item.categoryId);
                              }}
                              title={`Filtrar por ${item.categoryTitle}`}
                            >
                              {item.categoryTitle}
                            </button>

                            <span className="feed-row__muted" style={{ flexShrink: 0 }}>
                              · {item.authorLabel}
                            </span>
                          </div>
                        </div>

                        <div className="feed-row__quorum">
                          {proposal.quorumPct === null ? (
                            <span className="feed-quorum-num gov-tabular">
                              {proposal.pickCount} apoio(s)
                            </span>
                          ) : (
                            <span
                              className={
                                heat.quorumReached
                                  ? 'feed-quorum-num feed-quorum-num--consensus gov-tabular'
                                  : 'feed-quorum-num gov-tabular'
                              }
                            >
                              {proposal.pickCount}/{item.requiredVotes}
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
            </div>
          )}
        </div>
      </div>

      {/* Barra de busca e filtros fixada na base (zona do polegar, acima do menu inferior) */}
      <section className="feed-dock-bottom" aria-label="Filtros e busca da home">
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
                  placeholder={
                    feedMode === 'subjects'
                      ? 'Buscar assuntos por título ou palavra-chave...'
                      : 'Buscar propostas por título, autor ou assunto...'
                  }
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
            {(
              [
                {
                  id: 'needs-my-pick',
                  label: 'Sem apoio',
                  icon: 'how_to_vote',
                  count: statusCounts.needsMyPick,
                },
                {
                  id: 'near-quorum',
                  label: 'Quase lá',
                  icon: 'local_fire_department',
                  count: statusCounts.nearQuorum,
                },
                {
                  id: 'reached',
                  label: 'Consenso',
                  icon: 'check_circle',
                  count: statusCounts.reached,
                },
                {
                  id: 'my-picks',
                  label: 'Apoiados',
                  icon: 'verified_user',
                  count: statusCounts.myPicks,
                },
              ] as const
            ).map((item) => {
              const active = statusFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={active ? 'feed-icon-tile feed-icon-tile--active' : 'feed-icon-tile'}
                  aria-pressed={active}
                  aria-label={`${item.label} (${item.count})`}
                  title={`${item.label} (${item.count})`}
                  onClick={() => setStatusFilter(active ? 'all' : item.id)}
                >
                  <span className="feed-icon-tile__count gov-tabular">{item.count}</span>
                  <MaterialIcon name={item.icon} filled={active} />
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

          <div
            className="segmented-tabs feed-mode-tabs"
            role="tablist"
            aria-label="Visualização da home"
          >
            <button
              type="button"
              role="tab"
              aria-selected={feedMode === 'subjects'}
              aria-label={`Assuntos (${subjectItems.length})`}
              title={`Assuntos (${subjectItems.length})`}
              className={
                feedMode === 'subjects' ? 'segmented-tab segmented-tab--active' : 'segmented-tab'
              }
              onClick={() => setFeedMode('subjects')}
            >
              <MaterialIcon name="forum" />
              <span className="gov-tabular">{subjectItems.length}</span>
            </button>

            <span className="feed-mode-tabs__sep" aria-hidden="true">
              |
            </span>

            <button
              type="button"
              role="tab"
              aria-selected={feedMode === 'proposals'}
              aria-label={`Propostas (${proposalItems.length})`}
              title={`Propostas (${proposalItems.length})`}
              className={
                feedMode === 'proposals' ? 'segmented-tab segmented-tab--active' : 'segmented-tab'
              }
              onClick={() => setFeedMode('proposals')}
            >
              <MaterialIcon name="ballot" />
              <span className="gov-tabular">{proposalItems.length}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
