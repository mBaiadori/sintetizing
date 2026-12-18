import { bytesToHex } from '@noble/hashes/utils';
import {
  DocType,
  InvestmentOperation,
  InvestmentPickAction,
  readDeadlineBlock,
  readInvtInvestorPubBlock,
  readInvtOperationBlock,
  readInvtPickActionBlock,
  readInvtUnitsBlock,
  readPickTargetBlock,
  readUtf8Block,
  Tag,
} from '@sintetizing/wire';
import {
  compareChronological,
  computeEpochIndex,
  computeQuorumRequired,
  ConfigTimelineEntry,
  extractProposalFields,
  getActiveMembersSetAt,
  getConfigEntryActiveAt,
  isNewerSeqOrTime,
  MAX_CLOCK_SKEW_MS,
  MutableMemberState,
  VerifiedEnvelope,
} from './projection-helpers.js';
import type {
  CommunityConfigVersion,
  InvestmentAuditEventView,
  InvestmentLedgerView,
  InvestmentOperationKind,
  InvestmentPickActionKind,
  InvestmentStatus,
  InvestmentTimelinePoint,
  InvestmentView,
  InvestorShareView,
  MemberStatus,
  ProposalFieldView,
} from './types.js';

export interface InvestmentPickRecord {
  readonly docIdHex: string;
  readonly scope: string;
  readonly authorPubHex: string;
  readonly authorName: string | null;
  readonly targetHex: string;
  readonly action: InvestmentPickActionKind;
  readonly seq: number;
  readonly timestampMs: number;
}

interface ParsedInvestment {
  readonly docIdHex: string;
  readonly parentHashHex: string | null;
  readonly scope: string;
  readonly operation: InvestmentOperationKind;
  readonly units: number;
  readonly title: string;
  readonly body: string;
  readonly fields: readonly ProposalFieldView[];
  readonly authorPubHex: string;
  readonly authorName: string | null;
  readonly investorPubHex: string;
  readonly timestampMs: number;
  readonly deadlineUnixSeconds: number | null;
  readonly deadlineMs: number | null;
}

function resolveChainRoot(docIdHex: string, byId: ReadonlyMap<string, ParsedInvestment>): string {
  let current = byId.get(docIdHex);
  const visited = new Set<string>([docIdHex]);
  while (current?.parentHashHex) {
    const parent = byId.get(current.parentHashHex);
    if (
      !parent ||
      visited.has(parent.docIdHex) ||
      parent.authorPubHex !== current.authorPubHex ||
      parent.timestampMs > current.timestampMs
    ) {
      break;
    }
    visited.add(parent.docIdHex);
    current = parent;
  }
  return current?.docIdHex ?? docIdHex;
}

function allocateBasisPoints(
  entries: ReadonlyArray<{ readonly investorPubHex: string; readonly netUnits: bigint }>,
  totalNet: bigint,
): Map<string, number> {
  const result = new Map<string, number>();
  if (totalNet <= 0n || entries.length === 0) {
    return result;
  }

  const parts = entries.map((entry) => {
    const numerator = entry.netUnits * 10_000n;
    const floorBps = Number(numerator / totalNet);
    const remainder = numerator % totalNet;
    return {
      investorPubHex: entry.investorPubHex,
      floorBps,
      remainder,
    };
  });

  let allocated = 0;
  for (const part of parts) {
    allocated += part.floorBps;
    result.set(part.investorPubHex, part.floorBps);
  }

  const remaining = 10_000 - allocated;
  if (remaining > 0) {
    const sorted = [...parts].sort((a, b) => {
      if (b.remainder !== a.remainder) {
        return b.remainder > a.remainder ? 1 : -1;
      }
      return a.investorPubHex.localeCompare(b.investorPubHex);
    });
    for (let i = 0; i < remaining && i < sorted.length; i += 1) {
      const target = sorted[i]!;
      result.set(target.investorPubHex, (result.get(target.investorPubHex) ?? 0) + 1);
    }
  }

  return result;
}

