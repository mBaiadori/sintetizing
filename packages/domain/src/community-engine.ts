import { bytesToHex } from '@noble/hashes/utils';
import {
  BinaryDocument,
  calculateDocId,
  COMMUNITY_ADVANCED_DEFAULTS,
  type CommunityAdvancedParams,
  ConfigKind,
  DEFAULT_INVITE_ENDORSEMENTS,
  DeliberationMode,
  DocType,
  DraftStatus,
  extractAdvancedParamsPatch,
  getDefaultCommunityAdvancedParams,
  getDocumentUniverse,
  InvitePolicy,
  InvitePolicyValue,
  matchesCommunityGenesisAuthor,
  OrgAction,
  OrgActionValue,
  readActiveMembersTableBlock,
  readAuthorAvatarBlock,
  readConfigKindBlock,
  readContactEmailBlock,
  readContactPhoneBlock,
  readCosignaturesBlock,
  readDeadlineBlock,
  readDeliberationModeBlock,
  readDraftIdBlock,
  readDraftStatusBlock,
  readInactivityDaysBlock,
  readInviteEndorsementsBlock,
  readInvitePolicyBlock,
  readInvtEnabledBlock,
  readInvtQuorumPctBlock,
  readMediaOrphanDaysBlock,
  readMediaServerUrlBlock,
  readOrgActionBlock,
  readPickTargetBlock,
  readTimestampBlock,
  readUtf8Block,
  resolveCommunityAdvancedParams,
  Tag,
  unpackAndVerifyDocument,
  verifyInviteEndorsement,
  verifyInviteProof,
  WIRE_CONSTANTS,
} from '@sintetizing/wire';
import { buildInspectedDocument } from './inspector.js';
import { buildEpochCurationView, computeDeterministicCuration } from './epoch-curation.js';
import {
  collectInvestmentPickRecords,
  type InvestmentPickRecord,
  projectInvestmentLedger,
} from './investment-engine.js';
import {
  compareChronological,
  computeEpochIndex,
  computeQuorumRequired,
  type ConfigTimelineEntry,
  DAY_MS,
  extractProposalFields,
  getActiveMembersSetAt,
  isNewerSeqOrTime,
  MAX_CLOCK_SKEW_MS,
  type MutableMemberState,
  type ParsedCmntDraft,
  type PickEventRecord,
  type VerifiedEnvelope,
} from './projection-helpers.js';
import { computeProposalContentHash } from './proposal-content-hash.js';
import {
  BUILTIN_PROPOSAL_TEMPLATES,
  BUILTIN_TEMPLATE_CATEGORIES,
  getTemplatePickScope,
  parseTemplateCategoryFromScope,
} from './proposal-templates.js';
import {
  CategorySummaryView,
  ChatMessageView,
  CommunityConfigVersion,
  CommunityProjection,
  ConfigVersionStatus,
  DeliberationModeKind,
  InvitePolicyRulesView,
  MemberStatus,
  MemberView,
  OrgSuggestionActionKind,
  OrgSuggestionStatus,
  OrgSuggestionSummaryView,
  PickHistoryEntry,
  ProposalFieldView,
  ProposalStatus,
  ProposalSummaryView,
  ProposalTemplateSummaryView,
  SharedDraftView,
  SnapshotSummaryView,
  SubjectSummaryView,
  SubjectWorkshopView,
  TemplateCategorySummaryView,
} from './types.js';

export const INVITE_BOOTSTRAP_MAX_MEMBERS =
  COMMUNITY_ADVANCED_DEFAULTS.bootstrapMaxMembers.defaultValue;

/**
 * Calcula a janela de rotação (cooldown) para padrinhos de convite,
 * garantindo que ao menos 1 membro ativo permaneça elegível (anti-deadlock).
 */
export function computeInviteRotationWindow(
  activeMemberCount: number,
  invitePolicy: InvitePolicyValue,
  bootstrapMaxMembers: number = INVITE_BOOTSTRAP_MAX_MEMBERS,
  maxRotationWindow: number = COMMUNITY_ADVANCED_DEFAULTS.inviteRotationWindow.defaultValue,
): number {
  if (
    invitePolicy === InvitePolicy.FOUNDER_ONLY ||
    activeMemberCount <= bootstrapMaxMembers ||
    activeMemberCount <= 1
  ) {
    return 0;
  }
  const rawWindow = Math.max(
    1,
    Math.min(maxRotationWindow, Math.floor((activeMemberCount - 1) / 3)),
  );
  return Math.min(rawWindow, Math.max(0, activeMemberCount - 1));
}

/**
 * Calcula quantos endossos distintos são efetivamente exigidos dado o total de membros ativos.
 * Quando há menos membros ativos disponíveis além do padrinho do que o valor configurado,
 * reduz automaticamente para `activeMemberCount - 1` (anti-deadlock).
 */
export function computeEffectiveRequiredEndorsements(params: {
  readonly activeMemberCount: number;
  readonly invitePolicy: InvitePolicyValue;
  readonly bootstrapMaxMembers: number;
  readonly configuredEndorsements: number;
}): number {
  if (
    params.invitePolicy === InvitePolicy.FOUNDER_ONLY ||
    params.activeMemberCount <= params.bootstrapMaxMembers ||
    params.configuredEndorsements <= 0
  ) {
    return 0;
  }
  return Math.min(params.configuredEndorsements, Math.max(0, params.activeMemberCount - 1));
}

export { computeQuorumRequired };

interface AcceptedJoinRecord {
  readonly inviterHex: string;
  readonly memberPubHex: string;
}

function getActiveMembersAtJoin(
  membersMap: ReadonlyMap<string, MutableMemberState>,
  activityByPub: ReadonlyMap<string, readonly number[]>,
  leavesByPub: ReadonlyMap<string, readonly number[]>,
  inactivityDays: number,
  targetMs: number,
): Set<string> {
  const active = new Set<string>();
  const cutoffMs = inactivityDays * DAY_MS;
  for (const member of membersMap.values()) {
    if (member.joinedAtMs > targetMs) {
      continue;
    }
    const leaves = leavesByPub.get(member.pubHex);
    if (leaves?.some((ts) => ts >= member.joinedAtMs && ts <= targetMs)) {
      continue;
    }
    let lastTs = member.joinedAtMs;
    const acts = activityByPub.get(member.pubHex);
    if (acts) {
      for (const ts of acts) {
        if (ts >= member.joinedAtMs && ts <= targetMs && ts > lastTs) {
          lastTs = ts;
        }
      }
    }
    if (lastTs <= 0 || targetMs - lastTs <= cutoffMs) {
      active.add(member.pubHex);
    }
  }
  return active;
}

function computeCooldownInviters(
  acceptedJoins: readonly AcceptedJoinRecord[],
  activeMembersSet: ReadonlySet<string>,
  windowSize: number,
): string[] {
  if (windowSize <= 0) {
    return [];
  }
  const cooldown: string[] = [];
  let counted = 0;
  for (let i = acceptedJoins.length - 1; i >= 0 && counted < windowSize; i -= 1) {
    const entry = acceptedJoins[i]!;
    if (!activeMembersSet.has(entry.memberPubHex)) {
      continue;
    }
    counted += 1;
    if (!cooldown.includes(entry.inviterHex)) {
      cooldown.push(entry.inviterHex);
    }
  }
  return cooldown;
}

function readQuorumPctUnsafe(blockValue: Uint8Array): number {
  return blockValue.length === 1 ? blockValue[0]! : 51;
}

function parseCmntDraft(env: VerifiedEnvelope): ParsedCmntDraft | null {
  if (env.doc.docType !== DocType.CONFIG || env.scope.includes('/')) {
    return null;
  }
  const kindBlock = env.doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
  const kind = kindBlock ? readConfigKindBlock(kindBlock) : ConfigKind.COMMUNITY;
  if (kind !== ConfigKind.COMMUNITY) {
    return null;
  }

  const titleBlock = env.doc.blocks.find((b) => b.tag === Tag.TITLE);
  const bodyBlock = env.doc.blocks.find((b) => b.tag === Tag.BODY);
  const quorumBlock = env.doc.blocks.find((b) => b.tag === Tag.QUORUM_PCT);
  const inactivityBlock = env.doc.blocks.find((b) => b.tag === Tag.INACTIVITY_DAYS);
  const invitePolicyBlock = env.doc.blocks.find((b) => b.tag === Tag.INVITE_POLICY);
  const inviteEndorsementsBlock = env.doc.blocks.find((b) => b.tag === Tag.INVITE_ENDORSEMENTS);
  const parentBlock = env.doc.blocks.find((b) => b.tag === Tag.PARENT_HASH);
  const parentCommBlock = env.doc.blocks.find((b) => b.tag === Tag.PARENT_COMMUNITY_HASH);
  const invtEnabledBlock = env.doc.blocks.find((b) => b.tag === Tag.INVT_ENABLED);
  const invtQuorumBlock = env.doc.blocks.find((b) => b.tag === Tag.INVT_QUORUM_PCT);
  const mediaServerBlock = env.doc.blocks.find((b) => b.tag === Tag.MEDIA_SERVER_URL);
  const mediaOrphanBlock = env.doc.blocks.find((b) => b.tag === Tag.MEDIA_ORPHAN_DAYS);

  const parsedQuorum = quorumBlock ? readQuorumPctUnsafe(quorumBlock.value) : 51;
  const rawAdvancedPatch = extractAdvancedParamsPatch(env.doc.blocks);
  const parsedMediaOrphanDays =
    rawAdvancedPatch.mediaOrphanDays ??
    (mediaOrphanBlock
      ? readMediaOrphanDaysBlock(mediaOrphanBlock)
      : COMMUNITY_ADVANCED_DEFAULTS.mediaOrphanDays.defaultValue);
  const advancedParamsPatch =
    mediaOrphanBlock && rawAdvancedPatch.mediaOrphanDays === undefined
      ? { ...rawAdvancedPatch, mediaOrphanDays: parsedMediaOrphanDays }
      : rawAdvancedPatch;

  return {
    docIdHex: env.docIdHex,
    parentHashHex: parentBlock ? bytesToHex(parentBlock.value) : null,
    authorPubHex: env.authorPubHex,
    scope: env.scope,
    title: titleBlock ? readUtf8Block(titleBlock) : 'Comunidade',
    body: bodyBlock ? readUtf8Block(bodyBlock) : '',
    quorumPct: parsedQuorum >= 1 && parsedQuorum <= 100 ? parsedQuorum : 51,
    inactivityDays: inactivityBlock ? readInactivityDaysBlock(inactivityBlock) : 30,
    invitePolicy: invitePolicyBlock
      ? readInvitePolicyBlock(invitePolicyBlock)
      : InvitePolicy.ANY_ACTIVE_MEMBER,
    inviteEndorsements: inviteEndorsementsBlock
      ? readInviteEndorsementsBlock(inviteEndorsementsBlock)
      : DEFAULT_INVITE_ENDORSEMENTS,
    parentCommunityHashHex: parentCommBlock ? bytesToHex(parentCommBlock.value) : null,
    invtEnabled: invtEnabledBlock ? readInvtEnabledBlock(invtEnabledBlock) : false,
    invtQuorumPct: invtQuorumBlock ? readInvtQuorumPctBlock(invtQuorumBlock) : null,
    mediaServerUrl: mediaServerBlock ? readMediaServerUrlBlock(mediaServerBlock) : null,
    mediaOrphanDays: parsedMediaOrphanDays,
    advancedParamsPatch,
    timestampMs: env.timestampMs,
    seq: env.doc.seq,
  };
}

function isMemberInactive(
  member: MutableMemberState,
  inactivityDays: number,
  nowMs: number,
): boolean {
  if (member.lastActivityMs <= 0) {
    return false;
  }
  return nowMs - member.lastActivityMs > inactivityDays * DAY_MS;
}

function getConfigActiveAt(
  timeline: readonly ConfigTimelineEntry[],
  targetMs: number,
): { readonly quorumPct: number; readonly inactivityDays: number } {
  for (let i = timeline.length - 1; i >= 0; i -= 1) {
    const entry = timeline[i]!;
    if (entry.activatedAtMs <= targetMs) {
      return entry.draft;
    }
  }
  const first = timeline[0];
  if (first) {
    return first.draft;
  }
  return { quorumPct: 51, inactivityDays: 30 };
}

function latestPickByAuthor(picks: readonly PickEventRecord[]): Map<string, PickEventRecord> {
  const latest = new Map<string, PickEventRecord>();
  for (const pick of picks) {
    const prev = latest.get(pick.authorPubHex);
    if (!prev || isNewerSeqOrTime(pick, prev)) {
      latest.set(pick.authorPubHex, pick);
    }
  }
  return latest;
}

