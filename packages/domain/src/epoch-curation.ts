import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import {
  calculateMerkleRoot,
  ConfigKind,
  DocType,
  getDocumentUniverse,
  readConfigKindBlock,
  readPickTargetBlock,
  readUtf8Block,
  Tag,
} from '@sintetizing/wire';
import {
  computeEpochIndex,
  isNewerSeqOrTime,
  PickEventRecord,
  VerifiedEnvelope,
} from './projection-helpers.js';
import type {
  CategorySummaryView,
  EpochCurationView,
  InvestmentView,
  OrgSuggestionSummaryView,
  ProposalSummaryView,
  SnapshotCurationItemView,
  SnapshotCurationReason,
  SubjectSummaryView,
} from './types.js';

const DAY_MS = 86_400_000;

const REASON_LABELS: Readonly<Record<SnapshotCurationReason, string>> = {
  RULE_CONFIG: 'Regra ou estatuto da comunidade (.cmnt)',
  MEMBERSHIP_LOG: 'Registro de membro ou saída (.memb)',
  SNAPSHOT_CHAIN: 'Cadeia de snapshots (.snap)',
  OPEN_ITEM: 'Em andamento / prazo aberto',
  APPROVED_OR_CONSENSUS: 'Decisão aprovada ou com consenso',
  HAS_SUPPORT: 'Recebeu apoio de membros',
  DAG_ANCESTOR: 'Ancestral (PARENT_HASH) de item mantido',
  FINAL_PICK: 'Voto final válido registrado',
  TEMPLATE_OR_CATEGORY: 'Categoria ou modelo da comunidade',
  EXPIRED_NO_SUPPORT: 'Expirado com 0 apoios',
  SUPERSEDED_PICK: 'Troca intermediária de voto em pauta encerrada',
  EMPTY_EXPIRED_SUBJECT: 'Assunto encerrado sem propostas mantidas',
  EXPIRED_INVT_NO_SUPPORT: 'Pedido de investimento expirado sem apoios',
  EMPTY_CATEGORY: 'Categoria vazia sem assuntos ou subcategorias vivas',
  UNUSED_ORG_SUGGESTION: 'Sugestão organizacional não adotada',
};

function getDocLabel(env: VerifiedEnvelope): string {
  const titleBlock = env.doc.blocks.find((b) => b.tag === Tag.TITLE);
  if (titleBlock) {
    return readUtf8Block(titleBlock);
  }
  switch (env.doc.docType) {
    case DocType.MEMB_JOIN:
      return 'Entrada de membro';
    case DocType.MEMB_LEAVE:
      return 'Saída de membro';
    case DocType.MEMB_PROFILE:
      return 'Perfil de membro';
    case DocType.PICK:
      return 'Apoio (PICK)';
    case DocType.COMMUNITY_PICK:
      return 'Apoio de governança (COMMUNITY_PICK)';
    case DocType.INVESTMENT_PICK:
      return 'Apoio de investimento';
    case DocType.SNAPSHOT:
      return 'Snapshot de época';
    default:
      return `Documento ${env.docIdHex.slice(0, 8)}`;
  }
}

function getDocTypeShortName(docType: number): string {
  switch (docType) {
    case DocType.CONFIG:
      return 'CONFIG';
    case DocType.PROPOSAL:
      return 'PROPOSAL';
    case DocType.PICK:
      return 'PICK';
    case DocType.COMMUNITY_PICK:
      return 'COMMUNITY_PICK';
    case DocType.EXECUTION:
      return 'EXECUTION';
    case DocType.MEMB_JOIN:
      return 'MEMB_JOIN';
    case DocType.MEMB_LEAVE:
      return 'MEMB_LEAVE';
    case DocType.MEMB_PROFILE:
      return 'MEMB_PROFILE';
    case DocType.SNAPSHOT:
      return 'SNAPSHOT';
    case DocType.PROPOSAL_TEMPLATE:
      return 'TEMPLATE';
    case DocType.INVESTMENT:
      return 'INVESTMENT';
    case DocType.INVESTMENT_PICK:
      return 'INVESTMENT_PICK';
    default:
      return `DOC_${docType}`;
  }
}