/**
 * Coleta registros crus de INVESTMENT_PICK válidos em estrutura dentro da comunidade.
 */
export function collectInvestmentPickRecords(
  communityId: string,
  verified: readonly VerifiedEnvelope[],
  membersMap: ReadonlyMap<string, MutableMemberState>,
  nowMs: number,
  maxClockSkewMs: number = MAX_CLOCK_SKEW_MS,
): InvestmentPickRecord[] {
  const records: InvestmentPickRecord[] = [];
  const maxAllowedTs = nowMs + maxClockSkewMs;

  for (const env of verified) {
    if (env.doc.docType !== DocType.INVESTMENT_PICK || env.scope !== communityId) {
      continue;
    }
    if (env.timestampMs <= 0 || env.timestampMs > maxAllowedTs) {
      continue;
    }
    const member = membersMap.get(env.authorPubHex);
    if (!member || env.timestampMs < member.joinedAtMs) {
      continue;
    }
    if (member.leftAtMs !== null && env.timestampMs > member.leftAtMs) {
      continue;
    }
    const targetBlock = env.doc.blocks.find((b) => b.tag === Tag.PICK_TARGET);
    if (!targetBlock) {
      continue;
    }
    const target = readPickTargetBlock(targetBlock);
    if (!target.targetHash) {
      continue;
    }
    const actionBlock = env.doc.blocks.find((b) => b.tag === Tag.INVT_PICK_ACTION);
    const action: InvestmentPickActionKind =
      actionBlock && readInvtPickActionBlock(actionBlock) === InvestmentPickAction.WITHDRAW
        ? 'WITHDRAW'
        : 'SUPPORT';
    const authorNameBlock = env.doc.blocks.find((b) => b.tag === Tag.AUTHOR_NAME);

    records.push({
      docIdHex: env.docIdHex,
      scope: env.scope,
      authorPubHex: env.authorPubHex,
      authorName: authorNameBlock ? readUtf8Block(authorNameBlock) : member.displayName,
      targetHex: bytesToHex(target.targetHash),
      action,
      seq: env.doc.seq,
      timestampMs: env.timestampMs,
    });
  }

  return records.sort(compareChronological);
}

/**
 * Projeta de forma pura e determinística o livro de investimentos (.invt),
 * incluindo aprovação cronológica com selamento de cadeia, trilha de auditoria,
 * invariante de saldo não-negativo em resgates e cálculo dinâmico de participações.
 */