interface ContentSecurityContext {
  readonly advancedParams: CommunityAdvancedParams;
  readonly genesisTimestampMs: number;
  readonly sealedEpochBoundary: {
    readonly sealedBeforeEpoch: number;
    readonly cutoffTimestampMs: number;
  } | null;
}

interface MutableCategoryNode {
  docIdHex: string;
  scope: string;
  title: string;
  body: string;
  parentCategoryHashHex: string | null;
  absorbedIntoHashHex: string | null;
  authorPubHex: string;
  timestampMs: number;
  isBuiltIn?: boolean;
}

function mapOrgActionKind(action: OrgActionValue): OrgSuggestionActionKind {
  switch (action) {
    case OrgAction.MOVE_SUBJECT:
      return 'MOVE_SUBJECT';
    case OrgAction.REPARENT_CATEGORY:
      return 'REPARENT_CATEGORY';
    case OrgAction.RENAME_CATEGORY:
      return 'RENAME_CATEGORY';
    case OrgAction.ABSORB_CATEGORY:
      return 'ABSORB_CATEGORY';
  }
}

function resolveCanonicalCategoryId(
  id: string | null,
  absorbedById: ReadonlyMap<string, string>,
): string | null {
  if (!id) {
    return null;
  }
  const visited = new Set<string>();
  let current = id;
  while (absorbedById.has(current) && !visited.has(current)) {
    visited.add(current);
    const next = absorbedById.get(current);
    if (!next) {
      break;
    }
    current = next;
  }
  return current;
}

function breakCategoryCycles(nodes: MutableCategoryNode[]): void {
  const byId = new Map(nodes.map((n) => [n.docIdHex, n]));
  for (const node of nodes) {
    if (node.parentCategoryHashHex === node.docIdHex) {
      node.parentCategoryHashHex = null;
      continue;
    }
    const chain: MutableCategoryNode[] = [];
    const seen = new Set<string>();
    let curr: MutableCategoryNode | undefined = node;
    while (curr && curr.parentCategoryHashHex) {
      if (seen.has(curr.docIdHex)) {
        // Quebra o elo do nó mais recente no ciclo para manter determinismo
        let newest = chain[0]!;
        for (const item of chain) {
          if (
            item.timestampMs > newest.timestampMs ||
            (item.timestampMs === newest.timestampMs &&
              item.docIdHex.localeCompare(newest.docIdHex) > 0)
          ) {
            newest = item;
          }
        }
        newest.parentCategoryHashHex = null;
        break;
      }
      seen.add(curr.docIdHex);
      chain.push(curr);
      curr = byId.get(curr.parentCategoryHashHex);
    }
  }
}

