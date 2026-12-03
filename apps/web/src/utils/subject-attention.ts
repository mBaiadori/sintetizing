import type {
  CategorySummaryView,
  CommunityProjection,
  ProposalSummaryView,
  SubjectSummaryView,
} from '@sintetizing/domain';
import { GENERAL_CATEGORY_ID } from './format.js';

const SEEN_STORAGE_PREFIX = 'sintetize:seen-subjects:v1:';
const HOURS_48_IN_MS = 48 * 60 * 60 * 1000;
const HOURS_24_IN_MS = 24 * 60 * 60 * 1000;

export type SubjectAttentionKind =
  | 'NEEDS_FIRST_SUPPORT'
  | 'HAS_NEW_PROPOSAL'
  | 'NEW_SUBJECT'
  | 'NO_PROPOSALS_YET'
  | 'UP_TO_DATE'
  | 'DECIDED'
  | 'EXPIRED_NO_WINNER';

export type HomeFilterTab = 'needs-review' | 'new-proposals' | 'open' | 'approved' | 'all';

export interface UrgencyCue {
  readonly tone: 'warning' | 'consensus' | 'primary' | 'neutral';
  readonly label: string;
  readonly sortPriority: number;
}

export interface EvaluatedSubjectItem {
  readonly subject: SubjectSummaryView;
  readonly categoryId: string;
  readonly categoryTitle: string;
  readonly proposalsRanked: readonly ProposalSummaryView[];
  readonly leadingProposal: ProposalSummaryView | null;
  readonly mySupportedProposal: ProposalSummaryView | null;
  readonly newProposalIdsSinceSeen: ReadonlySet<string>;
  readonly attention: SubjectAttentionKind;
  readonly isUnreadBold: boolean;
  readonly urgency: UrgencyCue;
  readonly lastActivityMs: number;
}