export function projectInvestmentLedger(params: {
  readonly communityId: string;
  readonly sortedVerified: readonly VerifiedEnvelope[];
  readonly membersMap: ReadonlyMap<string, MutableMemberState>;
  readonly timeline: readonly ConfigTimelineEntry[];
  readonly configVersions: readonly CommunityConfigVersion[];
  readonly investmentPicks: readonly InvestmentPickRecord[];
  readonly nowMs: number;
  readonly maxClockSkewMs?: number | undefined;
  readonly genesisTimestampMs?: number | undefined;
  readonly epochDays?: number | undefined;
  readonly maxInvtPerEpoch?: number | undefined;
}): {
  readonly ledger: InvestmentLedgerView;
  readonly validInvestmentPickIds: ReadonlySet<string>;
  readonly investmentTitlesById: ReadonlyMap<string, string>;
} {
  const {
    communityId,
    sortedVerified,
    membersMap,
    timeline,
    configVersions,
    investmentPicks,
    nowMs,
    maxClockSkewMs = MAX_CLOCK_SKEW_MS,
    genesisTimestampMs,
    epochDays = 30,
    maxInvtPerEpoch,
  } = params;

  const configVersionById = new Map<string, CommunityConfigVersion>();
  for (const cfg of configVersions) {
    configVersionById.set(cfg.docIdHex, cfg);
  }

  const latestEntry = getConfigEntryActiveAt(timeline, nowMs);
  const enabledNow = latestEntry?.draft.invtEnabled ?? false;
  const effectiveQuorumNow = latestEntry
    ? (latestEntry.draft.invtQuorumPct ?? latestEntry.draft.quorumPct)
    : 51;

  if (timeline.length === 0) {
    return {
      ledger: {
        enabled: false,
        effectiveQuorumPct: 51,
        totalContributedUnits: 0,
        totalRedeemedUnits: 0,
        totalNetUnits: 0,
        investorCount: 0,
        approvedCount: 0,
        pendingCount: 0,
        shares: [],
        investments: [],
        timeline: [],
      },
      validInvestmentPickIds: new Set<string>(),
      investmentTitlesById: new Map<string, string>(),
    };
  }

  const genesisActivatedAtMs = timeline[0]!.activatedAtMs;
  const effectiveGenesisMs = genesisTimestampMs ?? genesisActivatedAtMs;
  const maxAllowedTs = nowMs + maxClockSkewMs;
  const parsedList: ParsedInvestment[] = [];
  const parsedById = new Map<string, ParsedInvestment>();
  const invtCountByAuthorEpoch = new Map<string, number>();

  for (const env of sortedVerified) {
    if (env.doc.docType !== DocType.INVESTMENT || env.scope !== communityId) {
      continue;
    }
    if (env.timestampMs < genesisActivatedAtMs || env.timestampMs > maxAllowedTs) {
      continue;
    }

    const cmntAtSub = getConfigEntryActiveAt(timeline, env.timestampMs);
    if (!cmntAtSub || !cmntAtSub.draft.invtEnabled) {
      continue;
    }

    const activeAtSub = getActiveMembersSetAt(
      membersMap,
      cmntAtSub.draft.inactivityDays,
      env.timestampMs,
    );
    if (!activeAtSub.has(env.authorPubHex)) {
      continue;
    }

    if (maxInvtPerEpoch !== undefined && maxInvtPerEpoch > 0) {
      const epochIdx = computeEpochIndex(env.timestampMs, effectiveGenesisMs, epochDays);
      const authorEpochKey = `${env.authorPubHex}#${epochIdx}`;
      const used = invtCountByAuthorEpoch.get(authorEpochKey) ?? 0;
      if (used >= maxInvtPerEpoch) {
        continue;
      }
      invtCountByAuthorEpoch.set(authorEpochKey, used + 1);
    }

    const titleBlock = env.doc.blocks.find((b) => b.tag === Tag.TITLE);
    const bodyBlock = env.doc.blocks.find((b) => b.tag === Tag.BODY);
    const authorNameBlock = env.doc.blocks.find((b) => b.tag === Tag.AUTHOR_NAME);
    const parentBlock = env.doc.blocks.find((b) => b.tag === Tag.PARENT_HASH);
    const deadlineBlock = env.doc.blocks.find((b) => b.tag === Tag.DEADLINE);
    const opBlock = env.doc.blocks.find((b) => b.tag === Tag.INVT_OPERATION);
    const unitsBlock = env.doc.blocks.find((b) => b.tag === Tag.INVT_UNITS);
    const investorBlock = env.doc.blocks.find((b) => b.tag === Tag.INVT_INVESTOR_PUB);

    if (!opBlock || !unitsBlock) {
      continue;
    }

    const investorPubHex = investorBlock
      ? bytesToHex(readInvtInvestorPubBlock(investorBlock))
      : env.authorPubHex;

    const investorMember = membersMap.get(investorPubHex);
    if (!investorMember || investorMember.joinedAtMs > env.timestampMs) {
      continue;
    }

    const parentHashHex = parentBlock ? bytesToHex(parentBlock.value) : null;
    if (parentHashHex) {
      const parentDoc = parsedById.get(parentHashHex);
      if (
        !parentDoc ||
        parentDoc.authorPubHex !== env.authorPubHex ||
        parentDoc.timestampMs > env.timestampMs
      ) {
        continue;
      }
    }

    const rawBody = bodyBlock ? readUtf8Block(bodyBlock) : '';
    const deadlineUnixSeconds = deadlineBlock ? readDeadlineBlock(deadlineBlock) : null;
    const deadlineMs = deadlineUnixSeconds !== null ? deadlineUnixSeconds * 1000 : null;
    const opVal = readInvtOperationBlock(opBlock);
    const operation: InvestmentOperationKind =
      opVal === InvestmentOperation.REDEMPTION ? 'REDEMPTION' : 'CONTRIBUTION';
    const units = readInvtUnitsBlock(unitsBlock);

    const parsed: ParsedInvestment = {
      docIdHex: env.docIdHex,
      parentHashHex,
      scope: env.scope,
      operation,
      units,
      title: titleBlock ? readUtf8Block(titleBlock) : 'Registro de Investimento',
      body: rawBody,
      fields: extractProposalFields(env.doc, rawBody),
      authorPubHex: env.authorPubHex,
      authorName: authorNameBlock
        ? readUtf8Block(authorNameBlock)
        : (membersMap.get(env.authorPubHex)?.displayName ?? null),
      investorPubHex,
      timestampMs: env.timestampMs,
      deadlineUnixSeconds,
      deadlineMs,
    };

    parsedList.push(parsed);
    parsedById.set(parsed.docIdHex, parsed);
  }

  const chainRootById = new Map<string, string>();
  const chains = new Map<string, ParsedInvestment[]>();
  const investmentTitlesById = new Map<string, string>();

  for (const invt of parsedList) {
    const rootId = resolveChainRoot(invt.docIdHex, parsedById);
    chainRootById.set(invt.docIdHex, rootId);
    investmentTitlesById.set(invt.docIdHex, invt.title);
    const group = chains.get(rootId) ?? [];
    group.push(invt);
    chains.set(rootId, group);
  }

  const picksByChain = new Map<string, InvestmentPickRecord[]>();
  const validInvestmentPickIds = new Set<string>();

  for (const pick of investmentPicks) {
    const targetInvt = parsedById.get(pick.targetHex);
    if (!targetInvt || pick.timestampMs < targetInvt.timestampMs) {
      continue;
    }
    const rootId = chainRootById.get(targetInvt.docIdHex);
    if (!rootId) {
      continue;
    }
    validInvestmentPickIds.add(pick.docIdHex);
    const arr = picksByChain.get(rootId) ?? [];
    arr.push(pick);
    picksByChain.set(rootId, arr);
  }

  interface MutableInvestmentState {
    parsed: ParsedInvestment;
    chainRootDocIdHex: string;
    quorumPct: number;
    requiredVotes: number;
    status: InvestmentStatus;
    supersededByDocIdHex: string | null;
    pickCount: number;
    supporterPubs: string[];
    approvedAtMs: number | null;
    approvalActiveMembersCount: number | null;
    approvalRequiredVotes: number | null;
    policyAtApprovalDocIdHex: string | null;
    policyAtApprovalVersionIndex: number | null;
    policyAtApprovalTitle: string | null;
    approverEvents: InvestmentAuditEventView[];
    invalidReason: string | null;
  }

  const allViews: MutableInvestmentState[] = [];
  const approvedViews: MutableInvestmentState[] = [];

  for (const [rootId, chainVersions] of chains.entries()) {
    const sortedVersions = [...chainVersions].sort(compareChronological);
    const chainPicks = [...(picksByChain.get(rootId) ?? [])].sort(compareChronological);

    let winner: ParsedInvestment | null = null;
    let winnerApprovedAtMs = 0;
    let winnerSupporters: string[] = [];
    let winnerRequiredVotes = 0;
    let winnerActiveCount = 0;
    let winnerCmntEntry: ConfigTimelineEntry | null = null;
    let winnerEvents: InvestmentAuditEventView[] = [];

    const runningPicks = new Map<string, InvestmentPickRecord>();
    const allAuditEventsByTarget = new Map<string, InvestmentAuditEventView[]>();

    for (const pick of chainPicks) {
      const prev = runningPicks.get(pick.authorPubHex);
      if (!prev || isNewerSeqOrTime(pick, prev)) {
        runningPicks.set(pick.authorPubHex, pick);
      }

      const evList = allAuditEventsByTarget.get(pick.targetHex) ?? [];
      evList.push({
        pickDocIdHex: pick.docIdHex,
        authorPubHex: pick.authorPubHex,
        authorName: pick.authorName,
        action: pick.action,
        seq: pick.seq,
        timestampMs: pick.timestampMs,
      });
      allAuditEventsByTarget.set(pick.targetHex, evList);

      const cmntEntry = getConfigEntryActiveAt(timeline, pick.timestampMs);
      if (!cmntEntry) {
        continue;
      }
      const effectiveQuorumPct = cmntEntry.draft.invtQuorumPct ?? cmntEntry.draft.quorumPct;
      const activeAtPick = getActiveMembersSetAt(
        membersMap,
        cmntEntry.draft.inactivityDays,
        pick.timestampMs,
      );
      const requiredAtPick = computeQuorumRequired(activeAtPick.size, effectiveQuorumPct);
      if (activeAtPick.size === 0 || requiredAtPick <= 0) {
        continue;
      }

      const eligibleAtPick = sortedVersions.filter(
        (v) =>
          v.timestampMs <= pick.timestampMs &&
          (v.deadlineMs === null || pick.timestampMs <= v.deadlineMs),
      );

      let bestVersion: ParsedInvestment | null = null;
      let bestSupporters: string[] = [];

      for (const version of eligibleAtPick) {
        const supporters: string[] = [];
        for (const pubHex of activeAtPick) {
          const latest = runningPicks.get(pubHex);
          if (latest && latest.action === 'SUPPORT' && latest.targetHex === version.docIdHex) {
            supporters.push(pubHex);
          }
        }
        if (supporters.length >= requiredAtPick) {
          if (
            bestVersion === null ||
            supporters.length > bestSupporters.length ||
            (supporters.length === bestSupporters.length &&
              compareChronological(version, bestVersion) < 0)
          ) {
            bestVersion = version;
            bestSupporters = supporters;
          }
        }
      }

      if (bestVersion) {
        winner = bestVersion;
        winnerApprovedAtMs = pick.timestampMs;
        winnerSupporters = bestSupporters;
        winnerRequiredVotes = requiredAtPick;
        winnerActiveCount = activeAtPick.size;
        winnerCmntEntry = cmntEntry;
        winnerEvents = [...(allAuditEventsByTarget.get(bestVersion.docIdHex) ?? [])];
        break;
      }
    }

    // Fallback no instante nowMs se a redução de membros ativos completou quórum em janela aberta
    const cmntAtNow = getConfigEntryActiveAt(timeline, nowMs);
    const quorumAtNow = cmntAtNow
      ? (cmntAtNow.draft.invtQuorumPct ?? cmntAtNow.draft.quorumPct)
      : 51;
    const activeAtNow = cmntAtNow
      ? getActiveMembersSetAt(membersMap, cmntAtNow.draft.inactivityDays, nowMs)
      : new Set<string>();
    const requiredAtNow = computeQuorumRequired(activeAtNow.size, quorumAtNow);

    if (!winner && cmntAtNow && activeAtNow.size > 0 && requiredAtNow > 0) {
      let bestSupporters: string[] = [];
      for (const version of sortedVersions) {
        if (version.deadlineMs !== null && nowMs > version.deadlineMs) {
          continue;
        }
        const supporters: string[] = [];
        for (const pubHex of activeAtNow) {
          const latest = runningPicks.get(pubHex);
          if (latest && latest.action === 'SUPPORT' && latest.targetHex === version.docIdHex) {
            supporters.push(pubHex);
          }
        }
        if (supporters.length >= requiredAtNow) {
          if (
            winner === null ||
            supporters.length > bestSupporters.length ||
            (supporters.length === bestSupporters.length &&
              compareChronological(version, winner) < 0)
          ) {
            winner = version;
            bestSupporters = supporters;
            winnerApprovedAtMs = Math.max(version.timestampMs, nowMs);
            winnerSupporters = supporters;
            winnerRequiredVotes = requiredAtNow;
            winnerActiveCount = activeAtNow.size;
            winnerCmntEntry = cmntAtNow;
            winnerEvents = [...(allAuditEventsByTarget.get(version.docIdHex) ?? [])];
          }
        }
      }
    }

    for (const version of sortedVersions) {
      if (winner && version.docIdHex === winner.docIdHex) {
        const cfgMeta = winnerCmntEntry
          ? configVersionById.get(winnerCmntEntry.draft.docIdHex)
          : undefined;
        const effectivePct = winnerCmntEntry
          ? (winnerCmntEntry.draft.invtQuorumPct ?? winnerCmntEntry.draft.quorumPct)
          : quorumAtNow;
        const approvedState: MutableInvestmentState = {
          parsed: version,
          chainRootDocIdHex: rootId,
          quorumPct: effectivePct,
          requiredVotes: winnerRequiredVotes,
          status: 'APPROVED',
          supersededByDocIdHex: null,
          pickCount: winnerSupporters.length,
          supporterPubs: winnerSupporters,
          approvedAtMs: winnerApprovedAtMs,
          approvalActiveMembersCount: winnerActiveCount,
          approvalRequiredVotes: winnerRequiredVotes,
          policyAtApprovalDocIdHex: winnerCmntEntry?.draft.docIdHex ?? null,
          policyAtApprovalVersionIndex: cfgMeta?.versionIndex ?? null,
          policyAtApprovalTitle: cfgMeta?.title ?? winnerCmntEntry?.draft.title ?? null,
          approverEvents: winnerEvents,
          invalidReason: null,
        };
        allViews.push(approvedState);
        approvedViews.push(approvedState);
        continue;
      }

      const isExpired = version.deadlineMs !== null && nowMs > version.deadlineMs;
      const evalMs = isExpired ? version.deadlineMs! : nowMs;
      const cmntAtEval = getConfigEntryActiveAt(timeline, evalMs);
      const quorumPct = cmntAtEval
        ? (cmntAtEval.draft.invtQuorumPct ?? cmntAtEval.draft.quorumPct)
        : quorumAtNow;
      const activeAtEval = cmntAtEval
        ? getActiveMembersSetAt(membersMap, cmntAtEval.draft.inactivityDays, evalMs)
        : new Set<string>();
      const requiredVotes = computeQuorumRequired(activeAtEval.size, quorumPct);

      const picksAtEval = new Map<string, InvestmentPickRecord>();
      for (const pick of chainPicks) {
        if (pick.timestampMs > evalMs) {
          continue;
        }
        const prev = picksAtEval.get(pick.authorPubHex);
        if (!prev || isNewerSeqOrTime(pick, prev)) {
          picksAtEval.set(pick.authorPubHex, pick);
        }
      }

      const supporterPubs: string[] = [];
      for (const pubHex of activeAtEval) {
        const latest = picksAtEval.get(pubHex);
        if (latest && latest.action === 'SUPPORT' && latest.targetHex === version.docIdHex) {
          supporterPubs.push(pubHex);
        }
      }

      let status: InvestmentStatus;
      let supersededByDocIdHex: string | null = null;
      if (winner) {
        status = 'SUPERSEDED';
        supersededByDocIdHex = winner.docIdHex;
      } else if (isExpired) {
        status = 'EXPIRED';
      } else if (supporterPubs.length === 0) {
        const newerForks = sortedVersions
          .filter(
            (other) =>
              other.parentHashHex === version.docIdHex &&
              other.authorPubHex === version.authorPubHex,
          )
          .sort((a, b) => b.timestampMs - a.timestampMs || b.docIdHex.localeCompare(a.docIdHex));
        if (newerForks.length > 0) {
          status = 'SUPERSEDED';
          supersededByDocIdHex = newerForks[0]!.docIdHex;
        } else {
          status = 'PENDING';
        }
      } else {
        status = 'PENDING';
      }

      allViews.push({
        parsed: version,
        chainRootDocIdHex: rootId,
        quorumPct,
        requiredVotes,
        status,
        supersededByDocIdHex,
        pickCount: supporterPubs.length,
        supporterPubs,
        approvedAtMs: null,
        approvalActiveMembersCount: null,
        approvalRequiredVotes: null,
        policyAtApprovalDocIdHex: null,
        policyAtApprovalVersionIndex: null,
        policyAtApprovalTitle: null,
        approverEvents: [...(allAuditEventsByTarget.get(version.docIdHex) ?? [])],
        invalidReason: null,
      });
    }
  }

  // Ordenação canônica estrita para aplicar aportes (+) e resgates (-) sem dependência de ordem de entrada
  const canonicalApproved = [...approvedViews].sort((a, b) => {
    const tA = a.approvedAtMs ?? 0;
    const tB = b.approvedAtMs ?? 0;
    if (tA !== tB) {
      return tA - tB;
    }
    const opA = a.parsed.operation === 'CONTRIBUTION' ? 1 : 2;
    const opB = b.parsed.operation === 'CONTRIBUTION' ? 1 : 2;
    if (opA !== opB) {
      return opA - opB;
    }
    return a.parsed.docIdHex.localeCompare(b.parsed.docIdHex);
  });

  interface MutableInvestorStats {
    contributedUnits: bigint;
    redeemedUnits: bigint;
    netUnits: bigint;
    approvedCount: number;
    lastActivityAtMs: number;
  }

  const investorStats = new Map<string, MutableInvestorStats>();
  const getOrCreateStats = (pubHex: string): MutableInvestorStats => {
    const existing = investorStats.get(pubHex);
    if (existing) {
      return existing;
    }
    const created: MutableInvestorStats = {
      contributedUnits: 0n,
      redeemedUnits: 0n,
      netUnits: 0n,
      approvedCount: 0,
      lastActivityAtMs: 0,
    };
    investorStats.set(pubHex, created);
    return created;
  };

  let totalContributed = 0n;
  let totalRedeemed = 0n;
  let totalNet = 0n;
  let approvedCount = 0;
  const timelinePoints: InvestmentTimelinePoint[] = [];

  for (const item of canonicalApproved) {
    const unitsBig = BigInt(item.parsed.units);
    const stats = getOrCreateStats(item.parsed.investorPubHex);
    const approvedAt = item.approvedAtMs ?? item.parsed.timestampMs;

    if (item.parsed.operation === 'CONTRIBUTION') {
      stats.contributedUnits += unitsBig;
      stats.netUnits += unitsBig;
      stats.approvedCount += 1;
      stats.lastActivityAtMs = Math.max(stats.lastActivityAtMs, approvedAt);
      totalContributed += unitsBig;
      totalNet += unitsBig;
      approvedCount += 1;

      timelinePoints.push({
        docIdHex: item.parsed.docIdHex,
        title: item.parsed.title,
        operation: 'CONTRIBUTION',
        units: item.parsed.units,
        investorPubHex: item.parsed.investorPubHex,
        approvedAtMs: approvedAt,
        totalNetUnitsAfter: Number(totalNet),
      });
    } else {
      if (stats.netUnits < unitsBig) {
        item.status = 'INVALID_REDEMPTION';
        item.invalidReason = `Resgate de ${item.parsed.units} unidade(s) excede o saldo líquido de ${stats.netUnits.toString()} unidade(s) na data da aprovação.`;
        continue;
      }

      stats.redeemedUnits += unitsBig;
      stats.netUnits -= unitsBig;
      stats.approvedCount += 1;
      stats.lastActivityAtMs = Math.max(stats.lastActivityAtMs, approvedAt);
      totalRedeemed += unitsBig;
      totalNet -= unitsBig;
      approvedCount += 1;

      timelinePoints.push({
        docIdHex: item.parsed.docIdHex,
        title: item.parsed.title,
        operation: 'REDEMPTION',
        units: item.parsed.units,
        investorPubHex: item.parsed.investorPubHex,
        approvedAtMs: approvedAt,
        totalNetUnitsAfter: Number(totalNet),
      });
    }
  }

  const positiveEntries = Array.from(investorStats.entries())
    .filter(([, s]) => s.netUnits > 0n)
    .map(([investorPubHex, s]) => ({ investorPubHex, netUnits: s.netUnits }));
  const bpsMap = allocateBasisPoints(positiveEntries, totalNet);

  const shares: InvestorShareView[] = Array.from(investorStats.entries())
    .map(([investorPubHex, s]) => {
      const member = membersMap.get(investorPubHex);
      let memberStatus: MemberStatus | 'EXTERNAL' = 'EXTERNAL';
      if (member) {
        if (member.leftAtMs !== null) {
          memberStatus = 'LEFT';
        } else if (
          latestEntry &&
          member.lastActivityMs > 0 &&
          nowMs - member.lastActivityMs > latestEntry.draft.inactivityDays * 86_400_000
        ) {
          memberStatus = 'INACTIVE';
        } else {
          memberStatus = 'ACTIVE';
        }
      }

      const sharePct =
        totalNet > 0n && s.netUnits > 0n ? (Number(s.netUnits) / Number(totalNet)) * 100 : 0;
      return {
        investorPubHex,
        displayName: member?.displayName ?? null,
        memberStatus,
        contributedUnits: Number(s.contributedUnits),
        redeemedUnits: Number(s.redeemedUnits),
        netUnits: Number(s.netUnits),
        sharePct,
        shareBps: bpsMap.get(investorPubHex) ?? 0,
        approvedCount: s.approvedCount,
        lastActivityAtMs: s.lastActivityAtMs,
      };
    })
    .sort(
      (a, b) =>
        b.netUnits - a.netUnits ||
        b.contributedUnits - a.contributedUnits ||
        a.investorPubHex.localeCompare(b.investorPubHex),
    );

  const investments: InvestmentView[] = allViews
    .map((item) => ({
      docIdHex: item.parsed.docIdHex,
      chainRootDocIdHex: item.chainRootDocIdHex,
      parentHashHex: item.parsed.parentHashHex,
      scope: item.parsed.scope,
      operation: item.parsed.operation,
      units: item.parsed.units,
      title: item.parsed.title,
      body: item.parsed.body,
      fields: item.parsed.fields,
      authorPubHex: item.parsed.authorPubHex,
      authorName: item.parsed.authorName,
      investorPubHex: item.parsed.investorPubHex,
      timestampMs: item.parsed.timestampMs,
      deadlineUnixSeconds: item.parsed.deadlineUnixSeconds,
      quorumPct: item.quorumPct,
      requiredVotes: item.requiredVotes,
      status: item.status,
      supersededByDocIdHex: item.supersededByDocIdHex,
      pickCount: item.pickCount,
      supporterPubs: item.supporterPubs,
      approvedAtMs: item.approvedAtMs,
      approvalActiveMembersCount: item.approvalActiveMembersCount,
      approvalRequiredVotes: item.approvalRequiredVotes,
      policyAtApprovalDocIdHex: item.policyAtApprovalDocIdHex,
      policyAtApprovalVersionIndex: item.policyAtApprovalVersionIndex,
      policyAtApprovalTitle: item.policyAtApprovalTitle,
      approverEvents: item.approverEvents,
      invalidReason: item.invalidReason,
    }))
    .sort((a, b) => b.timestampMs - a.timestampMs || b.docIdHex.localeCompare(a.docIdHex));

  const pendingCount = investments.filter((i) => i.status === 'PENDING').length;

  return {
    ledger: {
      enabled: enabledNow,
      effectiveQuorumPct: effectiveQuorumNow,
      totalContributedUnits: Number(totalContributed),
      totalRedeemedUnits: Number(totalRedeemed),
      totalNetUnits: Number(totalNet),
      investorCount: shares.filter((s) => s.netUnits > 0).length,
      approvedCount,
      pendingCount,
      shares,
      investments,
      timeline: timelinePoints,
    },
    validInvestmentPickIds,
    investmentTitlesById,
  };
}