export interface SnapshotCurationComputation {
  readonly keptIdsSorted: readonly string[];
  readonly prunedIdsSorted: readonly string[];
  readonly keptMerkleRootHex: string;
  readonly prunedMerkleRootHex: string;
  readonly keptItems: readonly SnapshotCurationItemView[];
  readonly prunedItems: readonly SnapshotCurationItemView[];
}

/**
 * Classifica de forma pura, determinística e conservadora os documentos até o corte:
 * regras (.cmnt), membros, snapshots, decisões aprovadas, itens abertos, itens com apoio,
 * ancestrais DAG (`PARENT_HASH`) e votos finais são SEMPRE mantidos em `KEPT_MERKLE_ROOT`.
 * Apenas ruído expirado sem apoio e trocas intermediárias de voto em pautas já encerradas
 * entram em `PRUNED_MERKLE_ROOT`.
 */
export function computeDeterministicCuration(params: {
  readonly envelopes: readonly VerifiedEnvelope[];
  readonly genesisTimestampMs: number;
  readonly epochDays: number;
  readonly subjects: readonly SubjectSummaryView[];
  readonly proposals: readonly ProposalSummaryView[];
  readonly categories?: readonly CategorySummaryView[] | undefined;
  readonly orgSuggestions?: readonly OrgSuggestionSummaryView[] | undefined;
  readonly investments: readonly InvestmentView[];
  readonly subjectPicksRaw: readonly PickEventRecord[];
  readonly communityPicksRaw: readonly PickEventRecord[];
  readonly validInvestmentPickIds: ReadonlySet<string>;
  readonly cutoffTimestampMs?: number | undefined;
  readonly currentEpochIndex?: number | undefined;
}): SnapshotCurationComputation {
  const {
    envelopes,
    genesisTimestampMs,
    epochDays,
    subjects,
    proposals,
    categories = [],
    orgSuggestions = [],
    investments,
    subjectPicksRaw,
    communityPicksRaw,
    validInvestmentPickIds,
    cutoffTimestampMs,
    currentEpochIndex,
  } = params;

  const eligible =
    cutoffTimestampMs === undefined
      ? envelopes
      : envelopes.filter((e) => e.timestampMs <= cutoffTimestampMs);

  const proposalById = new Map<string, ProposalSummaryView>(proposals.map((p) => [p.docIdHex, p]));
  const subjectByScope = new Map<string, SubjectSummaryView>(subjects.map((s) => [s.scope, s]));
  const investmentById = new Map<string, InvestmentView>(investments.map((i) => [i.docIdHex, i]));

  const dispositionById = new Map<
    string,
    { disposition: 'KEPT' | 'PRUNED'; reason: SnapshotCurationReason }
  >();

  const setDisposition = (
    docIdHex: string,
    disposition: 'KEPT' | 'PRUNED',
    reason: SnapshotCurationReason,
  ): void => {
    dispositionById.set(docIdHex, { disposition, reason });
  };

  // 1. Classificação inicial de propostas e execuções
  const proposalEnvs = eligible.filter(
    (e) => e.doc.docType === DocType.PROPOSAL || e.doc.docType === DocType.EXECUTION,
  );
  const envById = new Map<string, VerifiedEnvelope>(eligible.map((e) => [e.docIdHex, e]));

  for (const env of proposalEnvs) {
    if (env.doc.docType === DocType.EXECUTION) {
      setDisposition(env.docIdHex, 'KEPT', 'APPROVED_OR_CONSENSUS');
      continue;
    }
    const view = proposalById.get(env.docIdHex);
    if (!view || view.isVotingOpen || view.status === 'OPEN') {
      setDisposition(env.docIdHex, 'KEPT', 'OPEN_ITEM');
    } else if (view.status === 'APPROVED' || view.status === 'CONSENSUS') {
      setDisposition(env.docIdHex, 'KEPT', 'APPROVED_OR_CONSENSUS');
    } else if (view.pickCount > 0) {
      setDisposition(env.docIdHex, 'KEPT', 'HAS_SUPPORT');
    } else {
      setDisposition(env.docIdHex, 'PRUNED', 'EXPIRED_NO_SUPPORT');
    }
  }

  // Regra DAG: todo ancestral (PARENT_HASH) de proposta mantida deve ser mantido
  for (const env of proposalEnvs) {
    if (dispositionById.get(env.docIdHex)?.disposition !== 'KEPT') {
      continue;
    }
    const visited = new Set<string>([env.docIdHex]);
    let current: VerifiedEnvelope | undefined = env;
    while (current) {
      const parentBlock = current.doc.blocks.find((b) => b.tag === Tag.PARENT_HASH);
      if (!parentBlock) {
        break;
      }
      const parentHex = bytesToHex(parentBlock.value);
      if (visited.has(parentHex)) {
        break;
      }
      visited.add(parentHex);
      const parentEnv = envById.get(parentHex);
      if (!parentEnv) {
        break;
      }
      if (dispositionById.get(parentHex)?.disposition !== 'KEPT') {
        setDisposition(parentHex, 'KEPT', 'DAG_ANCESTOR');
      }
      current = parentEnv;
    }
  }

  // Descobre quais scopes de assunto têm ao menos 1 proposta mantida
  const scopesWithKeptProposal = new Set<string>();
  for (const env of proposalEnvs) {
    if (dispositionById.get(env.docIdHex)?.disposition === 'KEPT') {
      scopesWithKeptProposal.add(env.scope);
    }
  }

  // 2. Classificação inicial de investimentos (.invt) + ancestrais
  const investmentEnvs = eligible.filter((e) => e.doc.docType === DocType.INVESTMENT);
  for (const env of investmentEnvs) {
    const view = investmentById.get(env.docIdHex);
    if (!view || view.status === 'PENDING') {
      setDisposition(env.docIdHex, 'KEPT', 'OPEN_ITEM');
    } else if (view.status === 'APPROVED') {
      setDisposition(env.docIdHex, 'KEPT', 'APPROVED_OR_CONSENSUS');
    } else if (view.status !== 'EXPIRED' || view.pickCount > 0) {
      setDisposition(env.docIdHex, 'KEPT', 'HAS_SUPPORT');
    } else {
      setDisposition(env.docIdHex, 'PRUNED', 'EXPIRED_INVT_NO_SUPPORT');
    }
  }

  for (const env of investmentEnvs) {
    if (dispositionById.get(env.docIdHex)?.disposition !== 'KEPT') {
      continue;
    }
    const visited = new Set<string>([env.docIdHex]);
    let current: VerifiedEnvelope | undefined = env;
    while (current) {
      const parentBlock = current.doc.blocks.find((b) => b.tag === Tag.PARENT_HASH);
      if (!parentBlock) {
        break;
      }
      const parentHex = bytesToHex(parentBlock.value);
      if (visited.has(parentHex)) {
        break;
      }
      visited.add(parentHex);
      const parentEnv = envById.get(parentHex);
      if (!parentEnv) {
        break;
      }
      if (dispositionById.get(parentHex)?.disposition !== 'KEPT') {
        setDisposition(parentHex, 'KEPT', 'DAG_ANCESTOR');
      }
      current = parentEnv;
    }
  }

  // 3. Descobre último PICK válido por (author, scope) em assuntos encerrados e último COMMUNITY_PICK por autor
  const latestSubjectPickIdByKey = new Map<string, PickEventRecord>();
  for (const pick of subjectPicksRaw) {
    if (cutoffTimestampMs !== undefined && pick.timestampMs > cutoffTimestampMs) {
      continue;
    }
    const subj = subjectByScope.get(pick.scope);
    if (subj?.deadlineUnixSeconds !== null && subj?.deadlineUnixSeconds !== undefined) {
      if (pick.timestampMs > subj.deadlineUnixSeconds * 1000) {
        continue;
      }
    }
    const key = `${pick.scope}#${pick.authorPubHex}`;
    const prev = latestSubjectPickIdByKey.get(key);
    if (!prev || isNewerSeqOrTime(pick, prev)) {
      latestSubjectPickIdByKey.set(key, pick);
    }
  }
  const latestSubjectPickIds = new Set<string>(
    Array.from(latestSubjectPickIdByKey.values()).map((p) => p.docIdHex),
  );

  const latestCommunityPickByAuthor = new Map<string, PickEventRecord>();
  for (const pick of communityPicksRaw) {
    if (cutoffTimestampMs !== undefined && pick.timestampMs > cutoffTimestampMs) {
      continue;
    }
    const prev = latestCommunityPickByAuthor.get(pick.authorPubHex);
    if (!prev || isNewerSeqOrTime(pick, prev)) {
      latestCommunityPickByAuthor.set(pick.authorPubHex, pick);
    }
  }
  const latestCommunityPickIds = new Set<string>(
    Array.from(latestCommunityPickByAuthor.values()).map((p) => p.docIdHex),
  );

  // 3b. Calcula categorias vivas (bottom-up: assunto mantido, subcategoria viva ou época aberta)
  const orgSuggestionById = new Map(orgSuggestions.map((s) => [s.docIdHex, s]));
  const categoryById = new Map(categories.map((c) => [c.docIdHex, c]));
  const keptCategoryIds = new Set<string>();

  for (const subj of subjects) {
    if (!subj.categoryHashHex) {
      continue;
    }
    const isSubjectKept = !subj.isExpired || scopesWithKeptProposal.has(subj.scope);
    if (isSubjectKept) {
      keptCategoryIds.add(subj.categoryHashHex);
    }
  }
  for (const env of eligible) {
    if (env.doc.docType === DocType.PROPOSAL_TEMPLATE) {
      const catBlock = env.doc.blocks.find((b) => b.tag === Tag.CATEGORY_HASH);
      if (catBlock) {
        keptCategoryIds.add(bytesToHex(catBlock.value));
      }
    } else if (env.doc.docType === DocType.CONFIG && currentEpochIndex !== undefined) {
      const kindBlock = env.doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
      const kind = kindBlock ? readConfigKindBlock(kindBlock) : ConfigKind.COMMUNITY;
      if (kind === ConfigKind.CATEGORY || kind === ConfigKind.TEMPLATE_CATEGORY) {
        const envEpoch = computeEpochIndex(env.timestampMs, genesisTimestampMs, epochDays);
        if (envEpoch >= currentEpochIndex) {
          keptCategoryIds.add(env.docIdHex);
        }
      }
    }
  }
  // Propaga sobrevivência de baixo para cima na árvore de categorias (parent)
  let changed = true;
  while (changed) {
    changed = false;
    for (const catId of Array.from(keptCategoryIds)) {
      const cat = categoryById.get(catId);
      if (cat?.parentCategoryHashHex && !keptCategoryIds.has(cat.parentCategoryHashHex)) {
        keptCategoryIds.add(cat.parentCategoryHashHex);
        changed = true;
      }
    }
  }

  // 4. Classificação dos demais documentos
  for (const env of eligible) {
    if (dispositionById.has(env.docIdHex)) {
      continue;
    }
    switch (env.doc.docType) {
      case DocType.CONFIG: {
        const kindBlock = env.doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
        const kind = kindBlock ? readConfigKindBlock(kindBlock) : ConfigKind.COMMUNITY;
        if (kind === ConfigKind.COMMUNITY) {
          setDisposition(env.docIdHex, 'KEPT', 'RULE_CONFIG');
        } else if (kind === ConfigKind.CATEGORY) {
          if (categories.length === 0 || keptCategoryIds.has(env.docIdHex)) {
            setDisposition(env.docIdHex, 'KEPT', 'TEMPLATE_OR_CATEGORY');
          } else {
            setDisposition(env.docIdHex, 'PRUNED', 'EMPTY_CATEGORY');
          }
        } else if (kind === ConfigKind.TEMPLATE_CATEGORY) {
          setDisposition(env.docIdHex, 'KEPT', 'TEMPLATE_OR_CATEGORY');
        } else if (kind === ConfigKind.ORG_SUGGESTION) {
          const sug = orgSuggestionById.get(env.docIdHex);
          const envEpoch = computeEpochIndex(env.timestampMs, genesisTimestampMs, epochDays);
          const inOpenEpoch = currentEpochIndex !== undefined && envEpoch >= currentEpochIndex;
          if (!sug) {
            setDisposition(env.docIdHex, 'PRUNED', 'UNUSED_ORG_SUGGESTION');
          } else if (sug.status === 'APPROVED') {
            setDisposition(env.docIdHex, 'KEPT', 'APPROVED_OR_CONSENSUS');
          } else if (sug.status === 'PENDING' && (inOpenEpoch || sug.pickCount > 1)) {
            setDisposition(env.docIdHex, 'KEPT', 'OPEN_ITEM');
          } else {
            setDisposition(env.docIdHex, 'PRUNED', 'UNUSED_ORG_SUGGESTION');
          }
        } else {
          // SUBJECT
          const subj = subjectByScope.get(env.scope);
          if (!subj || !subj.isExpired) {
            setDisposition(env.docIdHex, 'KEPT', 'OPEN_ITEM');
          } else if (scopesWithKeptProposal.has(env.scope)) {
            setDisposition(env.docIdHex, 'KEPT', 'APPROVED_OR_CONSENSUS');
          } else {
            setDisposition(env.docIdHex, 'PRUNED', 'EMPTY_EXPIRED_SUBJECT');
          }
        }
        break;
      }

      case DocType.MEMB_JOIN:
      case DocType.MEMB_LEAVE:
      case DocType.MEMB_PROFILE:
        setDisposition(env.docIdHex, 'KEPT', 'MEMBERSHIP_LOG');
        break;

      case DocType.SNAPSHOT:
        setDisposition(env.docIdHex, 'KEPT', 'SNAPSHOT_CHAIN');
        break;

      case DocType.PROPOSAL_TEMPLATE:
        setDisposition(env.docIdHex, 'KEPT', 'TEMPLATE_OR_CATEGORY');
        break;

      case DocType.COMMUNITY_PICK:
        if (latestCommunityPickIds.has(env.docIdHex)) {
          setDisposition(env.docIdHex, 'KEPT', 'FINAL_PICK');
        } else {
          setDisposition(env.docIdHex, 'PRUNED', 'SUPERSEDED_PICK');
        }
        break;

      case DocType.PICK: {
        const subj = subjectByScope.get(env.scope);
        if (!subj) {
          // Picks de templates ou scopes sem Subject encerrado
          setDisposition(env.docIdHex, 'KEPT', 'TEMPLATE_OR_CATEGORY');
        } else if (!subj.isExpired) {
          setDisposition(env.docIdHex, 'KEPT', 'OPEN_ITEM');
        } else if (latestSubjectPickIds.has(env.docIdHex)) {
          setDisposition(env.docIdHex, 'KEPT', 'FINAL_PICK');
        } else {
          setDisposition(env.docIdHex, 'PRUNED', 'SUPERSEDED_PICK');
        }
        break;
      }

      case DocType.INVESTMENT_PICK: {
        const targetBlock = env.doc.blocks.find((b) => b.tag === Tag.PICK_TARGET);
        const targetHex = targetBlock ? readPickTargetBlock(targetBlock).targetHash : undefined;
        const targetId = targetHex ? bytesToHex(targetHex) : null;
        const targetDisp = targetId ? dispositionById.get(targetId)?.disposition : undefined;
        if (validInvestmentPickIds.has(env.docIdHex) && targetDisp !== 'PRUNED') {
          setDisposition(env.docIdHex, 'KEPT', 'FINAL_PICK');
        } else {
          setDisposition(env.docIdHex, 'PRUNED', 'SUPERSEDED_PICK');
        }
        break;
      }

      default:
        setDisposition(env.docIdHex, 'KEPT', 'OPEN_ITEM');
        break;
    }
  }

  const keptIds: string[] = [];
  const prunedIds: string[] = [];
  const keptItems: SnapshotCurationItemView[] = [];
  const prunedItems: SnapshotCurationItemView[] = [];

  for (const env of eligible) {
    const res = dispositionById.get(env.docIdHex) ?? {
      disposition: 'KEPT' as const,
      reason: 'OPEN_ITEM' as const,
    };
    const item: SnapshotCurationItemView = {
      docIdHex: env.docIdHex,
      docTypeName: getDocTypeShortName(env.doc.docType),
      universe: getDocumentUniverse(env.doc),
      title: getDocLabel(env),
      epochIndex: computeEpochIndex(env.timestampMs, genesisTimestampMs, epochDays),
      timestampMs: env.timestampMs,
      disposition: res.disposition,
      reason: res.reason,
      reasonLabel: REASON_LABELS[res.reason],
    };
    if (res.disposition === 'KEPT') {
      keptIds.push(env.docIdHex);
      keptItems.push(item);
    } else {
      prunedIds.push(env.docIdHex);
      prunedItems.push(item);
    }
  }

  const keptIdsSorted = [...keptIds].sort((a, b) => a.localeCompare(b));
  const prunedIdsSorted = [...prunedIds].sort((a, b) => a.localeCompare(b));
  const keptMerkleRootHex = bytesToHex(
    calculateMerkleRoot(keptIdsSorted.map((hex) => hexToBytes(hex))),
  );
  const prunedMerkleRootHex = bytesToHex(
    calculateMerkleRoot(prunedIdsSorted.map((hex) => hexToBytes(hex))),
  );

  return {
    keptIdsSorted,
    prunedIdsSorted,
    keptMerkleRootHex,
    prunedMerkleRootHex,
    keptItems: keptItems.reverse(),
    prunedItems: prunedItems.reverse(),
  };
}

