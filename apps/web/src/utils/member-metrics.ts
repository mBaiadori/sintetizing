import type {
  CommunityProjection,
  MemberStatus,
  MemberView,
  ProposalSummaryView,
} from '@sintetizing/domain';
import { compareProposalsRanked } from './subject-attention.js';

export type MemberSortKey =
  | 'ranking'
  | 'picksReceived'
  | 'picksGiven'
  | 'proposals'
  | 'leading'
  | 'invites'
  | 'investments'
  | 'joined';

export type MemberSortDirection = 'desc' | 'asc';

export type MemberStatusFilter = 'all' | MemberStatus;

export interface MemberCommunityStats {
  readonly member: MemberView;
  /** Soma dos picks recebidos nas propostas publicadas pelo membro. */
  readonly picksReceived: number;
  /** Total de picks emitidos pelo membro na comunidade (propostas, regras e investimentos). */
  readonly picksGiven: number;
  /** Total de propostas publicadas pelo membro. */
  readonly proposalCount: number;
  /** Assuntos em que a proposta líder atual/final pertence ao membro. */
  readonly leadingProposalCount: number;
  /** Quantidade de membros apadrinhados diretamente por este membro. */
  readonly invitesCount: number;
  /** Lista de membros apadrinhados por este membro, do mais recente ao mais antigo. */
  readonly invitedMembers: readonly MemberView[];
  /** Saldo líquido de investimento aprovado (quando o módulo está ativo). */
  readonly investedUnits: number;
  /** Pontuação composta usada no critério padrão "Ranking". */
  readonly rankingScore: number;
}

export interface CommunityMembersSummary {
  readonly totalMembers: number;
  readonly activeMembers: number;
  readonly inactiveMembers: number;
  readonly leftMembers: number;
  readonly totalProposals: number;
  readonly totalLeadingSubjects: number;
  readonly totalPicksReceived: number;
  readonly totalPicksGiven: number;
  readonly totalInvites: number;
}

export interface MemberCommunityReport {
  readonly members: readonly MemberCommunityStats[];
  readonly byPubHex: ReadonlyMap<string, MemberCommunityStats>;
  readonly summary: CommunityMembersSummary;
}

function resolveLeadingAuthorByScope(
  proposals: readonly ProposalSummaryView[],
): ReadonlyMap<string, number> {
  const byScope = new Map<string, ProposalSummaryView[]>();
  for (const prop of proposals) {
    const list = byScope.get(prop.scope) ?? [];
    list.push(prop);
    byScope.set(prop.scope, list);
  }

  const leadingCounts = new Map<string, number>();
  for (const scopeProps of byScope.values()) {
    const ranked = [...scopeProps].sort(compareProposalsRanked);
    const leader = ranked[0];
    if (!leader) {
      continue;
    }
    const qualifies =
      leader.pickCount > 0 || leader.status === 'APPROVED' || leader.status === 'CONSENSUS';
    if (!qualifies) {
      continue;
    }
    leadingCounts.set(leader.authorPubHex, (leadingCounts.get(leader.authorPubHex) ?? 0) + 1);
  }
  return leadingCounts;
}

/**
 * Consolida os indicadores de participação e relevância de cada membro na comunidade
 * a partir da projeção atual (sem alterar o protocolo wire ou armazenamento).
 */