function buildContentViews(
  communityId: string,
  sortedVerified: readonly VerifiedEnvelope[],
  subjectPicksRaw: readonly PickEventRecord[],
  membersMap: ReadonlyMap<string, MutableMemberState>,
  timeline: readonly ConfigTimelineEntry[],
  nowMs: number,
  securityContext?: ContentSecurityContext,
): {
  readonly categories: CategorySummaryView[];
  readonly subjects: SubjectSummaryView[];
  readonly proposals: ProposalSummaryView[];
  readonly templateCategories: TemplateCategorySummaryView[];
  readonly templates: ProposalTemplateSummaryView[];
  readonly orgSuggestions: OrgSuggestionSummaryView[];
  readonly snapshots: SnapshotSummaryView[];
} {
  const advancedParams = securityContext?.advancedParams ?? getDefaultCommunityAdvancedParams();
  const genesisTimestampMs = securityContext?.genesisTimestampMs ?? 0;
  const sealedBoundary = securityContext?.sealedEpochBoundary ?? null;
  const maxAllowedFutureMs = nowMs + advancedParams.maxClockSkewSec * 1000;

  const isWithinTemporalBounds = (timestampMs: number): boolean => {
    if (timestampMs > maxAllowedFutureMs) {
      return false;
    }
    if (sealedBoundary) {
      const epochIdx = computeEpochIndex(timestampMs, genesisTimestampMs, advancedParams.epochDays);
      if (
        epochIdx < sealedBoundary.sealedBeforeEpoch &&
        timestampMs > sealedBoundary.cutoffTimestampMs
      ) {
        return false;
      }
    }
    return true;
  };

  const isAuthorMemberAt = (authorPubHex: string, timestampMs: number): boolean => {
    const member = membersMap.get(authorPubHex);
    if (!member) {
      return false;
    }
    if (timestampMs > 0 && timestampMs < member.joinedAtMs) {
      return false;
    }
    if (member.leftAtMs !== null && timestampMs > member.leftAtMs) {
      return false;
    }
    return true;
  };

  const picksByScope = new Map<string, PickEventRecord[]>();
  for (const pick of subjectPicksRaw) {
    const arr = picksByScope.get(pick.scope) ?? [];
    arr.push(pick);
    picksByScope.set(pick.scope, arr);
  }

  const latestPicksCache = new Map<string, Map<string, PickEventRecord>>();
  const getLatestPicksAt = (scope: string, evalMs: number): Map<string, PickEventRecord> => {
    const cacheKey = `${scope}@${evalMs}`;
    const cached = latestPicksCache.get(cacheKey);
    if (cached) {
      return cached;
    }
    const filtered = (picksByScope.get(scope) ?? []).filter((p) => p.timestampMs <= evalMs);
    const map = latestPickByAuthor(filtered);
    latestPicksCache.set(cacheKey, map);
    return map;
  };

  // 1. Assuntos primeiro (para que propostas herdem o modo e prazo padrão do assunto)
  const rawSubjects: SubjectSummaryView[] = [];
  const subjectByScope = new Map<string, SubjectSummaryView>();
  const subjectTitleByDocIdHex = new Map<string, string>();
  const subjectCountByCategory = new Map<string, number>();
  const subjectCountByAuthorEpoch = new Map<string, number>();

  for (const env of sortedVerified) {
    if (env.doc.docType !== DocType.CONFIG) {
      continue;
    }
    const kindBlock = env.doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
    if (!kindBlock || readConfigKindBlock(kindBlock) !== ConfigKind.SUBJECT) {
      continue;
    }
    if (
      !isWithinTemporalBounds(env.timestampMs) ||
      !isAuthorMemberAt(env.authorPubHex, env.timestampMs)
    ) {
      continue;
    }
    if (subjectByScope.has(env.scope)) {
      continue;
    }
    const authorEpochKey = `${env.authorPubHex}#${computeEpochIndex(
      env.timestampMs,
      genesisTimestampMs,
      advancedParams.epochDays,
    )}`;
    const authorEpochCount = subjectCountByAuthorEpoch.get(authorEpochKey) ?? 0;
    if (authorEpochCount >= advancedParams.maxSubjectsPerEpoch) {
      continue;
    }
    subjectCountByAuthorEpoch.set(authorEpochKey, authorEpochCount + 1);
    const titleBlock = env.doc.blocks.find((b) => b.tag === Tag.TITLE);
    const bodyBlock = env.doc.blocks.find((b) => b.tag === Tag.BODY);
    const modeBlock = env.doc.blocks.find((b) => b.tag === Tag.DELIBERATION_MODE);
    const deadlineBlock = env.doc.blocks.find((b) => b.tag === Tag.DEADLINE);
    const categoryBlock = env.doc.blocks.find((b) => b.tag === Tag.CATEGORY_HASH);
    const templateBlock = env.doc.blocks.find((b) => b.tag === Tag.TEMPLATE_HASH);

    const categoryHashHex = categoryBlock ? bytesToHex(categoryBlock.value) : null;
    const templateHashHex = templateBlock ? bytesToHex(templateBlock.value) : null;
    if (categoryHashHex) {
      subjectCountByCategory.set(
        categoryHashHex,
        (subjectCountByCategory.get(categoryHashHex) ?? 0) + 1,
      );
    }

    const deliberationMode: DeliberationModeKind =
      modeBlock && readDeliberationModeBlock(modeBlock) === DeliberationMode.OPEN
        ? 'OPEN'
        : 'QUORUM';
    const deadlineUnixSeconds = deadlineBlock ? readDeadlineBlock(deadlineBlock) : null;
    const deadlineMs = deadlineUnixSeconds !== null ? deadlineUnixSeconds * 1000 : null;
    const isExpired = deadlineMs !== null && nowMs > deadlineMs;
    const evalMs = isExpired ? deadlineMs! : nowMs;
    const cmntAtEval = getConfigActiveAt(timeline, evalMs);
    const activeSetAtEval =
      timeline.length > 0
        ? getActiveMembersSetAt(membersMap, cmntAtEval.inactivityDays, evalMs)
        : new Set<string>();
    const quorumPct = deliberationMode === 'OPEN' ? null : cmntAtEval.quorumPct;
    const requiredVotes =
      quorumPct === null ? 0 : computeQuorumRequired(activeSetAtEval.size, quorumPct);

    const subjectView: SubjectSummaryView = {
      scope: env.scope,
      docIdHex: env.docIdHex,
      categoryHashHex,
      templateHashHex,
      title: titleBlock ? readUtf8Block(titleBlock) : 'Assunto',
      body: bodyBlock ? readUtf8Block(bodyBlock) : '',
      deliberationMode,
      quorumPct,
      requiredVotes,
      deadlineUnixSeconds,
      isExpired,
      authorPubHex: env.authorPubHex,
      timestampMs: env.timestampMs,
      proposalCount: 0,
    };

    rawSubjects.push(subjectView);
    subjectByScope.set(env.scope, subjectView);
    subjectTitleByDocIdHex.set(env.docIdHex, subjectView.title);
  }

  // 2. Propostas com avaliação histórica de .cmnt, corte de prazo e blocos estruturados
  interface DraftProposalView extends ProposalSummaryView {
    status: ProposalStatus;
    supersededByDocIdHex: string | null;
    duplicateOfDocIdHex: string | null;
  }

  const proposalsRaw: DraftProposalView[] = [];
  const proposalsByScope = new Map<string, DraftProposalView[]>();
  const proposalCountByAuthorEpoch = new Map<string, number>();

  for (const env of sortedVerified) {
    if (env.doc.docType !== DocType.PROPOSAL) {
      continue;
    }
    if (
      !isWithinTemporalBounds(env.timestampMs) ||
      !isAuthorMemberAt(env.authorPubHex, env.timestampMs)
    ) {
      continue;
    }
    const propEpochKey = `${env.authorPubHex}#${computeEpochIndex(
      env.timestampMs,
      genesisTimestampMs,
      advancedParams.epochDays,
    )}`;
    const propEpochCount = proposalCountByAuthorEpoch.get(propEpochKey) ?? 0;
    if (propEpochCount >= advancedParams.maxProposalsPerEpoch) {
      continue;
    }
    proposalCountByAuthorEpoch.set(propEpochKey, propEpochCount + 1);

    const titleBlock = env.doc.blocks.find((b) => b.tag === Tag.TITLE);
    const bodyBlock = env.doc.blocks.find((b) => b.tag === Tag.BODY);
    const authorNameBlock = env.doc.blocks.find((b) => b.tag === Tag.AUTHOR_NAME);
    const parentBlock = env.doc.blocks.find((b) => b.tag === Tag.PARENT_HASH);
    const deadlineBlock = env.doc.blocks.find((b) => b.tag === Tag.DEADLINE);

    const rawBody = bodyBlock ? readUtf8Block(bodyBlock) : '';
    const fields = extractProposalFields(env.doc, rawBody);
    const summaryField = fields.find((f) => f.kind === 'SUMMARY');
    const firstText = fields.find((f) => f.kind === 'TEXT');
    const summaryBody =
      rawBody ||
      (summaryField && summaryField.kind === 'SUMMARY' ? summaryField.text : '') ||
      (firstText && firstText.kind === 'TEXT' ? firstText.text : '');

    const subject = subjectByScope.get(env.scope) ?? null;
    const deliberationMode: DeliberationModeKind = subject?.deliberationMode ?? 'QUORUM';
    const propDeadlineSec = deadlineBlock ? readDeadlineBlock(deadlineBlock) : null;
    const deadlineUnixSeconds = propDeadlineSec ?? subject?.deadlineUnixSeconds ?? null;
    const deadlineMs = deadlineUnixSeconds !== null ? deadlineUnixSeconds * 1000 : null;
    const isVotingOpen = deadlineMs === null || nowMs <= deadlineMs;
    const evalMs = isVotingOpen ? nowMs : deadlineMs!;

    const cmntAtEval = getConfigActiveAt(timeline, evalMs);
    const activeSetAtEval =
      timeline.length > 0
        ? getActiveMembersSetAt(membersMap, cmntAtEval.inactivityDays, evalMs)
        : new Set<string>();
    const quorumPct = deliberationMode === 'OPEN' ? null : cmntAtEval.quorumPct;
    const requiredVotes =
      quorumPct === null ? 0 : computeQuorumRequired(activeSetAtEval.size, quorumPct);

    const scopePicks = getLatestPicksAt(env.scope, evalMs);
    const supporterPubs: string[] = [];
    for (const [authorHex, pick] of scopePicks.entries()) {
      if (activeSetAtEval.has(authorHex) && pick.targetHex === env.docIdHex) {
        supporterPubs.push(authorHex);
      }
    }

    const item: DraftProposalView = {
      docIdHex: env.docIdHex,
      scope: env.scope,
      title: titleBlock ? readUtf8Block(titleBlock) : 'Proposta',
      body: summaryBody,
      fields,
      authorPubHex: env.authorPubHex,
      authorName: authorNameBlock ? readUtf8Block(authorNameBlock) : null,
      parentHashHex: parentBlock ? bytesToHex(parentBlock.value) : null,
      timestampMs: env.timestampMs,
      deadlineUnixSeconds,
      deliberationMode,
      quorumPct,
      requiredVotes,
      status: 'OPEN',
      isVotingOpen,
      supersededByDocIdHex: null,
      contentHashHex: computeProposalContentHash({
        scope: env.scope,
        title: titleBlock ? readUtf8Block(titleBlock) : 'Proposta',
        fields,
        deadlineUnixSeconds,
      }),
      duplicateOfDocIdHex: null,
      pickCount: supporterPubs.length,
      supporterPubs,
    };

    proposalsRaw.push(item);
    const list = proposalsByScope.get(env.scope) ?? [];
    list.push(item);
    proposalsByScope.set(env.scope, list);
  }

  // 3. Deduplicação determinística por contentHash, fechamento de status e substituições sem apoios
  for (const scopeProps of proposalsByScope.values()) {
    const byContentHash = new Map<string, DraftProposalView[]>();
    for (const prop of scopeProps) {
      const group = byContentHash.get(prop.contentHashHex) ?? [];
      group.push(prop);
      byContentHash.set(prop.contentHashHex, group);
    }

    for (const group of byContentHash.values()) {
      if (group.length <= 1) {
        continue;
      }
      group.sort((a, b) => a.timestampMs - b.timestampMs || a.docIdHex.localeCompare(b.docIdHex));
      const winner = group[0]!;
      for (let i = 1; i < group.length; i += 1) {
        const dup = group[i]!;
        dup.duplicateOfDocIdHex = winner.docIdHex;
        dup.supersededByDocIdHex = winner.docIdHex;
      }
    }

    const expiredCandidates = scopeProps.filter(
      (p) => !p.isVotingOpen && p.duplicateOfDocIdHex === null,
    );
    let winningExpiredId: string | null = null;

    if (expiredCandidates.length > 0) {
      const qualified = expiredCandidates.filter((p) =>
        p.deliberationMode === 'OPEN'
          ? p.pickCount > 0
          : p.requiredVotes > 0 && p.pickCount >= p.requiredVotes,
      );
      if (qualified.length > 0) {
        qualified.sort(
          (a, b) =>
            b.pickCount - a.pickCount ||
            a.timestampMs - b.timestampMs ||
            a.docIdHex.localeCompare(b.docIdHex),
        );
        winningExpiredId = qualified[0]!.docIdHex;
      }
    }

    for (const prop of scopeProps) {
      if (prop.isVotingOpen) {
        prop.status =
          prop.deliberationMode === 'QUORUM' &&
          prop.requiredVotes > 0 &&
          prop.pickCount >= prop.requiredVotes
            ? 'CONSENSUS'
            : 'OPEN';
      } else {
        prop.status = prop.docIdHex === winningExpiredId ? 'APPROVED' : 'EXPIRED';
      }

      if (prop.duplicateOfDocIdHex === null && prop.pickCount === 0) {
        const newerAuthorForks = scopeProps
          .filter(
            (other) =>
              other.duplicateOfDocIdHex === null &&
              other.parentHashHex === prop.docIdHex &&
              other.authorPubHex === prop.authorPubHex,
          )
          .sort((a, b) => b.timestampMs - a.timestampMs || b.docIdHex.localeCompare(a.docIdHex));
        if (newerAuthorForks.length > 0) {
          prop.supersededByDocIdHex = newerAuthorForks[0]!.docIdHex;
        }
      }
    }
  }

  const subjects: SubjectSummaryView[] = rawSubjects.map((s) => ({
    ...s,
    proposalCount:
      proposalsByScope.get(s.scope)?.filter((p) => p.duplicateOfDocIdHex === null).length ?? 0,
  }));

  const rawCategoryNodes: MutableCategoryNode[] = [];
  const orgCountByAuthorEpoch = new Map<string, number>();
  const consumeOrgQuota = (env: VerifiedEnvelope): boolean => {
    const key = `${env.authorPubHex}#${computeEpochIndex(
      env.timestampMs,
      genesisTimestampMs,
      advancedParams.epochDays,
    )}`;
    const count = orgCountByAuthorEpoch.get(key) ?? 0;
    if (count >= advancedParams.maxOrgActionsPerEpoch) {
      return false;
    }
    orgCountByAuthorEpoch.set(key, count + 1);
    return true;
  };

  for (const env of sortedVerified) {
    if (env.doc.docType !== DocType.CONFIG) {
      continue;
    }
    const kindBlock = env.doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
    if (!kindBlock || readConfigKindBlock(kindBlock) !== ConfigKind.CATEGORY) {
      continue;
    }
    if (
      !isWithinTemporalBounds(env.timestampMs) ||
      !isAuthorMemberAt(env.authorPubHex, env.timestampMs) ||
      !consumeOrgQuota(env)
    ) {
      continue;
    }
    const titleBlock = env.doc.blocks.find((b) => b.tag === Tag.TITLE);
    const bodyBlock = env.doc.blocks.find((b) => b.tag === Tag.BODY);
    const parentCatBlock = env.doc.blocks.find((b) => b.tag === Tag.CATEGORY_HASH);
    rawCategoryNodes.push({
      docIdHex: env.docIdHex,
      scope: env.scope,
      title: titleBlock ? readUtf8Block(titleBlock) : 'Categoria',
      body: bodyBlock ? readUtf8Block(bodyBlock) : '',
      parentCategoryHashHex: parentCatBlock ? bytesToHex(parentCatBlock.value) : null,
      absorbedIntoHashHex: null,
      authorPubHex: env.authorPubHex,
      timestampMs: env.timestampMs,
    });
  }

  const snapshots: SnapshotSummaryView[] = [];
  for (const env of sortedVerified) {
    if (env.doc.docType !== DocType.SNAPSHOT) {
      continue;
    }
    if (
      !isWithinTemporalBounds(env.timestampMs) ||
      !isAuthorMemberAt(env.authorPubHex, env.timestampMs)
    ) {
      continue;
    }
    const cutoffBlock = env.doc.blocks.find((b) => b.tag === Tag.CUTOFF_HASH);
    const activeCmntBlock = env.doc.blocks.find((b) => b.tag === Tag.ACTIVE_CMNT_HASH);
    const tableBlock = env.doc.blocks.find((b) => b.tag === Tag.ACTIVE_MEMBERS_TABLE);
    const cosigBlock = env.doc.blocks.find((b) => b.tag === Tag.COSIGNATURES);
    const keptRootBlock = env.doc.blocks.find((b) => b.tag === Tag.KEPT_MERKLE_ROOT);
    const prunedRootBlock = env.doc.blocks.find((b) => b.tag === Tag.PRUNED_MERKLE_ROOT);
    snapshots.push({
      docIdHex: env.docIdHex,
      authorPubHex: env.authorPubHex,
      timestampMs: env.timestampMs,
      epochIndex: 0,
      cutoffHashHex: cutoffBlock ? bytesToHex(cutoffBlock.value) : '',
      activeCmntHashHex: activeCmntBlock ? bytesToHex(activeCmntBlock.value) : '',
      keptMerkleRootHex: keptRootBlock ? bytesToHex(keptRootBlock.value) : null,
      prunedMerkleRootHex: prunedRootBlock ? bytesToHex(prunedRootBlock.value) : null,
      memberCount: tableBlock ? readActiveMembersTableBlock(tableBlock).length : 0,
      cosignatureCount: cosigBlock ? readCosignaturesBlock(cosigBlock).length : 0,
      supportCount: 0,
      supporterPubs: [],
      requiredSupports: 0,
      status: 'PENDING',
      matchesLocalRoots: null,
    });
  }

  // 4. Categorias e Templates de Proposta (built-in + comunitários) com deliberação por Pick
  const networkTemplateCategoryNodes: MutableCategoryNode[] = [];
  for (const env of sortedVerified) {
    if (env.doc.docType !== DocType.CONFIG) {
      continue;
    }
    const kindBlock = env.doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
    if (!kindBlock || readConfigKindBlock(kindBlock) !== ConfigKind.TEMPLATE_CATEGORY) {
      continue;
    }
    if (
      !isWithinTemporalBounds(env.timestampMs) ||
      !isAuthorMemberAt(env.authorPubHex, env.timestampMs) ||
      !consumeOrgQuota(env)
    ) {
      continue;
    }
    const titleBlock = env.doc.blocks.find((b) => b.tag === Tag.TITLE);
    const bodyBlock = env.doc.blocks.find((b) => b.tag === Tag.BODY);
    const parentCatBlock = env.doc.blocks.find((b) => b.tag === Tag.CATEGORY_HASH);
    networkTemplateCategoryNodes.push({
      docIdHex: env.docIdHex,
      scope: env.scope,
      title: titleBlock ? readUtf8Block(titleBlock) : 'Modelos',
      body: bodyBlock ? readUtf8Block(bodyBlock) : '',
      parentCategoryHashHex: parentCatBlock ? bytesToHex(parentCatBlock.value) : null,
      absorbedIntoHashHex: null,
      authorPubHex: env.authorPubHex,
      timestampMs: env.timestampMs,
      isBuiltIn: false,
    });
  }

  const cmntAtNow = getConfigActiveAt(timeline, nowMs);
  const activeSetAtNow =
    timeline.length > 0
      ? getActiveMembersSetAt(membersMap, cmntAtNow.inactivityDays, nowMs)
      : new Set<string>();

  const computeTemplateSupporters = (categoryId: string, docIdHex: string): string[] => {
    const scopePicks = getLatestPicksAt(getTemplatePickScope(communityId, categoryId), nowMs);
    const supporterPubs: string[] = [];
    for (const [authorHex, pick] of scopePicks.entries()) {
      if (activeSetAtNow.has(authorHex) && pick.targetHex === docIdHex) {
        supporterPubs.push(authorHex);
      }
    }
    return supporterPubs;
  };

  const rawTemplates: ProposalTemplateSummaryView[] = [];
  for (const builtin of BUILTIN_PROPOSAL_TEMPLATES) {
    const supporterPubs = computeTemplateSupporters(builtin.categoryId, builtin.docIdHex);
    rawTemplates.push({
      ...builtin,
      scope: getTemplatePickScope(communityId, builtin.categoryId),
      pickCount: supporterPubs.length,
      supporterPubs,
      isTopInCategory: false,
    });
  }

  const defaultCatId = BUILTIN_TEMPLATE_CATEGORIES[0]!.docIdHex;
  for (const env of sortedVerified) {
    if (env.doc.docType !== DocType.PROPOSAL_TEMPLATE) {
      continue;
    }
    if (
      !isWithinTemporalBounds(env.timestampMs) ||
      !isAuthorMemberAt(env.authorPubHex, env.timestampMs)
    ) {
      continue;
    }
    const titleBlock = env.doc.blocks.find((b) => b.tag === Tag.TITLE);
    const bodyBlock = env.doc.blocks.find((b) => b.tag === Tag.BODY);
    const authorNameBlock = env.doc.blocks.find((b) => b.tag === Tag.AUTHOR_NAME);
    const parentBlock = env.doc.blocks.find((b) => b.tag === Tag.PARENT_HASH);
    const categoryBlock = env.doc.blocks.find((b) => b.tag === Tag.CATEGORY_HASH);
    const subjectHashBlock = env.doc.blocks.find((b) => b.tag === Tag.SUBJECT_HASH);

    const categoryHashHex = categoryBlock ? bytesToHex(categoryBlock.value) : null;
    const originSubjectHashHex = subjectHashBlock ? bytesToHex(subjectHashBlock.value) : null;
    const originSubjectTitle = originSubjectHashHex
      ? (subjectTitleByDocIdHex.get(originSubjectHashHex) ?? null)
      : null;
    const categoryId =
      categoryHashHex ?? parseTemplateCategoryFromScope(communityId, env.scope) ?? defaultCatId;

    const rawBody = bodyBlock ? readUtf8Block(bodyBlock) : '';
    const fields = extractProposalFields(env.doc, rawBody);
    const supporterPubs = computeTemplateSupporters(categoryId, env.docIdHex);

    rawTemplates.push({
      docIdHex: env.docIdHex,
      scope: getTemplatePickScope(communityId, categoryId),
      categoryId,
      categoryHashHex,
      title: titleBlock ? readUtf8Block(titleBlock) : 'Modelo de Proposta',
      body: rawBody,
      fields,
      authorPubHex: env.authorPubHex,
      authorName: authorNameBlock ? readUtf8Block(authorNameBlock) : null,
      parentHashHex: parentBlock ? bytesToHex(parentBlock.value) : null,
      timestampMs: env.timestampMs,
      pickCount: supporterPubs.length,
      supporterPubs,
      isTopInCategory: false,
      isBuiltIn: false,
      originSubjectHashHex,
      originSubjectTitle,
    });
  }

  rawTemplates.sort(
    (a, b) =>
      b.pickCount - a.pickCount ||
      Number(a.isBuiltIn) - Number(b.isBuiltIn) ||
      b.timestampMs - a.timestampMs ||
      a.docIdHex.localeCompare(b.docIdHex),
  );

  // 5. Sugestões Incrementais de Organização (ORG_SUGGESTION) por Pick
  const subjectByDocId = new Map(subjects.map((s) => [s.docIdHex, s]));
  const allCategoryNodes: MutableCategoryNode[] = [
    ...rawCategoryNodes,
    ...networkTemplateCategoryNodes,
  ];
  const categoryNodeById = new Map(allCategoryNodes.map((c) => [c.docIdHex, c]));

  const baseOrgRequiredVotes =
    activeSetAtNow.size <= 1
      ? 1
      : Math.max(2, computeQuorumRequired(activeSetAtNow.size, advancedParams.orgQuorumPct));

  const subjectAuthorsByCategory = new Map<string, Set<string>>();
  for (const s of subjects) {
    if (s.categoryHashHex) {
      const set = subjectAuthorsByCategory.get(s.categoryHashHex) ?? new Set<string>();
      set.add(s.authorPubHex);
      subjectAuthorsByCategory.set(s.categoryHashHex, set);
    }
  }
  for (const tpl of rawTemplates) {
    if (tpl.categoryHashHex && !tpl.isBuiltIn) {
      const set = subjectAuthorsByCategory.get(tpl.categoryHashHex) ?? new Set<string>();
      set.add(tpl.authorPubHex);
      subjectAuthorsByCategory.set(tpl.categoryHashHex, set);
    }
  }

  interface DraftOrgSuggestion {
    readonly docIdHex: string;
    readonly scope: string;
    readonly action: OrgSuggestionActionKind;
    readonly targetDocIdHex: string;
    readonly targetCategoryHashHex: string | null;
    readonly title: string;
    readonly body: string;
    readonly authorPubHex: string;
    readonly timestampMs: number;
    readonly requiredVotes: number;
    supporterPubs: string[];
    status: OrgSuggestionStatus;
  }

  const orgDrafts: DraftOrgSuggestion[] = [];
  for (const env of sortedVerified) {
    if (env.doc.docType !== DocType.CONFIG) {
      continue;
    }
    const kindBlock = env.doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
    if (!kindBlock || readConfigKindBlock(kindBlock) !== ConfigKind.ORG_SUGGESTION) {
      continue;
    }
    if (
      !isWithinTemporalBounds(env.timestampMs) ||
      !isAuthorMemberAt(env.authorPubHex, env.timestampMs) ||
      !consumeOrgQuota(env)
    ) {
      continue;
    }
    const actionBlock = env.doc.blocks.find((b) => b.tag === Tag.ORG_ACTION);
    if (!actionBlock) {
      continue;
    }
    const action = mapOrgActionKind(readOrgActionBlock(actionBlock));
    const titleBlock = env.doc.blocks.find((b) => b.tag === Tag.TITLE);
    const bodyBlock = env.doc.blocks.find((b) => b.tag === Tag.BODY);
    const subjectHashBlock = env.doc.blocks.find((b) => b.tag === Tag.SUBJECT_HASH);
    const parentHashBlock = env.doc.blocks.find((b) => b.tag === Tag.PARENT_HASH);
    const targetCatBlock = env.doc.blocks.find((b) => b.tag === Tag.CATEGORY_HASH);

    const targetDocIdHex =
      action === 'MOVE_SUBJECT'
        ? subjectHashBlock
          ? bytesToHex(subjectHashBlock.value)
          : ''
        : parentHashBlock
          ? bytesToHex(parentHashBlock.value)
          : '';
    if (!targetDocIdHex) {
      continue;
    }

    let requiredVotes = baseOrgRequiredVotes;
    if (action === 'MOVE_SUBJECT') {
      const subj = subjectByDocId.get(targetDocIdHex);
      if (subj && subj.authorPubHex === env.authorPubHex && !subj.isExpired) {
        requiredVotes = 1;
      }
    } else if (action === 'REPARENT_CATEGORY' || action === 'RENAME_CATEGORY') {
      const catNode = categoryNodeById.get(targetDocIdHex);
      const itemAuthors = subjectAuthorsByCategory.get(targetDocIdHex);
      const onlyAuthorItems =
        !itemAuthors ||
        itemAuthors.size === 0 ||
        (itemAuthors.size === 1 && itemAuthors.has(env.authorPubHex));
      if (catNode && catNode.authorPubHex === env.authorPubHex && onlyAuthorItems) {
        requiredVotes = 1;
      }
    }

    orgDrafts.push({
      docIdHex: env.docIdHex,
      scope: env.scope,
      action,
      targetDocIdHex,
      targetCategoryHashHex: targetCatBlock ? bytesToHex(targetCatBlock.value) : null,
      title: titleBlock ? readUtf8Block(titleBlock) : '',
      body: bodyBlock ? readUtf8Block(bodyBlock) : '',
      authorPubHex: env.authorPubHex,
      timestampMs: env.timestampMs,
      requiredVotes,
      supporterPubs: [],
      status: 'PENDING',
    });
  }

  // Agrupa por scope para computar Picks (autor conta como apoio implícito se não votou em outra opção do mesmo scope)
  const orgDraftsByScope = new Map<string, DraftOrgSuggestion[]>();
  for (const draft of orgDrafts) {
    const list = orgDraftsByScope.get(draft.scope) ?? [];
    list.push(draft);
    orgDraftsByScope.set(draft.scope, list);
  }

  const approvedOrgSuggestions: DraftOrgSuggestion[] = [];
  for (const [scope, group] of orgDraftsByScope.entries()) {
    const scopePicks = getLatestPicksAt(scope, nowMs);
    const latestDraftByAuthor = new Map<string, string>();
    for (const draft of group) {
      latestDraftByAuthor.set(draft.authorPubHex, draft.docIdHex);
    }

    for (const draft of group) {
      const supporters = new Set<string>();
      for (const [authorHex, pick] of scopePicks.entries()) {
        if (activeSetAtNow.has(authorHex) && pick.targetHex === draft.docIdHex) {
          supporters.add(authorHex);
        }
      }
      if (
        !scopePicks.has(draft.authorPubHex) &&
        (activeSetAtNow.size === 0 || activeSetAtNow.has(draft.authorPubHex)) &&
        latestDraftByAuthor.get(draft.authorPubHex) === draft.docIdHex
      ) {
        supporters.add(draft.authorPubHex);
      }
      draft.supporterPubs = Array.from(supporters);
    }

    const qualified = group.filter((d) => d.supporterPubs.length >= d.requiredVotes);
    if (qualified.length > 0) {
      qualified.sort(
        (a, b) =>
          b.supporterPubs.length - a.supporterPubs.length ||
          a.timestampMs - b.timestampMs ||
          a.docIdHex.localeCompare(b.docIdHex),
      );
      const winner = qualified[0]!;
      winner.status = 'APPROVED';
      approvedOrgSuggestions.push(winner);
      for (const other of group) {
        if (other.docIdHex !== winner.docIdHex && other.timestampMs <= winner.timestampMs) {
          other.status = 'SUPERSEDED';
        }
      }
    }
  }

  // Aplica sugestões aprovadas em ordem cronológica
  approvedOrgSuggestions.sort(
    (a, b) => a.timestampMs - b.timestampMs || a.docIdHex.localeCompare(b.docIdHex),
  );
  const subjectCategoryOverride = new Map<string, string | null>();
  for (const sug of approvedOrgSuggestions) {
    if (sug.action === 'MOVE_SUBJECT') {
      subjectCategoryOverride.set(sug.targetDocIdHex, sug.targetCategoryHashHex);
      continue;
    }
    const targetNode = categoryNodeById.get(sug.targetDocIdHex);
    if (!targetNode) {
      continue;
    }
    if (sug.action === 'RENAME_CATEGORY') {
      if (sug.title.trim()) {
        targetNode.title = sug.title.trim();
      }
      if (sug.body.trim()) {
        targetNode.body = sug.body.trim();
      }
    } else if (sug.action === 'REPARENT_CATEGORY') {
      targetNode.parentCategoryHashHex = sug.targetCategoryHashHex;
    } else if (sug.action === 'ABSORB_CATEGORY' && sug.targetCategoryHashHex) {
      if (sug.targetCategoryHashHex !== targetNode.docIdHex) {
        targetNode.absorbedIntoHashHex = sug.targetCategoryHashHex;
      }
    }
  }

  // Resolve absorções transitivas e quebra eventuais ciclos em árvore
  const absorbedById = new Map<string, string>();
  for (const node of allCategoryNodes) {
    if (node.absorbedIntoHashHex) {
      absorbedById.set(node.docIdHex, node.absorbedIntoHashHex);
    }
  }
  for (const node of allCategoryNodes) {
    node.absorbedIntoHashHex = resolveCanonicalCategoryId(node.absorbedIntoHashHex, absorbedById);
    if (node.absorbedIntoHashHex === node.docIdHex) {
      node.absorbedIntoHashHex = null;
    }
    node.parentCategoryHashHex = resolveCanonicalCategoryId(
      node.parentCategoryHashHex,
      absorbedById,
    );
  }
  breakCategoryCycles(rawCategoryNodes);
  breakCategoryCycles(networkTemplateCategoryNodes);

  const finalSubjects: SubjectSummaryView[] = subjects.map((s) => {
    const overridden = subjectCategoryOverride.has(s.docIdHex)
      ? subjectCategoryOverride.get(s.docIdHex)!
      : s.categoryHashHex;
    const canonicalCat = resolveCanonicalCategoryId(overridden, absorbedById);
    return canonicalCat === s.categoryHashHex ? s : { ...s, categoryHashHex: canonicalCat };
  });

  const finalSubjectCountByCategory = new Map<string, number>();
  for (const s of finalSubjects) {
    if (s.categoryHashHex) {
      finalSubjectCountByCategory.set(
        s.categoryHashHex,
        (finalSubjectCountByCategory.get(s.categoryHashHex) ?? 0) + 1,
      );
    }
  }

  const categories: CategorySummaryView[] = rawCategoryNodes.map((node) => ({
    docIdHex: node.docIdHex,
    scope: node.scope,
    title: node.title,
    body: node.body,
    parentCategoryHashHex: node.parentCategoryHashHex,
    absorbedIntoHashHex: node.absorbedIntoHashHex,
    authorPubHex: node.authorPubHex,
    timestampMs: node.timestampMs,
    subjectCount: finalSubjectCountByCategory.get(node.docIdHex) ?? 0,
  }));

  const remappedRawTemplates = rawTemplates.map((tpl) => {
    const canonicalCatId =
      resolveCanonicalCategoryId(tpl.categoryId, absorbedById) ?? tpl.categoryId;
    return canonicalCatId === tpl.categoryId
      ? tpl
      : { ...tpl, categoryId: canonicalCatId, categoryHashHex: canonicalCatId };
  });

  const topDocByCategory = new Map<string, string>();
  const templateCountByCategory = new Map<string, number>();
  for (const tpl of remappedRawTemplates) {
    templateCountByCategory.set(
      tpl.categoryId,
      (templateCountByCategory.get(tpl.categoryId) ?? 0) + 1,
    );
    if (tpl.pickCount > 0 && !topDocByCategory.has(tpl.categoryId)) {
      topDocByCategory.set(tpl.categoryId, tpl.docIdHex);
    }
  }

  const templates: ProposalTemplateSummaryView[] = remappedRawTemplates.map((tpl) => ({
    ...tpl,
    isTopInCategory: topDocByCategory.get(tpl.categoryId) === tpl.docIdHex,
  }));

  const templateCategories: TemplateCategorySummaryView[] = [
    ...BUILTIN_TEMPLATE_CATEGORIES,
    ...networkTemplateCategoryNodes.map((node) => ({
      docIdHex: node.docIdHex,
      scope: node.scope,
      title: node.title,
      body: node.body,
      parentCategoryHashHex: node.parentCategoryHashHex,
      absorbedIntoHashHex: node.absorbedIntoHashHex,
      authorPubHex: node.authorPubHex,
      timestampMs: node.timestampMs,
      templateCount: 0,
      isBuiltIn: false,
    })),
  ].map((cat) => ({
    ...cat,
    templateCount: templateCountByCategory.get(cat.docIdHex) ?? 0,
  }));

  const orgSuggestions: OrgSuggestionSummaryView[] = orgDrafts
    .map((d) => ({
      docIdHex: d.docIdHex,
      scope: d.scope,
      action: d.action,
      targetDocIdHex: d.targetDocIdHex,
      targetCategoryHashHex: d.targetCategoryHashHex,
      title: d.title,
      body: d.body,
      authorPubHex: d.authorPubHex,
      timestampMs: d.timestampMs,
      pickCount: d.supporterPubs.length,
      supporterPubs: d.supporterPubs,
      requiredVotes: d.requiredVotes,
      status: d.status,
    }))
    .reverse();

  return {
    categories,
    subjects: finalSubjects.reverse(),
    proposals: proposalsRaw.reverse(),
    templateCategories,
    templates,
    orgSuggestions,
    snapshots: snapshots.reverse(),
  };
}