/**
 * Constrói o panorama completo de Época & Curadoria de Snapshot para a comunidade.
 */
export function buildEpochCurationView(params: {
  readonly envelopes: readonly VerifiedEnvelope[];
  readonly genesisTimestampMs: number;
  readonly epochDays: number;
  readonly graceDays: number;
  readonly maxSubjectsPerEpoch: number;
  readonly maxProposalsPerEpoch: number;
  readonly maxInvtPerEpoch: number;
  readonly myPubHex?: string | undefined;
  readonly lastSealedEpochIndex: number | null;
  readonly nowMs: number;
  readonly subjects: readonly SubjectSummaryView[];
  readonly proposals: readonly ProposalSummaryView[];
  readonly categories?: readonly CategorySummaryView[] | undefined;
  readonly orgSuggestions?: readonly OrgSuggestionSummaryView[] | undefined;
  readonly investments: readonly InvestmentView[];
  readonly subjectPicksRaw: readonly PickEventRecord[];
  readonly communityPicksRaw: readonly PickEventRecord[];
  readonly validInvestmentPickIds: ReadonlySet<string>;
}): EpochCurationView {
  const {
    envelopes,
    genesisTimestampMs,
    epochDays,
    graceDays,
    maxSubjectsPerEpoch,
    maxProposalsPerEpoch,
    maxInvtPerEpoch,
    myPubHex,
    lastSealedEpochIndex,
    nowMs,
    subjects,
    proposals,
    categories = [],
    orgSuggestions = [],
    investments,
    subjectPicksRaw,
    communityPicksRaw,
    validInvestmentPickIds,
  } = params;

  const epochMs = Math.max(1, epochDays) * DAY_MS;
  const graceMs = Math.max(1, graceDays) * DAY_MS;
  const currentEpochIndex = computeEpochIndex(nowMs, genesisTimestampMs, epochDays);
  const currentEpochStartMs = genesisTimestampMs + currentEpochIndex * epochMs;
  const currentEpochEndMs = currentEpochStartMs + epochMs;
  const graceEndMs = currentEpochEndMs + graceMs;

  const nextSealableEpochIndex = lastSealedEpochIndex === null ? 0 : lastSealedEpochIndex + 1;
  const nextSealableEndMs = genesisTimestampMs + (nextSealableEpochIndex + 1) * epochMs;
  const nextSealableGraceEndMs = nextSealableEndMs + graceMs;
  const isNextEpochReadyToSeal = nowMs >= nextSealableGraceEndMs;

  // Para o corte: se a próxima época selável já terminou o prazo+carência, usa o último doc <= nextSealableEndMs;
  // caso contrário, calcula a prévia viva até o último documento existente.
  const cutoffCandidates = isNextEpochReadyToSeal
    ? envelopes.filter((e) => e.timestampMs <= nextSealableEndMs)
    : envelopes;
  const targetCutoffEnv =
    cutoffCandidates.length > 0
      ? cutoffCandidates[cutoffCandidates.length - 1]!
      : (envelopes[envelopes.length - 1] ?? null);

  const curation = computeDeterministicCuration({
    envelopes,
    genesisTimestampMs,
    epochDays,
    subjects,
    proposals,
    categories,
    orgSuggestions,
    investments,
    subjectPicksRaw,
    communityPicksRaw,
    validInvestmentPickIds,
    cutoffTimestampMs: targetCutoffEnv?.timestampMs,
    currentEpochIndex,
  });

  // Conta uso de cota na época atual (ou geral para visualização se myPubHex foi informado)
  let usedSubjects = 0;
  let usedProposals = 0;
  let usedInvt = 0;
  if (myPubHex) {
    for (const env of envelopes) {
      if (env.authorPubHex !== myPubHex) {
        continue;
      }
      const envEpoch = computeEpochIndex(env.timestampMs, genesisTimestampMs, epochDays);
      if (envEpoch !== currentEpochIndex) {
        continue;
      }
      if (env.doc.docType === DocType.CONFIG) {
        const kindBlock = env.doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
        if (kindBlock && readConfigKindBlock(kindBlock) === ConfigKind.SUBJECT) {
          usedSubjects += 1;
        }
      } else if (env.doc.docType === DocType.PROPOSAL || env.doc.docType === DocType.EXECUTION) {
        usedProposals += 1;
      } else if (env.doc.docType === DocType.INVESTMENT) {
        usedInvt += 1;
      }
    }
  }

  return {
    genesisTimestampMs,
    epochDays,
    graceDays,
    currentEpochIndex,
    currentEpochStartMs,
    currentEpochEndMs,
    graceEndMs,
    lastSealedEpochIndex,
    nextSealableEpochIndex,
    isNextEpochReadyToSeal,
    targetCutoffHashHex: targetCutoffEnv?.docIdHex ?? null,
    targetCutoffTimestampMs: targetCutoffEnv?.timestampMs ?? null,
    candidateKeptRootHex: curation.keptMerkleRootHex,
    candidatePrunedRootHex: curation.prunedMerkleRootHex,
    keptCount: curation.keptItems.length,
    prunedCount: curation.prunedItems.length,
    keptItems: curation.keptItems,
    prunedItems: curation.prunedItems,
    currentEpochQuotaUsed: {
      subjects: usedSubjects,
      maxSubjects: maxSubjectsPerEpoch,
      proposals: usedProposals,
      maxProposals: maxProposalsPerEpoch,
      invt: usedInvt,
      maxInvt: maxInvtPerEpoch,
    },
  };
}