export function buildMemberCommunityReport(
  projection: CommunityProjection | null,
): MemberCommunityReport {
  if (!projection || projection.members.length === 0) {
    return {
      members: [],
      byPubHex: new Map(),
      summary: {
        totalMembers: 0,
        activeMembers: 0,
        inactiveMembers: 0,
        leftMembers: 0,
        totalProposals: 0,
        totalLeadingSubjects: 0,
        totalPicksReceived: 0,
        totalPicksGiven: 0,
        totalInvites: 0,
      },
    };
  }

  const proposalsByAuthor = new Map<string, number>();
  const picksReceivedByAuthor = new Map<string, number>();
  let totalPicksReceived = 0;

  for (const prop of projection.proposals) {
    proposalsByAuthor.set(prop.authorPubHex, (proposalsByAuthor.get(prop.authorPubHex) ?? 0) + 1);
    picksReceivedByAuthor.set(
      prop.authorPubHex,
      (picksReceivedByAuthor.get(prop.authorPubHex) ?? 0) + prop.pickCount,
    );
    totalPicksReceived += prop.pickCount;
  }

  const leadingByAuthor = resolveLeadingAuthorByScope(projection.proposals);

  const invitedMembersBySponsor = new Map<string, MemberView[]>();
  for (const member of projection.members) {
    if (!member.invitedByPubHex) {
      continue;
    }
    const list = invitedMembersBySponsor.get(member.invitedByPubHex) ?? [];
    list.push(member);
    invitedMembersBySponsor.set(member.invitedByPubHex, list);
  }
  for (const list of invitedMembersBySponsor.values()) {
    list.sort((a, b) => b.joinedAtMs - a.joinedAtMs || a.pubHex.localeCompare(b.pubHex));
  }

  const investedUnitsByPub = new Map<string, number>();
  for (const inv of projection.investmentLedger.investments) {
    if (inv.status !== 'APPROVED') {
      continue;
    }
    const prev = investedUnitsByPub.get(inv.investorPubHex) ?? 0;
    const delta = inv.operation === 'CONTRIBUTION' ? inv.units : -inv.units;
    investedUnitsByPub.set(inv.investorPubHex, prev + delta);
  }

  let activeMembers = 0;
  let inactiveMembers = 0;
  let leftMembers = 0;
  let totalPicksGiven = 0;
  let totalInvites = 0;
  let totalLeadingSubjects = 0;

  const byPubHex = new Map<string, MemberCommunityStats>();
  const members: MemberCommunityStats[] = projection.members.map((member) => {
    if (member.status === 'ACTIVE') activeMembers += 1;
    else if (member.status === 'INACTIVE') inactiveMembers += 1;
    else leftMembers += 1;

    const picksReceived = picksReceivedByAuthor.get(member.pubHex) ?? 0;
    const picksGiven = member.pickCount;
    const proposalCount = proposalsByAuthor.get(member.pubHex) ?? 0;
    const leadingProposalCount = leadingByAuthor.get(member.pubHex) ?? 0;
    const invitedMembers = invitedMembersBySponsor.get(member.pubHex) ?? [];
    const invitesCount = invitedMembers.length;
    const investedUnits = investedUnitsByPub.get(member.pubHex) ?? 0;

    totalPicksGiven += picksGiven;
    totalInvites += invitesCount;
    totalLeadingSubjects += leadingProposalCount;

    const rankingScore =
      leadingProposalCount * 10 +
      picksReceived * 3 +
      picksGiven +
      proposalCount * 2 +
      invitesCount * 2;

    const stats: MemberCommunityStats = {
      member,
      picksReceived,
      picksGiven,
      proposalCount,
      leadingProposalCount,
      invitesCount,
      invitedMembers,
      investedUnits,
      rankingScore,
    };
    byPubHex.set(member.pubHex, stats);
    return stats;
  });

  return {
    members,
    byPubHex,
    summary: {
      totalMembers: members.length,
      activeMembers,
      inactiveMembers,
      leftMembers,
      totalProposals: projection.proposals.length,
      totalLeadingSubjects,
      totalPicksReceived,
      totalPicksGiven,
      totalInvites,
    },
  };
}

function getMetricValue(stats: MemberCommunityStats, key: MemberSortKey): number {
  switch (key) {
    case 'ranking':
      return stats.rankingScore;
    case 'picksReceived':
      return stats.picksReceived;
    case 'picksGiven':
      return stats.picksGiven;
    case 'proposals':
      return stats.proposalCount;
    case 'leading':
      return stats.leadingProposalCount;
    case 'invites':
      return stats.invitesCount;
    case 'investments':
      return stats.investedUnits;
    case 'joined':
      return stats.member.joinedAtMs;
  }
}

export function compareMemberStats(
  a: MemberCommunityStats,
  b: MemberCommunityStats,
  sortBy: MemberSortKey,
  direction: MemberSortDirection,
): number {
  const primaryA = getMetricValue(a, sortBy);
  const primaryB = getMetricValue(b, sortBy);
  if (primaryA !== primaryB) {
    return direction === 'desc' ? primaryB - primaryA : primaryA - primaryB;
  }

  // Desempate consistente privilegiando impacto e antiguidade
  if (b.leadingProposalCount !== a.leadingProposalCount) {
    return b.leadingProposalCount - a.leadingProposalCount;
  }
  if (b.picksReceived !== a.picksReceived) {
    return b.picksReceived - a.picksReceived;
  }
  if (b.picksGiven !== a.picksGiven) {
    return b.picksGiven - a.picksGiven;
  }
  if (b.proposalCount !== a.proposalCount) {
    return b.proposalCount - a.proposalCount;
  }
  if (b.invitesCount !== a.invitesCount) {
    return b.invitesCount - a.invitesCount;
  }
  if (a.member.joinedAtMs !== b.member.joinedAtMs) {
    return a.member.joinedAtMs - b.member.joinedAtMs;
  }
  return a.member.pubHex.localeCompare(b.member.pubHex);
}