function buildPickHistory(
  communityId: string,
  subjectPicksRaw: readonly PickEventRecord[],
  communityPicksRaw: readonly PickEventRecord[],
  investmentPicksRaw: readonly InvestmentPickRecord[],
  validInvestmentPickIds: ReadonlySet<string>,
  proposals: readonly ProposalSummaryView[],
  templates: readonly ProposalTemplateSummaryView[],
  configVersions: readonly CommunityConfigVersion[],
  snapshots: readonly SnapshotSummaryView[],
  investmentTitlesById: ReadonlyMap<string, string>,
  orgSuggestions: readonly OrgSuggestionSummaryView[] = [],
): PickHistoryEntry[] {
  const proposalTitles = new Map<string, string>();
  for (const prop of proposals) {
    proposalTitles.set(prop.docIdHex, prop.title);
  }
  const templateTitles = new Map<string, string>();
  for (const tpl of templates) {
    templateTitles.set(tpl.docIdHex, tpl.title);
  }
  const orgTitles = new Map<string, string>();
  for (const sug of orgSuggestions) {
    orgTitles.set(sug.docIdHex, sug.title);
  }
  const configTitles = new Map<string, string>();
  for (const cfg of configVersions) {
    configTitles.set(cfg.docIdHex, `${cfg.title} (v${cfg.versionIndex})`);
  }
  const snapshotTitles = new Map<string, string>();
  for (const snap of snapshots) {
    snapshotTitles.set(snap.docIdHex, `Snapshot (Época #${snap.epochIndex})`);
  }

  const entries: PickHistoryEntry[] = [
    ...subjectPicksRaw.map((p) => {
      const isOrg = p.scope.includes('/org/') || orgTitles.has(p.targetHex);
      const isTemplate =
        !isOrg && (p.scope.startsWith(`${communityId}/tpl/`) || templateTitles.has(p.targetHex));
      return {
        docIdHex: p.docIdHex,
        kind: isOrg ? ('ORG' as const) : isTemplate ? ('TEMPLATE' as const) : ('PROPOSAL' as const),
        scope: p.scope,
        authorPubHex: p.authorPubHex,
        targetHashHex: p.targetHex,
        targetTitle: isOrg
          ? (orgTitles.get(p.targetHex) ?? null)
          : isTemplate
            ? (templateTitles.get(p.targetHex) ?? null)
            : (proposalTitles.get(p.targetHex) ?? null),
        seq: p.seq,
        timestampMs: p.timestampMs,
      };
    }),
    ...communityPicksRaw.map((p) => ({
      docIdHex: p.docIdHex,
      kind: 'COMMUNITY' as const,
      scope: p.scope,
      authorPubHex: p.authorPubHex,
      targetHashHex: p.targetHex,
      targetTitle: configTitles.get(p.targetHex) ?? snapshotTitles.get(p.targetHex) ?? null,
      seq: p.seq,
      timestampMs: p.timestampMs,
    })),
    ...investmentPicksRaw
      .filter((p) => validInvestmentPickIds.has(p.docIdHex))
      .map((p) => ({
        docIdHex: p.docIdHex,
        kind: 'INVESTMENT' as const,
        action: p.action,
        scope: p.scope,
        authorPubHex: p.authorPubHex,
        targetHashHex: p.targetHex,
        targetTitle: investmentTitlesById.get(p.targetHex) ?? null,
        seq: p.seq,
        timestampMs: p.timestampMs,
      })),
  ];

  return entries.sort(
    (a, b) =>
      b.timestampMs - a.timestampMs || b.seq - a.seq || b.docIdHex.localeCompare(a.docIdHex),
  );
}