function getSeenStorageKey(communityId: string): string {
  return `${SEEN_STORAGE_PREFIX}${communityId}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Carrega o mapa de timestamps de última visualização por assunto (`subject.scope`)
 * com validação estrita de borda sobre o `localStorage`.
 */
export function loadSeenSubjectsMap(communityId: string): Readonly<Record<string, number>> {
  if (typeof window === 'undefined' || !communityId) {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(getSeenStorageKey(communityId));
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed)) {
      return {};
    }
    const sanitized: Record<string, number> = {};
    for (const [scope, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        sanitized[scope] = value;
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

/**
 * Registra localmente que o membro abriu e visualizou o assunto até `seenAtMs`.
 */
export function markSubjectSeen(
  communityId: string,
  subjectScope: string,
  seenAtMs: number,
): Readonly<Record<string, number>> {
  const current = loadSeenSubjectsMap(communityId);
  if (!communityId || !subjectScope || !Number.isFinite(seenAtMs) || seenAtMs < 0) {
    return current;
  }
  const previous = current[subjectScope] ?? 0;
  const nextSeenMs = Math.max(previous, seenAtMs);
  if (nextSeenMs === previous && subjectScope in current) {
    return current;
  }
  const updated: Record<string, number> = {
    ...current,
    [subjectScope]: nextSeenMs,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getSeenStorageKey(communityId), JSON.stringify(updated));
    } catch {
      // Ignora falhas de cota ou modo privado sem quebrar a navegação
    }
  }
  return updated;
}

function buildCategoryMap(
  categories: readonly CategorySummaryView[],
): ReadonlyMap<string, CategorySummaryView> {
  const map = new Map<string, CategorySummaryView>();
  for (const category of categories) {
    map.set(category.docIdHex, category);
  }
  return map;
}

function buildMyLastPickByScope(
  projection: CommunityProjection,
  myPubHex: string,
): ReadonlyMap<string, number> {
  const map = new Map<string, number>();
  if (!myPubHex) {
    return map;
  }
  for (const entry of projection.pickHistory) {
    if (entry.kind !== 'PROPOSAL' || entry.authorPubHex !== myPubHex) {
      continue;
    }
    const previous = map.get(entry.scope) ?? 0;
    if (entry.timestampMs > previous) {
      map.set(entry.scope, entry.timestampMs);
    }
  }
  return map;
}

export function compareProposalsRanked(a: ProposalSummaryView, b: ProposalSummaryView): number {
  if (b.pickCount !== a.pickCount) {
    return b.pickCount - a.pickCount;
  }
  if (b.timestampMs !== a.timestampMs) {
    return b.timestampMs - a.timestampMs;
  }
  return a.docIdHex.localeCompare(b.docIdHex);
}

function computeUrgencyCue(params: {
  readonly subject: SubjectSummaryView;
  readonly proposalsRanked: readonly ProposalSummaryView[];
  readonly leadingProposal: ProposalSummaryView | null;
  readonly attention: SubjectAttentionKind;
  readonly nowMs: number;
}): UrgencyCue {
  const { subject, proposalsRanked, leadingProposal, attention, nowMs } = params;

  if (attention === 'DECIDED') {
    const hasConsensus = proposalsRanked.some((proposal) => proposal.status === 'CONSENSUS');
    return {
      tone: 'consensus',
      label: hasConsensus ? 'Consenso atingido' : 'Aprovada',
      sortPriority: 4,
    };
  }

  if (attention === 'EXPIRED_NO_WINNER') {
    return {
      tone: 'neutral',
      label: 'Encerrado sem aprovação',
      sortPriority: 5,
    };
  }

  const topPicks = leadingProposal?.pickCount ?? 0;

  if (subject.deadlineUnixSeconds !== null) {
    const remainingMs = subject.deadlineUnixSeconds * 1000 - nowMs;
    const isUrgent = remainingMs <= HOURS_48_IN_MS;
    const timeLabel =
      remainingMs <= HOURS_24_IN_MS
        ? 'Encerra hoje'
        : `Encerra em ${Math.max(1, Math.ceil(remainingMs / HOURS_24_IN_MS))}d`;
    const supportPart =
      subject.requiredVotes > 0
        ? `${topPicks}/${subject.requiredVotes} picks`
        : `${topPicks} ${topPicks === 1 ? 'pick' : 'picks'}`;
    return {
      tone: isUrgent ? 'warning' : 'neutral',
      label: `${timeLabel} · ${supportPart}`,
      sortPriority: isUrgent ? 1 : 2,
    };
  }

  if (proposalsRanked.length === 0) {
    return {
      tone: 'neutral',
      label: 'Sem propostas ainda',
      sortPriority: 3,
    };
  }

  if (subject.quorumPct !== null && subject.requiredVotes > 0) {
    const missing = Math.max(0, subject.requiredVotes - topPicks);
    if (missing === 0) {
      return {
        tone: 'consensus',
        label: 'Quórum atingido',
        sortPriority: 2,
      };
    }
    const closenessOffset = Math.min(0.99, missing / subject.requiredVotes);
    return {
      tone: 'primary',
      label: missing === 1 ? 'Falta 1 pick para aprovar' : `Faltam ${missing} picks para aprovar`,
      sortPriority: 2 + closenessOffset,
    };
  }

  return {
    tone: 'neutral',
    label: `Líder com ${topPicks} ${topPicks === 1 ? 'pick' : 'picks'}`,
    sortPriority: 3,
  };
}

/**
 * Avalia todos os assuntos da comunidade quanto a novidade, estado de apoio do membro
 * e urgência em linguagem cidadã (sem jargões técnicos).
 */
export function evaluateCommunitySubjects(params: {
  readonly projection: CommunityProjection;
  readonly myPubHex: string;
  readonly seenMap: Readonly<Record<string, number>>;
  readonly hiddenDocIds?: ReadonlySet<string> | undefined;
  readonly nowMs?: number | undefined;
}): readonly EvaluatedSubjectItem[] {
  const { projection, myPubHex, seenMap, hiddenDocIds } = params;
  const nowMs = params.nowMs ?? Date.now();
  const categoryMap = buildCategoryMap(projection.categories);
  const myLastPickByScope = buildMyLastPickByScope(projection, myPubHex);

  const proposalsByScope = new Map<string, ProposalSummaryView[]>();
  for (const proposal of projection.proposals) {
    if (hiddenDocIds?.has(proposal.docIdHex)) {
      continue;
    }
    const list = proposalsByScope.get(proposal.scope);
    if (list) {
      list.push(proposal);
    } else {
      proposalsByScope.set(proposal.scope, [proposal]);
    }
  }

  const results: EvaluatedSubjectItem[] = [];
  for (const subject of projection.subjects) {
    if (hiddenDocIds?.has(subject.docIdHex)) {
      continue;
    }

    const category =
      subject.categoryHashHex !== null ? categoryMap.get(subject.categoryHashHex) : undefined;
    const categoryId = category ? category.docIdHex : GENERAL_CATEGORY_ID;
    const categoryTitle = category ? category.title : 'Geral';

    const proposalsRanked = [...(proposalsByScope.get(subject.scope) ?? [])].sort(
      compareProposalsRanked,
    );
    const leadingProposal = proposalsRanked[0] ?? null;
    const mySupportedProposal = myPubHex
      ? (proposalsRanked.find((proposal) => proposal.supporterPubs.includes(myPubHex)) ?? null)
      : null;

    const myLastPickMs = myLastPickByScope.get(subject.scope) ?? 0;
    const lastSeenMs = seenMap[subject.scope] ?? 0;
    const baselineSeenMs = Math.max(myLastPickMs, lastSeenMs);

    const newProposalIdsSinceSeen = new Set<string>();
    if (mySupportedProposal !== null) {
      for (const proposal of proposalsRanked) {
        if (
          proposal.isVotingOpen &&
          proposal.docIdHex !== mySupportedProposal.docIdHex &&
          proposal.timestampMs > baselineSeenMs
        ) {
          newProposalIdsSinceSeen.add(proposal.docIdHex);
        }
      }
    }

    const hasDecidedProposal = proposalsRanked.some(
      (proposal) => proposal.status === 'CONSENSUS' || proposal.status === 'APPROVED',
    );

    const isUnseenNewSubject =
      proposalsRanked.length === 0 &&
      subject.timestampMs > lastSeenMs &&
      (!myPubHex || subject.authorPubHex !== myPubHex);

    let attention: SubjectAttentionKind;
    if (subject.isExpired || hasDecidedProposal) {
      attention = hasDecidedProposal ? 'DECIDED' : 'EXPIRED_NO_WINNER';
    } else if (proposalsRanked.length === 0) {
      attention = isUnseenNewSubject ? 'NEW_SUBJECT' : 'NO_PROPOSALS_YET';
    } else if (mySupportedProposal === null) {
      attention = 'NEEDS_FIRST_SUPPORT';
    } else if (newProposalIdsSinceSeen.size > 0) {
      attention = 'HAS_NEW_PROPOSAL';
    } else {
      attention = 'UP_TO_DATE';
    }

    const isUnreadBold =
      attention === 'NEEDS_FIRST_SUPPORT' ||
      attention === 'HAS_NEW_PROPOSAL' ||
      attention === 'NEW_SUBJECT';

    const urgency = computeUrgencyCue({
      subject,
      proposalsRanked,
      leadingProposal,
      attention,
      nowMs,
    });

    let lastActivityMs = subject.timestampMs;
    for (const proposal of proposalsRanked) {
      if (proposal.timestampMs > lastActivityMs) {
        lastActivityMs = proposal.timestampMs;
      }
    }

    results.push({
      subject,
      categoryId,
      categoryTitle,
      proposalsRanked,
      leadingProposal,
      mySupportedProposal,
      newProposalIdsSinceSeen,
      attention,
      isUnreadBold,
      urgency,
      lastActivityMs,
    });
  }

  return results;
}

/**
 * Filtra os assuntos avaliados por aba e termo de busca, ordenando por urgência,
 * pendência de leitura/apoio e atividade recente.
 */
export function filterAndSortHomeSubjects(
  items: readonly EvaluatedSubjectItem[],
  tab: HomeFilterTab,
  searchQuery: string,
): readonly EvaluatedSubjectItem[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (tab === 'needs-review') {
      if (item.attention !== 'NEEDS_FIRST_SUPPORT') {
        return false;
      }
    } else if (tab === 'new-proposals') {
      if (item.attention !== 'HAS_NEW_PROPOSAL' && item.attention !== 'NEW_SUBJECT') {
        return false;
      }
    } else if (tab === 'open') {
      if (item.attention === 'DECIDED' || item.attention === 'EXPIRED_NO_WINNER') {
        return false;
      }
    } else if (tab === 'approved') {
      if (item.attention !== 'DECIDED') {
        return false;
      }
    }

    if (!normalizedQuery) {
      return true;
    }

    return (
      item.subject.title.toLowerCase().includes(normalizedQuery) ||
      item.subject.body.toLowerCase().includes(normalizedQuery) ||
      item.categoryTitle.toLowerCase().includes(normalizedQuery) ||
      (item.leadingProposal?.title.toLowerCase().includes(normalizedQuery) ?? false)
    );
  });

  return [...filtered].sort((a, b) => {
    if (a.urgency.sortPriority !== b.urgency.sortPriority) {
      return a.urgency.sortPriority - b.urgency.sortPriority;
    }
    if (a.isUnreadBold !== b.isUnreadBold) {
      return a.isUnreadBold ? -1 : 1;
    }
    return b.lastActivityMs - a.lastActivityMs;
  });
}