function isPlausibleInvtActivity(
  env: VerifiedEnvelope,
  communityId: string,
  cmntDrafts: readonly ParsedCmntDraft[],
  invtTimestampsById: ReadonlyMap<string, number>,
  nowMs: number,
): boolean {
  if (env.doc.docType !== DocType.INVESTMENT && env.doc.docType !== DocType.INVESTMENT_PICK) {
    return true;
  }
  if (
    env.scope !== communityId ||
    env.timestampMs <= 0 ||
    env.timestampMs > nowMs + MAX_CLOCK_SKEW_MS
  ) {
    return false;
  }
  const hasEnabledConfigByTime = cmntDrafts.some(
    (d) => d.invtEnabled && d.timestampMs <= env.timestampMs,
  );
  if (!hasEnabledConfigByTime) {
    return false;
  }
  if (env.doc.docType === DocType.INVESTMENT_PICK) {
    const targetBlock = env.doc.blocks.find((b) => b.tag === Tag.PICK_TARGET);
    if (!targetBlock) {
      return false;
    }
    const target = readPickTargetBlock(targetBlock);
    if (!target.targetHash) {
      return false;
    }
    const targetTs = invtTimestampsById.get(bytesToHex(target.targetHash));
    return targetTs !== undefined && env.timestampMs >= targetTs;
  }
  return true;
}

/**
 * Projeta de forma pura e determinística o estado completo de uma comunidade
 * a partir de todos os pacotes TLV binários verificados (.cmnt, .memb, .stze, .snap).
 */
export async function projectCommunityState(
  packets: readonly Uint8Array[],
  communityId: string,
  nowMs: number,
  options?: { readonly myPubHex?: string | undefined },
): Promise<CommunityProjection> {
  const seenIds = new Set<string>();
  const verified: VerifiedEnvelope[] = [];
  let rejectedPacketCount = 0;

  for (const rawBytes of packets) {
    if (rawBytes.length > WIRE_CONSTANTS.MAX_PACKET_SIZE) {
      rejectedPacketCount++;
      continue;
    }
    const docIdHex = bytesToHex(calculateDocId(rawBytes));
    if (seenIds.has(docIdHex)) {
      continue;
    }
    seenIds.add(docIdHex);

    try {
      const doc = await unpackAndVerifyDocument(rawBytes);
      if (getDocumentUniverse(doc) === 'chat') {
        continue;
      }
      const inspected = buildInspectedDocument(docIdHex, rawBytes.length, doc);
      if (
        !inspected.scope ||
        (inspected.scope !== communityId && !inspected.scope.startsWith(`${communityId}/`))
      ) {
        continue;
      }
      verified.push({
        docIdHex,
        doc,
        inspected,
        scope: inspected.scope,
        timestampMs: inspected.timestampMs ?? 0,
        authorPubHex: inspected.authorPubHex,
      });
    } catch {
      rejectedPacketCount++;
    }
  }

  const documents = verified
    .map((v) => v.inspected)
    .sort((a, b) => {
      const tsA = a.timestampMs ?? 0;
      const tsB = b.timestampMs ?? 0;
      if (tsB !== tsA) {
        return tsB - tsA;
      }
      return b.docIdHex.localeCompare(a.docIdHex);
    });

  const maxGlobalSkewMs = COMMUNITY_ADVANCED_DEFAULTS.maxClockSkewSec.max * 1000;
  const cmntDrafts = verified
    .map(parseCmntDraft)
    .filter((d): d is ParsedCmntDraft => d !== null && d.timestampMs <= nowMs + maxGlobalSkewMs)
    .sort(compareChronological);

  const sortedVerified = [...verified].sort(compareChronological);
  const genesis = cmntDrafts.find(
    (d) =>
      d.parentHashHex === null &&
      matchesCommunityGenesisAuthor(communityId, d.authorPubHex) &&
      d.timestampMs <=
        nowMs +
          resolveCommunityAdvancedParams(getDefaultCommunityAdvancedParams(), d.advancedParamsPatch)
            .maxClockSkewSec *
            1000,
  );
  if (!genesis) {
    return {
      communityId,
      activeConfig: null,
      effectiveAdvancedParams: getDefaultCommunityAdvancedParams(),
      configVersions: [],
      members: [],
      activeMemberCount: 0,
      inviteRules: {
        bootstrapMaxMembers: INVITE_BOOTSTRAP_MAX_MEMBERS,
        requiredEndorsementsConfigured: DEFAULT_INVITE_ENDORSEMENTS,
        requiredEndorsementsEffective: 0,
        requiresEndorsement: false,
        rotationWindowSize: 0,
        cooldownInviterPubs: [],
      },
      categories: [],
      subjects: [],
      proposals: [],
      templateCategories: [],
      templates: [],
      orgSuggestions: [],
      snapshots: [],
      epochCuration: null,
      investmentLedger: {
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
      pickHistory: [],
      documents,
      rejectedPacketCount,
    };
  }

  const genesisAdvancedParams = resolveCommunityAdvancedParams(
    getDefaultCommunityAdvancedParams(),
    genesis.advancedParamsPatch,
  );
  const initialMaxClockSkewMs = genesisAdvancedParams.maxClockSkewSec * 1000;
  const initialMaxAllowedTs = nowMs + initialMaxClockSkewMs;

  const invtTimestampsById = new Map<string, number>();
  for (const env of sortedVerified) {
    if (env.doc.docType === DocType.INVESTMENT && env.scope === communityId) {
      invtTimestampsById.set(env.docIdHex, env.timestampMs);
    }
  }

  // Registro inicial com o fundador
  const membersMap = new Map<string, MutableMemberState>();
  membersMap.set(genesis.authorPubHex, {
    pubHex: genesis.authorPubHex,
    displayName: null,
    displayNameTs: -1,
    avatarSha256: null,
    avatarTs: -1,
    contactEmail: null,
    contactPhone: null,
    contactTs: -1,
    isFounder: true,
    invitedByPubHex: null,
    endorsedByPubHex: null,
    endorsedByPubHexs: [],
    joinedAtMs: genesis.timestampMs,
    lastActivityMs: genesis.timestampMs,
    activityTimestamps: [genesis.timestampMs],
    joinSeq: genesis.seq,
    joinDocIdHex: genesis.docIdHex,
    leftAtMs: null,
    leftSeq: null,
    pickCount: 0,
  });

  // Pré-indexa atividades e saídas para avaliar com precisão quem está ativo durante a validação de MEMB_JOIN
  const activityByPub = new Map<string, number[]>();
  const leavesByPub = new Map<string, number[]>();
  for (const env of sortedVerified) {
    if (env.timestampMs > initialMaxAllowedTs) {
      continue;
    }
    if (env.doc.docType === DocType.MEMB_LEAVE && env.scope === communityId) {
      const leaves = leavesByPub.get(env.authorPubHex) ?? [];
      leaves.push(env.timestampMs);
      leavesByPub.set(env.authorPubHex, leaves);
    } else if (
      env.doc.docType !== DocType.MEMB_JOIN &&
      env.doc.docType !== DocType.MEMB_PROFILE &&
      env.timestampMs > 0 &&
      isPlausibleInvtActivity(env, communityId, cmntDrafts, invtTimestampsById, nowMs)
    ) {
      const acts = activityByPub.get(env.authorPubHex) ?? [];
      acts.push(env.timestampMs);
      activityByPub.set(env.authorPubHex, acts);
    }
  }

  // Pré-coleta todos os COMMUNITY_PICK para avançar a linha do tempo .cmnt causalmente antes de cada MEMB_JOIN
  const allCommunityPicks: PickEventRecord[] = [];
  for (const env of verified) {
    if (
      env.doc.docType !== DocType.COMMUNITY_PICK ||
      env.scope !== communityId ||
      env.timestampMs > initialMaxAllowedTs
    ) {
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
    allCommunityPicks.push({
      docIdHex: env.docIdHex,
      scope: env.scope,
      authorPubHex: env.authorPubHex,
      seq: env.doc.seq,
      timestampMs: env.timestampMs,
      targetHex: bytesToHex(target.targetHash),
    });
  }
  allCommunityPicks.sort(compareChronological);

  // Estado causal da cadeia .cmnt (v1 -> v2 -> v3...)
  let currentActive: ParsedCmntDraft = genesis;
  let currentActivatedAtMs = genesis.timestampMs;
  const timeline: ConfigTimelineEntry[] = [{ draft: genesis, activatedAtMs: genesis.timestampMs }];
  const activatedAtMap = new Map<string, number>([[genesis.docIdHex, genesis.timestampMs]]);
  const versionIndexMap = new Map<string, number>([[genesis.docIdHex, 1]]);
  const statusMap = new Map<string, ConfigVersionStatus>([[genesis.docIdHex, 'ACTIVE']]);
  const resolvedAdvancedParamsById = new Map<string, CommunityAdvancedParams>([
    [
      genesis.docIdHex,
      resolveCommunityAdvancedParams(
        getDefaultCommunityAdvancedParams(),
        genesis.advancedParamsPatch,
      ),
    ],
  ]);
  const childrenMap = new Map<string, ParsedCmntDraft[]>();

  for (const draft of cmntDrafts) {
    if (draft.parentHashHex) {
      const list = childrenMap.get(draft.parentHashHex) ?? [];
      list.push(draft);
      childrenMap.set(draft.parentHashHex, list);
    }
  }

  let nextVersionNum = 2;
  const visitedConfigs = new Set<string>([genesis.docIdHex]);

  const advanceConfigTimeline = (maxTimestampMs: number, allowNowFallback: boolean): void => {
    while (true) {
      const children = (childrenMap.get(currentActive.docIdHex) ?? []).filter(
        (c) => !visitedConfigs.has(c.docIdHex),
      );
      if (children.length === 0) {
        break;
      }

      let winner: ParsedCmntDraft | null = null;
      let winnerActivatedAtMs = 0;

      const eligiblePicks = allCommunityPicks.filter((pick) => {
        if (pick.timestampMs > maxTimestampMs) {
          return false;
        }
        const member = membersMap.get(pick.authorPubHex);
        return member !== undefined && member.joinedAtMs <= pick.timestampMs;
      });

      const runningPicks = new Map<string, PickEventRecord>();
      for (const pick of eligiblePicks) {
        const prev = runningPicks.get(pick.authorPubHex);
        if (!prev || isNewerSeqOrTime(pick, prev)) {
          runningPicks.set(pick.authorPubHex, pick);
        }

        if (pick.timestampMs < currentActivatedAtMs) {
          continue;
        }

        const activeAtPick = getActiveMembersAtJoin(
          membersMap,
          activityByPub,
          leavesByPub,
          currentActive.inactivityDays,
          pick.timestampMs,
        );
        const requiredAtPick = computeQuorumRequired(activeAtPick.size, currentActive.quorumPct);
        if (activeAtPick.size === 0 || requiredAtPick <= 0) {
          continue;
        }

        let bestChild: ParsedCmntDraft | null = null;
        let bestCount = -1;
        for (const child of children) {
          if (child.timestampMs > pick.timestampMs) {
            continue;
          }
          let count = 0;
          for (const authorHex of activeAtPick) {
            if (runningPicks.get(authorHex)?.targetHex === child.docIdHex) {
              count += 1;
            }
          }
          if (count >= requiredAtPick) {
            if (
              bestChild === null ||
              count > bestCount ||
              (count === bestCount && compareChronological(child, bestChild) < 0)
            ) {
              bestChild = child;
              bestCount = count;
            }
          }
        }

        if (bestChild) {
          winner = bestChild;
          winnerActivatedAtMs = pick.timestampMs;
          break;
        }
      }

      if (!winner && allowNowFallback) {
        const latestEligiblePicks = latestPickByAuthor(eligiblePicks);
        const activeAtNow = getActiveMembersAtJoin(
          membersMap,
          activityByPub,
          leavesByPub,
          currentActive.inactivityDays,
          nowMs,
        );
        const requiredAtNow = computeQuorumRequired(activeAtNow.size, currentActive.quorumPct);
        if (activeAtNow.size > 0 && requiredAtNow > 0) {
          let bestCount = -1;
          for (const child of children) {
            let count = 0;
            for (const authorHex of activeAtNow) {
              if (latestEligiblePicks.get(authorHex)?.targetHex === child.docIdHex) {
                count += 1;
              }
            }
            if (count >= requiredAtNow) {
              if (
                winner === null ||
                count > bestCount ||
                (count === bestCount && compareChronological(child, winner) < 0)
              ) {
                winner = child;
                bestCount = count;
                winnerActivatedAtMs = Math.max(currentActivatedAtMs, child.timestampMs, nowMs);
              }
            }
          }
        }
      }

      if (!winner) {
        break;
      }

      statusMap.set(currentActive.docIdHex, 'SUPERSEDED');
      statusMap.set(winner.docIdHex, 'ACTIVE');
      versionIndexMap.set(winner.docIdHex, nextVersionNum++);
      activatedAtMap.set(winner.docIdHex, winnerActivatedAtMs);
      const parentAdvanced =
        resolvedAdvancedParamsById.get(currentActive.docIdHex) ??
        getDefaultCommunityAdvancedParams();
      resolvedAdvancedParamsById.set(
        winner.docIdHex,
        resolveCommunityAdvancedParams(parentAdvanced, winner.advancedParamsPatch),
      );
      visitedConfigs.add(winner.docIdHex);
      timeline.push({ draft: winner, activatedAtMs: winnerActivatedAtMs });
      currentActive = winner;
      currentActivatedAtMs = winnerActivatedAtMs;
    }
  };

  // Processa entradas MEMB_JOIN por convite assinado em ordem cronológica contra o .cmnt vigente no momento
  const joinPackets = verified
    .filter((v) => v.doc.docType === DocType.MEMB_JOIN && v.scope === communityId)
    .sort(compareChronological);

  const acceptedJoins: AcceptedJoinRecord[] = [];
  const usedInviteKeys = new Set<string>();

  for (const joinEnv of joinPackets) {
    const inviteBlock = joinEnv.doc.blocks.find((b) => b.tag === Tag.INVITE_PROOF);
    if (!inviteBlock) {
      continue;
    }
    const proof = await verifyInviteProof(communityId, inviteBlock.value);
    if (!proof) {
      continue;
    }
    const joinTs = joinEnv.timestampMs > 0 ? joinEnv.timestampMs : proof.issuedAtMs;
    if (joinTs > initialMaxAllowedTs || proof.expiresAtMs < joinTs) {
      continue;
    }
    const inviterHex = bytesToHex(proof.inviterPub);
    if (inviterHex === joinEnv.authorPubHex) {
      continue;
    }
    const inviteKey = `${inviterHex}:${proof.nonce}`;
    if (usedInviteKeys.has(inviteKey)) {
      continue;
    }

    advanceConfigTimeline(joinTs, false);
    const activeAdvancedAtJoin =
      resolvedAdvancedParamsById.get(currentActive.docIdHex) ?? getDefaultCommunityAdvancedParams();

    const inviter = membersMap.get(inviterHex);
    if (!inviter) {
      continue;
    }
    if (
      currentActive.invitePolicy === InvitePolicy.FOUNDER_ONLY &&
      inviterHex !== genesis.authorPubHex
    ) {
      continue;
    }

    const activeAtJoin = getActiveMembersAtJoin(
      membersMap,
      activityByPub,
      leavesByPub,
      currentActive.inactivityDays,
      joinTs,
    );
    if (!activeAtJoin.has(inviterHex)) {
      continue;
    }

    const activePolicyAtJoin = currentActive.invitePolicy;
    const bootstrapMaxAtJoin = activeAdvancedAtJoin.bootstrapMaxMembers;
    const effectiveRequiredEndorsements = computeEffectiveRequiredEndorsements({
      activeMemberCount: activeAtJoin.size,
      invitePolicy: activePolicyAtJoin,
      bootstrapMaxMembers: bootstrapMaxAtJoin,
      configuredEndorsements: currentActive.inviteEndorsements,
    });

    if (
      activePolicyAtJoin !== InvitePolicy.FOUNDER_ONLY &&
      activeAtJoin.size > bootstrapMaxAtJoin
    ) {
      const windowSize = computeInviteRotationWindow(
        activeAtJoin.size,
        activePolicyAtJoin,
        bootstrapMaxAtJoin,
        activeAdvancedAtJoin.inviteRotationWindow,
      );
      const cooldownInviters = computeCooldownInviters(acceptedJoins, activeAtJoin, windowSize);
      if (cooldownInviters.includes(inviterHex)) {
        continue;
      }
    }

    const validEndorsers: string[] = [];
    const seenEndorsers = new Set<string>();
    const endorsementBlocks = joinEnv.doc.blocks.filter((b) => b.tag === Tag.INVITE_ENDORSEMENT);
    for (const endorsementBlock of endorsementBlocks) {
      const verifiedEndorsement = await verifyInviteEndorsement(
        communityId,
        inviteBlock.value,
        endorsementBlock.value,
      );
      if (!verifiedEndorsement) {
        continue;
      }
      const endorserHex = bytesToHex(verifiedEndorsement.endorserPub);
      if (
        endorserHex !== inviterHex &&
        endorserHex !== joinEnv.authorPubHex &&
        activeAtJoin.has(endorserHex) &&
        !seenEndorsers.has(endorserHex)
      ) {
        seenEndorsers.add(endorserHex);
        validEndorsers.push(endorserHex);
      }
    }

    if (validEndorsers.length < effectiveRequiredEndorsements) {
      continue;
    }
    const endorsedByPubHex = validEndorsers[0] ?? null;

    const existing = membersMap.get(joinEnv.authorPubHex);
    const hasLeftBeforeJoin =
      existing !== undefined &&
      (leavesByPub
        .get(joinEnv.authorPubHex)
        ?.some((ts) => ts >= existing.joinedAtMs && ts <= joinTs) ??
        false);

    if (!existing) {
      membersMap.set(joinEnv.authorPubHex, {
        pubHex: joinEnv.authorPubHex,
        displayName: null,
        displayNameTs: -1,
        avatarSha256: null,
        avatarTs: -1,
        contactEmail: null,
        contactPhone: null,
        contactTs: -1,
        isFounder: false,
        invitedByPubHex: inviterHex,
        endorsedByPubHex,
        endorsedByPubHexs: validEndorsers,
        joinedAtMs: joinTs,
        lastActivityMs: joinTs,
        activityTimestamps: [joinTs],
        joinSeq: joinEnv.doc.seq,
        joinDocIdHex: joinEnv.docIdHex,
        leftAtMs: null,
        leftSeq: null,
        pickCount: 0,
      });
      usedInviteKeys.add(inviteKey);
      acceptedJoins.push({ inviterHex, memberPubHex: joinEnv.authorPubHex });
    } else if (hasLeftBeforeJoin) {
      existing.leftAtMs = null;
      existing.leftSeq = null;
      existing.invitedByPubHex = inviterHex;
      existing.endorsedByPubHex = endorsedByPubHex;
      existing.endorsedByPubHexs = validEndorsers;
      existing.joinedAtMs = joinTs;
      existing.lastActivityMs = Math.max(existing.lastActivityMs, joinTs);
      existing.activityTimestamps.push(joinTs);
      existing.joinSeq = joinEnv.doc.seq;
      existing.joinDocIdHex = joinEnv.docIdHex;
      usedInviteKeys.add(inviteKey);
      const prevJoinIdx = acceptedJoins.findIndex((j) => j.memberPubHex === joinEnv.authorPubHex);
      if (prevJoinIdx >= 0) {
        acceptedJoins.splice(prevJoinIdx, 1);
      }
      acceptedJoins.push({ inviterHex, memberPubHex: joinEnv.authorPubHex });
    }
  }

  // Consolida ativações .cmnt restantes até nowMs + clock skew (incluindo fallback por inatividade atual)
  advanceConfigTimeline(initialMaxAllowedTs, true);

  const currentMaxAllowedTs =
    nowMs +
    (resolvedAdvancedParamsById.get(currentActive.docIdHex) ?? genesisAdvancedParams)
      .maxClockSkewSec *
      1000;

  // Consolida nomes, atividade recente, picks e saídas voluntárias
  for (const env of sortedVerified) {
    if (env.timestampMs > currentMaxAllowedTs) {
      continue;
    }
    const member = membersMap.get(env.authorPubHex);
    if (!member) {
      continue;
    }

    const nameBlock = env.doc.blocks.find((b) => b.tag === Tag.AUTHOR_NAME);
    if (nameBlock && env.timestampMs >= member.displayNameTs) {
      member.displayName = readUtf8Block(nameBlock);
      member.displayNameTs = env.timestampMs;
    }

    const avatarBlock = env.doc.blocks.find((b) => b.tag === Tag.AUTHOR_AVATAR);
    const emailBlock = env.doc.blocks.find((b) => b.tag === Tag.CONTACT_EMAIL);
    const phoneBlock = env.doc.blocks.find((b) => b.tag === Tag.CONTACT_PHONE);

    if (env.doc.docType === DocType.MEMB_PROFILE && env.scope === communityId) {
      if (env.timestampMs >= member.avatarTs) {
        member.avatarSha256 = avatarBlock ? readAuthorAvatarBlock(avatarBlock) : null;
        member.avatarTs = env.timestampMs;
      }
      if (env.timestampMs >= member.contactTs) {
        member.contactEmail = emailBlock ? readContactEmailBlock(emailBlock) : null;
        member.contactPhone = phoneBlock ? readContactPhoneBlock(phoneBlock) : null;
        member.contactTs = env.timestampMs;
      }
    } else {
      if (avatarBlock && env.timestampMs >= member.avatarTs) {
        member.avatarSha256 = readAuthorAvatarBlock(avatarBlock);
        member.avatarTs = env.timestampMs;
      }
      if ((emailBlock || phoneBlock) && env.timestampMs >= member.contactTs) {
        if (emailBlock) {
          member.contactEmail = readContactEmailBlock(emailBlock);
        }
        if (phoneBlock) {
          member.contactPhone = readContactPhoneBlock(phoneBlock);
        }
        member.contactTs = env.timestampMs;
      }
    }

    if (env.doc.docType === DocType.MEMB_LEAVE && env.scope === communityId) {
      if (
        env.timestampMs >= member.joinedAtMs &&
        env.doc.seq > member.joinSeq &&
        env.doc.seq > (member.leftSeq ?? 0)
      ) {
        member.leftAtMs = env.timestampMs;
        member.leftSeq = env.doc.seq;
      }
    } else if (
      env.doc.docType !== DocType.MEMB_PROFILE &&
      (member.leftAtMs === null || env.timestampMs <= member.leftAtMs) &&
      isPlausibleInvtActivity(env, communityId, cmntDrafts, invtTimestampsById, nowMs)
    ) {
      if (env.timestampMs > member.lastActivityMs) {
        member.lastActivityMs = env.timestampMs;
      }
      if (env.timestampMs > 0) {
        member.activityTimestamps.push(env.timestampMs);
      }
      if (env.doc.docType === DocType.PICK || env.doc.docType === DocType.COMMUNITY_PICK) {
        member.pickCount += 1;
      }
    }
  }

  for (const member of membersMap.values()) {
    member.activityTimestamps.sort((a, b) => a - b);
  }

  // Coleta últimos COMMUNITY_PICK e PICK
  const communityPicksRaw: PickEventRecord[] = [];
  const subjectPicksRaw: PickEventRecord[] = [];
  for (const env of verified) {
    if (!membersMap.has(env.authorPubHex) || env.timestampMs > currentMaxAllowedTs) {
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
    const rec: PickEventRecord = {
      docIdHex: env.docIdHex,
      scope: env.scope,
      authorPubHex: env.authorPubHex,
      seq: env.doc.seq,
      timestampMs: env.timestampMs,
      targetHex: bytesToHex(target.targetHash),
    };
    if (env.doc.docType === DocType.COMMUNITY_PICK && env.scope === communityId) {
      communityPicksRaw.push(rec);
    } else if (env.doc.docType === DocType.PICK) {
      subjectPicksRaw.push(rec);
    }
  }

  const sortedCommunityPicks = [...communityPicksRaw].sort(compareChronological);
  const latestCommunityPickMap = latestPickByAuthor(sortedCommunityPicks);

  // Constrói conjunto final de membros ativos usando inactivityDays da versão ativa final
  const activeMembersFinalSet = new Set<string>();
  for (const m of membersMap.values()) {
    if (m.leftAtMs === null && !isMemberInactive(m, currentActive.inactivityDays, nowMs)) {
      activeMembersFinalSet.add(m.pubHex);
    }
  }

  const currentActiveAdvancedParams =
    resolvedAdvancedParamsById.get(currentActive.docIdHex) ?? getDefaultCommunityAdvancedParams();

  const rotationWindowSize = computeInviteRotationWindow(
    activeMembersFinalSet.size,
    currentActive.invitePolicy,
    currentActiveAdvancedParams.bootstrapMaxMembers,
    currentActiveAdvancedParams.inviteRotationWindow,
  );
  const effectiveRequiredEndorsements = computeEffectiveRequiredEndorsements({
    activeMemberCount: activeMembersFinalSet.size,
    invitePolicy: currentActive.invitePolicy,
    bootstrapMaxMembers: currentActiveAdvancedParams.bootstrapMaxMembers,
    configuredEndorsements: currentActive.inviteEndorsements,
  });
  const inviteRules: InvitePolicyRulesView = {
    bootstrapMaxMembers: currentActiveAdvancedParams.bootstrapMaxMembers,
    requiredEndorsementsConfigured: currentActive.inviteEndorsements,
    requiredEndorsementsEffective: effectiveRequiredEndorsements,
    requiresEndorsement: effectiveRequiredEndorsements > 0,
    rotationWindowSize,
    cooldownInviterPubs: computeCooldownInviters(
      acceptedJoins,
      activeMembersFinalSet,
      rotationWindowSize,
    ),
  };

  const requiredForNext = computeQuorumRequired(
    activeMembersFinalSet.size,
    currentActive.quorumPct,
  );

  // Consolida versões .cmnt para exibição
  const configVersions: CommunityConfigVersion[] = cmntDrafts.map((draft, idx) => {
    const supporterPubs: string[] = [];
    for (const authorHex of activeMembersFinalSet) {
      if (latestCommunityPickMap.get(authorHex)?.targetHex === draft.docIdHex) {
        supporterPubs.push(authorHex);
      }
    }
    const status = statusMap.get(draft.docIdHex) ?? 'PENDING';
    const resolvedAdvanced =
      resolvedAdvancedParamsById.get(draft.docIdHex) ??
      resolveCommunityAdvancedParams(
        (draft.parentHashHex ? resolvedAdvancedParamsById.get(draft.parentHashHex) : undefined) ??
          currentActiveAdvancedParams,
        draft.advancedParamsPatch,
      );
    return {
      docIdHex: draft.docIdHex,
      versionIndex: versionIndexMap.get(draft.docIdHex) ?? idx + 1,
      parentHashHex: draft.parentHashHex,
      authorPubHex: draft.authorPubHex,
      scope: draft.scope,
      title: draft.title,
      body: draft.body,
      quorumPct: draft.quorumPct,
      inactivityDays: draft.inactivityDays,
      invitePolicy: draft.invitePolicy,
      inviteEndorsements: draft.inviteEndorsements,
      parentCommunityHashHex: draft.parentCommunityHashHex,
      invtEnabled: draft.invtEnabled,
      invtQuorumPct: draft.invtQuorumPct,
      mediaServerUrl: draft.mediaServerUrl,
      mediaOrphanDays: draft.mediaOrphanDays,
      advancedParamsPatch: draft.advancedParamsPatch,
      advancedParams: resolvedAdvanced,
      timestampMs: draft.timestampMs,
      activatedAtMs: activatedAtMap.get(draft.docIdHex) ?? null,
      supportCount: supporterPubs.length,
      supporterPubs,
      requiredSupports: requiredForNext,
      status,
    };
  });

  const activeConfig = configVersions.find((v) => v.docIdHex === currentActive.docIdHex) ?? null;
  const effectiveAdvancedParams =
    activeConfig?.advancedParams ?? getDefaultCommunityAdvancedParams();

  const effectiveMaxClockSkewMs = effectiveAdvancedParams.maxClockSkewSec * 1000;
  const investmentPicksRaw = collectInvestmentPickRecords(
    communityId,
    sortedVerified,
    membersMap,
    nowMs,
    effectiveMaxClockSkewMs,
  );
  const investmentResult = projectInvestmentLedger({
    communityId,
    sortedVerified,
    membersMap,
    timeline,
    configVersions,
    investmentPicks: investmentPicksRaw,
    nowMs,
    maxClockSkewMs: effectiveMaxClockSkewMs,
    genesisTimestampMs: genesis.timestampMs,
    epochDays: effectiveAdvancedParams.epochDays,
    maxInvtPerEpoch: effectiveAdvancedParams.maxInvtPerEpoch,
  });

  for (const pick of investmentPicksRaw) {
    if (investmentResult.validInvestmentPickIds.has(pick.docIdHex)) {
      const m = membersMap.get(pick.authorPubHex);
      if (m && (m.leftAtMs === null || pick.timestampMs <= m.leftAtMs)) {
        m.pickCount += 1;
      }
    }
  }

  const members: MemberView[] = Array.from(membersMap.values())
    .map((m) => {
      let status: MemberStatus;
      if (m.leftAtMs !== null) {
        status = 'LEFT';
      } else if (isMemberInactive(m, currentActive.inactivityDays, nowMs)) {
        status = 'INACTIVE';
      } else {
        status = 'ACTIVE';
      }
      return {
        pubHex: m.pubHex,
        displayName: m.displayName,
        avatarSha256: m.avatarSha256,
        contactEmail: m.contactEmail,
        contactPhone: m.contactPhone,
        isFounder: m.isFounder,
        invitedByPubHex: m.invitedByPubHex,
        endorsedByPubHex: m.endorsedByPubHex,
        endorsedByPubHexs: m.endorsedByPubHexs,
        joinedAtMs: m.joinedAtMs,
        lastActivityMs: m.lastActivityMs,
        status,
        pickCount: m.pickCount,
        joinDocIdHex: m.joinDocIdHex,
      };
    })
    .sort((a, b) => a.joinedAtMs - b.joinedAtMs || a.pubHex.localeCompare(b.pubHex));

  // Calcula selamento temporal da última época fechada por um .snap aprovado
  const docTimestampById = new Map<string, number>(
    sortedVerified.map((v) => [v.docIdHex, v.timestampMs]),
  );
  let sealedEpochBoundary: {
    readonly sealedBeforeEpoch: number;
    readonly cutoffTimestampMs: number;
  } | null = null;
  for (const env of sortedVerified) {
    if (env.doc.docType !== DocType.SNAPSHOT) {
      continue;
    }
    const snapAuthor = membersMap.get(env.authorPubHex);
    if (
      !snapAuthor ||
      env.timestampMs > currentMaxAllowedTs ||
      (env.timestampMs > 0 && env.timestampMs < snapAuthor.joinedAtMs) ||
      (snapAuthor.leftAtMs !== null && env.timestampMs > snapAuthor.leftAtMs)
    ) {
      continue;
    }
    const cutoffBlock = env.doc.blocks.find((b) => b.tag === Tag.CUTOFF_HASH);
    const cutoffHex = cutoffBlock ? bytesToHex(cutoffBlock.value) : '';
    const cutoffTs = cutoffHex ? docTimestampById.get(cutoffHex) : undefined;
    if (cutoffTs === undefined) {
      continue;
    }
    let pickSupports = 0;
    for (const authorHex of activeMembersFinalSet) {
      if (latestCommunityPickMap.get(authorHex)?.targetHex === env.docIdHex) {
        pickSupports += 1;
      }
    }
    const isApproved = requiredForNext > 0 && pickSupports >= requiredForNext;
    if (!isApproved) {
      continue;
    }
    const snapEpoch = computeEpochIndex(
      cutoffTs,
      genesis.timestampMs,
      effectiveAdvancedParams.epochDays,
    );
    if (
      snapEpoch > 0 &&
      (!sealedEpochBoundary || snapEpoch > sealedEpochBoundary.sealedBeforeEpoch)
    ) {
      sealedEpochBoundary = {
        sealedBeforeEpoch: snapEpoch,
        cutoffTimestampMs: cutoffTs,
      };
    }
  }

  const content = buildContentViews(
    communityId,
    sortedVerified,
    subjectPicksRaw,
    membersMap,
    timeline,
    nowMs,
    {
      advancedParams: effectiveAdvancedParams,
      genesisTimestampMs: genesis.timestampMs,
      sealedEpochBoundary,
    },
  );

  const enrichedSnapshots: SnapshotSummaryView[] = content.snapshots.map((snap) => {
    const supporterPubs: string[] = [];
    for (const authorHex of activeMembersFinalSet) {
      if (latestCommunityPickMap.get(authorHex)?.targetHex === snap.docIdHex) {
        supporterPubs.push(authorHex);
      }
    }
    const supportCount = supporterPubs.length;
    const isApproved = requiredForNext > 0 && supportCount >= requiredForNext;
    const cutoffTs = snap.cutoffHashHex ? docTimestampById.get(snap.cutoffHashHex) : undefined;
    const snapEpochIdx = computeEpochIndex(
      cutoffTs ?? snap.timestampMs,
      genesis.timestampMs,
      effectiveAdvancedParams.epochDays,
    );
    let matchesLocalRoots: boolean | null = null;
    if (snap.keptMerkleRootHex && snap.prunedMerkleRootHex && cutoffTs !== undefined) {
      const envelopesAtCutoff = sortedVerified.filter((e) => e.timestampMs <= cutoffTs);
      const contentAtCutoff = buildContentViews(
        communityId,
        envelopesAtCutoff,
        subjectPicksRaw.filter((p) => p.timestampMs <= cutoffTs),
        membersMap,
        timeline,
        cutoffTs,
        {
          advancedParams: effectiveAdvancedParams,
          genesisTimestampMs: genesis.timestampMs,
          sealedEpochBoundary: null,
        },
      );
      const invtPicksAtCutoff = investmentPicksRaw.filter((p) => p.timestampMs <= cutoffTs);
      const invtAtCutoff = projectInvestmentLedger({
        communityId,
        sortedVerified: envelopesAtCutoff,
        membersMap,
        timeline,
        configVersions,
        investmentPicks: invtPicksAtCutoff,
        nowMs: cutoffTs,
        maxClockSkewMs: effectiveMaxClockSkewMs,
        genesisTimestampMs: genesis.timestampMs,
        epochDays: effectiveAdvancedParams.epochDays,
        maxInvtPerEpoch: effectiveAdvancedParams.maxInvtPerEpoch,
      });
      const localAtCutoff = computeDeterministicCuration({
        envelopes: envelopesAtCutoff,
        genesisTimestampMs: genesis.timestampMs,
        epochDays: effectiveAdvancedParams.epochDays,
        subjects: contentAtCutoff.subjects,
        proposals: contentAtCutoff.proposals,
        categories: contentAtCutoff.categories,
        orgSuggestions: contentAtCutoff.orgSuggestions,
        investments: invtAtCutoff.ledger.investments,
        subjectPicksRaw: subjectPicksRaw.filter((p) => p.timestampMs <= cutoffTs),
        communityPicksRaw: communityPicksRaw.filter((p) => p.timestampMs <= cutoffTs),
        validInvestmentPickIds: invtAtCutoff.validInvestmentPickIds,
        cutoffTimestampMs: cutoffTs,
        currentEpochIndex: snapEpochIdx,
      });
      matchesLocalRoots =
        localAtCutoff.keptMerkleRootHex === snap.keptMerkleRootHex &&
        localAtCutoff.prunedMerkleRootHex === snap.prunedMerkleRootHex;
    }
    return {
      ...snap,
      epochIndex: snapEpochIdx,
      supportCount,
      supporterPubs,
      requiredSupports: requiredForNext,
      status: isApproved ? 'APPROVED' : 'PENDING',
      matchesLocalRoots,
    };
  });

  const epochCuration = buildEpochCurationView({
    envelopes: sortedVerified,
    genesisTimestampMs: genesis.timestampMs,
    epochDays: effectiveAdvancedParams.epochDays,
    graceDays: effectiveAdvancedParams.snapshotGraceDays,
    maxSubjectsPerEpoch: effectiveAdvancedParams.maxSubjectsPerEpoch,
    maxProposalsPerEpoch: effectiveAdvancedParams.maxProposalsPerEpoch,
    maxInvtPerEpoch: effectiveAdvancedParams.maxInvtPerEpoch,
    myPubHex: options?.myPubHex,
    lastSealedEpochIndex: sealedEpochBoundary ? sealedEpochBoundary.sealedBeforeEpoch : null,
    nowMs,
    subjects: content.subjects,
    proposals: content.proposals,
    categories: content.categories,
    orgSuggestions: content.orgSuggestions,
    investments: investmentResult.ledger.investments,
    subjectPicksRaw,
    communityPicksRaw,
    validInvestmentPickIds: investmentResult.validInvestmentPickIds,
  });

  const pickHistory = buildPickHistory(
    communityId,
    subjectPicksRaw,
    communityPicksRaw,
    investmentPicksRaw,
    investmentResult.validInvestmentPickIds,
    content.proposals,
    content.templates,
    configVersions,
    enrichedSnapshots,
    investmentResult.investmentTitlesById,
    content.orgSuggestions,
  );

  return {
    communityId,
    activeConfig,
    effectiveAdvancedParams,
    configVersions,
    members,
    activeMemberCount: activeMembersFinalSet.size,
    inviteRules,
    categories: content.categories,
    subjects: content.subjects,
    proposals: content.proposals,
    templateCategories: content.templateCategories,
    templates: content.templates,
    orgSuggestions: content.orgSuggestions,
    snapshots: enrichedSnapshots,
    epochCuration,
    investmentLedger: investmentResult.ledger,
    pickHistory,
    documents,
    rejectedPacketCount,
  };
}

/**
 * Projeta de forma pura e determinística a Oficina de um Assunto (.chat):
 * histórico cronológico de mensagens + rascunhos ativos (1 revisão mais recente por autor/draftId)
 * com sinalização automática caso algum rascunho já tenha sido convertido em Proposta Oficial (.stze).
 */
export async function projectSubjectWorkshop(params: {
  readonly subjectScope: string;
  readonly rawChatPackets: readonly Uint8Array[];
  readonly projection: CommunityProjection | null;
}): Promise<SubjectWorkshopView> {
  const { subjectScope, rawChatPackets, projection } = params;

  const memberStatusMap = new Map<string, MemberStatus>();
  const memberNameMap = new Map<string, string>();
  if (projection) {
    for (const member of projection.members) {
      memberStatusMap.set(member.pubHex, member.status);
      if (member.displayName) {
        memberNameMap.set(member.pubHex, member.displayName);
      }
    }
  }

  const proposalTitleMap = new Map<string, string>();
  if (projection) {
    for (const prop of projection.proposals) {
      proposalTitleMap.set(prop.docIdHex, prop.title);
    }
  }

  const messagesByDocId = new Map<string, ChatMessageView>();
  interface CandidateDraft {
    readonly docIdHex: string;
    readonly draftId: string;
    readonly scope: string;
    readonly authorPubHex: string;
    readonly authorName: string | null;
    readonly status: number;
    readonly title: string;
    readonly body: string;
    readonly fields: readonly ProposalFieldView[];
    readonly parentHashHex: string | null;
    readonly deadlineUnixSeconds: number | null;
    readonly timestampMs: number;
    readonly seq: number;
  }
  const latestDraftByKey = new Map<string, CandidateDraft>();

  for (const rawBytes of rawChatPackets) {
    let doc: BinaryDocument;
    try {
      doc = await unpackAndVerifyDocument(rawBytes);
    } catch {
      continue;
    }
    if (getDocumentUniverse(doc) !== 'chat') {
      continue;
    }

    const scopeBlock = doc.blocks.find((b) => b.tag === Tag.SCOPE);
    const scope = scopeBlock ? readUtf8Block(scopeBlock) : null;
    if (scope !== subjectScope) {
      continue;
    }

    const authorPubHex = bytesToHex(doc.authorPub);
    if (memberStatusMap.size > 0) {
      const status = memberStatusMap.get(authorPubHex);
      if (!status || status === 'LEFT') {
        continue;
      }
    }

    const docIdHex = bytesToHex(calculateDocId(rawBytes));
    const tsBlock = doc.blocks.find((b) => b.tag === Tag.TIMESTAMP);
    const timestampMs = tsBlock ? readTimestampBlock(tsBlock) : 0;
    const authorNameBlock = doc.blocks.find((b) => b.tag === Tag.AUTHOR_NAME);
    const resolvedAuthorName =
      (authorNameBlock ? readUtf8Block(authorNameBlock) : null) ??
      memberNameMap.get(authorPubHex) ??
      null;

    if (doc.docType === DocType.CHAT_MESSAGE) {
      if (messagesByDocId.has(docIdHex)) {
        continue;
      }
      const bodyBlock = doc.blocks.find((b) => b.tag === Tag.BODY);
      if (!bodyBlock) {
        continue;
      }
      const draftIdBlock = doc.blocks.find((b) => b.tag === Tag.DRAFT_ID);
      const targetBlock = doc.blocks.find((b) => b.tag === Tag.PICK_TARGET);
      const targetHash = targetBlock ? readPickTargetBlock(targetBlock).targetHash : undefined;

      messagesByDocId.set(docIdHex, {
        docIdHex,
        scope,
        authorPubHex,
        authorName: resolvedAuthorName,
        body: readUtf8Block(bodyBlock),
        timestampMs,
        seq: doc.seq,
        referencedDraftId: draftIdBlock ? readDraftIdBlock(draftIdBlock) : null,
        referencedProposalDocIdHex: targetHash ? bytesToHex(targetHash) : null,
      });
      continue;
    }

    if (doc.docType === DocType.CHAT_DRAFT) {
      const draftIdBlock = doc.blocks.find((b) => b.tag === Tag.DRAFT_ID);
      const statusBlock = doc.blocks.find((b) => b.tag === Tag.DRAFT_STATUS);
      if (!draftIdBlock || !statusBlock) {
        continue;
      }
      const draftId = readDraftIdBlock(draftIdBlock);
      const status = readDraftStatusBlock(statusBlock);
      const titleBlock = doc.blocks.find((b) => b.tag === Tag.TITLE);
      const bodyBlock = doc.blocks.find((b) => b.tag === Tag.BODY);
      const parentBlock = doc.blocks.find((b) => b.tag === Tag.PARENT_HASH);
      const deadlineBlock = doc.blocks.find((b) => b.tag === Tag.DEADLINE);

      const rawBody = bodyBlock ? readUtf8Block(bodyBlock) : '';
      const fields = extractProposalFields(doc, rawBody);
      const summaryField = fields.find((f) => f.kind === 'SUMMARY');
      const firstText = fields.find((f) => f.kind === 'TEXT');
      const summaryBody =
        rawBody ||
        (summaryField && summaryField.kind === 'SUMMARY' ? summaryField.text : '') ||
        (firstText && firstText.kind === 'TEXT' ? firstText.text : '');

      const candidate: CandidateDraft = {
        docIdHex,
        draftId,
        scope,
        authorPubHex,
        authorName: resolvedAuthorName,
        status,
        title: titleBlock ? readUtf8Block(titleBlock) : '',
        body: summaryBody,
        fields,
        parentHashHex: parentBlock ? bytesToHex(parentBlock.value) : null,
        deadlineUnixSeconds: deadlineBlock ? readDeadlineBlock(deadlineBlock) : null,
        timestampMs,
        seq: doc.seq,
      };

      const key = `${authorPubHex}:${draftId}`;
      const existing = latestDraftByKey.get(key);
      if (!existing || isNewerSeqOrTime(candidate, existing)) {
        latestDraftByKey.set(key, candidate);
      }
    }
  }

  const messages = Array.from(messagesByDocId.values()).sort(compareChronological);
  const conversionByDraftId = new Map<string, ChatMessageView>();
  for (const msg of messages) {
    if (msg.referencedDraftId && msg.referencedProposalDocIdHex) {
      conversionByDraftId.set(msg.referencedDraftId, msg);
    }
  }

  const activeDrafts: SharedDraftView[] = [];
  for (const draft of latestDraftByKey.values()) {
    if (draft.status !== DraftStatus.ACTIVE) {
      continue;
    }
    const conversion = conversionByDraftId.get(draft.draftId) ?? null;
    const convertedProposalId = conversion?.referencedProposalDocIdHex ?? null;
    activeDrafts.push({
      docIdHex: draft.docIdHex,
      draftId: draft.draftId,
      scope: draft.scope,
      authorPubHex: draft.authorPubHex,
      authorName: draft.authorName,
      title: draft.title,
      body: draft.body,
      fields: draft.fields,
      parentHashHex: draft.parentHashHex,
      deadlineUnixSeconds: draft.deadlineUnixSeconds,
      timestampMs: draft.timestampMs,
      seq: draft.seq,
      convertedToProposalDocIdHex: convertedProposalId,
      convertedToProposalTitle: convertedProposalId
        ? (proposalTitleMap.get(convertedProposalId) ?? null)
        : null,
      convertedByPubHex: conversion?.authorPubHex ?? null,
      convertedByName: conversion?.authorName ?? null,
    });
  }

  activeDrafts.sort(
    (a, b) =>
      b.timestampMs - a.timestampMs || b.seq - a.seq || a.docIdHex.localeCompare(b.docIdHex),
  );

  return {
    subjectScope,
    messages,
    activeDrafts,
  };
}
