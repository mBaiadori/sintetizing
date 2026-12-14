import {
  BinaryDocument,
  COMMUNITY_ADVANCED_DEFAULTS,
  type CommunityAdvancedParamsPatch,
  InvitePolicyValue,
  readCurrencyBlock,
  readFieldCitationBlock,
  readFieldLinkBlock,
  readFieldMediaBlock,
  readFieldMetricBlock,
  readFieldSubtitleBlock,
  readFieldSummaryBlock,
  readFieldTableBlock,
  readFieldTextBlock,
  readFieldValueBlock,
  readLawArticleBlock,
  Tag,
} from '@sintetizing/wire';
import type { InspectedDocument, ProposalFieldView } from './types.js';

export const DAY_MS = 86_400_000;
export const MAX_CLOCK_SKEW_MS = COMMUNITY_ADVANCED_DEFAULTS.maxClockSkewSec.defaultValue * 1000;

export interface VerifiedEnvelope {
  readonly docIdHex: string;
  readonly doc: BinaryDocument;
  readonly inspected: InspectedDocument;
  readonly scope: string;
  readonly timestampMs: number;
  readonly authorPubHex: string;
}

export interface PickEventRecord {
  readonly docIdHex: string;
  readonly scope: string;
  readonly authorPubHex: string;
  readonly seq: number;
  readonly timestampMs: number;
  readonly targetHex: string;
}

export interface ParsedCmntDraft {
  readonly docIdHex: string;
  readonly parentHashHex: string | null;
  readonly authorPubHex: string;
  readonly scope: string;
  readonly title: string;
  readonly body: string;
  readonly quorumPct: number;
  readonly inactivityDays: number;
  readonly invitePolicy: InvitePolicyValue;
  readonly inviteEndorsements: number;
  readonly parentCommunityHashHex: string | null;
  readonly invtEnabled: boolean;
  readonly invtQuorumPct: number | null;
  readonly mediaServerUrl: string | null;
  readonly mediaOrphanDays: number;
  readonly advancedParamsPatch: CommunityAdvancedParamsPatch;
  readonly timestampMs: number;
  readonly seq: number;
}

export interface ConfigTimelineEntry {
  readonly draft: ParsedCmntDraft;
  readonly activatedAtMs: number;
}

export interface MutableMemberState {
  pubHex: string;
  displayName: string | null;
  displayNameTs: number;
  avatarSha256: string | null;
  avatarTs: number;
  contactEmail: string | null;
  contactPhone: string | null;
  contactTs: number;
  isFounder: boolean;
  invitedByPubHex: string | null;
  endorsedByPubHex: string | null;
  endorsedByPubHexs: string[];
  joinedAtMs: number;
  lastActivityMs: number;
  activityTimestamps: number[];
  joinSeq: number;
  joinDocIdHex: string;
  leftAtMs: number | null;
  leftSeq: number | null;
  pickCount: number;
}

/**
 * Calcula quantos apoios são necessários para atingir o quórum percentual arredondado para cima.
 */
export function computeQuorumRequired(activeCount: number, quorumPct: number): number {
  if (activeCount <= 0 || quorumPct <= 0) {
    return 0;
  }
  return Math.ceil((activeCount * quorumPct) / 100);
}

export function compareChronological(
  a: { timestampMs: number; seq?: number; docIdHex: string },
  b: { timestampMs: number; seq?: number; docIdHex: string },
): number {
  if (a.timestampMs !== b.timestampMs) {
    return a.timestampMs - b.timestampMs;
  }
  if ((a.seq ?? 0) !== (b.seq ?? 0)) {
    return (a.seq ?? 0) - (b.seq ?? 0);
  }
  return a.docIdHex.localeCompare(b.docIdHex);
}

/**
 * Desempate determinístico de Picks/Eventos do mesmo autor.
 * - `seq` maior sempre vence.
 * - Em caso de equivocação (`candidate.seq === current.seq`, dois pacotes diferentes
 *   com o mesmo seq), desempata exclusivamente pelo menor `docIdHex` lexicográfico
 *   (independente da ordem de chegada ou de timestamp forjado).
 */
export function isNewerSeqOrTime(
  candidate: { seq: number; timestampMs: number; docIdHex: string },
  current: { seq: number; timestampMs: number; docIdHex: string },
): boolean {
  if (candidate.seq !== current.seq) {
    return candidate.seq > current.seq;
  }
  return candidate.docIdHex.localeCompare(current.docIdHex) < 0;
}

/**
 * Calcula o índice inteiro da época (0, 1, 2...) a partir do timestamp do gênesis
 * e da duração `epochDays` configurada no `.cmnt` vigente.
 */
export function computeEpochIndex(
  timestampMs: number,
  genesisMs: number,
  epochDays: number,
): number {
  const epochMs = Math.max(1, epochDays) * DAY_MS;
  if (timestampMs <= genesisMs) {
    return 0;
  }
  return Math.floor((timestampMs - genesisMs) / epochMs);
}

export function getLastActivityAt(member: MutableMemberState, targetMs: number): number | null {
  if (member.joinedAtMs > targetMs) {
    return null;
  }
  if (member.leftAtMs !== null && member.leftAtMs <= targetMs) {
    return null;
  }
  const list = member.activityTimestamps;
  let lo = 0;
  let hi = list.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]! <= targetMs) {
      best = list[mid]!;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best >= 0 ? best : member.joinedAtMs;
}

export function getActiveMembersSetAt(
  membersMap: ReadonlyMap<string, MutableMemberState>,
  inactivityDays: number,
  targetMs: number,
): Set<string> {
  const active = new Set<string>();
  for (const member of membersMap.values()) {
    const lastTs = getLastActivityAt(member, targetMs);
    if (lastTs === null) {
      continue;
    }
    if (lastTs <= 0 || targetMs - lastTs <= inactivityDays * DAY_MS) {
      active.add(member.pubHex);
    }
  }
  return active;
}

export function getConfigEntryActiveAt(
  timeline: readonly ConfigTimelineEntry[],
  targetMs: number,
): ConfigTimelineEntry | null {
  for (let i = timeline.length - 1; i >= 0; i -= 1) {
    const entry = timeline[i]!;
    if (entry.activatedAtMs <= targetMs) {
      return entry;
    }
  }
  return timeline[0] ?? null;
}

export function extractProposalFields(doc: BinaryDocument, rawBody: string): ProposalFieldView[] {
  const fields: ProposalFieldView[] = [];
  let idx = 0;

  for (const block of doc.blocks) {
    switch (block.tag) {
      case Tag.FIELD_SUBTITLE:
        fields.push({ kind: 'SUBTITLE', ...readFieldSubtitleBlock(block) });
        break;
      case Tag.FIELD_SUMMARY:
        fields.push({ kind: 'SUMMARY', label: '', ...readFieldSummaryBlock(block) });
        break;
      case Tag.FIELD_TEXT:
        fields.push({ kind: 'TEXT', ...readFieldTextBlock(block) });
        break;
      case Tag.FIELD_VALUE:
        fields.push({ kind: 'VALUE', ...readFieldValueBlock(block) });
        break;
      case Tag.CURRENCY: {
        const c = readCurrencyBlock(block);
        fields.push({
          kind: 'VALUE',
          fieldId: `currency-${idx}`,
          label: c.label,
          amountCents: c.cents,
          unit: 'BRL',
        });
        break;
      }
      case Tag.FIELD_LINK:
        fields.push({ kind: 'LINK', ...readFieldLinkBlock(block) });
        break;
      case Tag.FIELD_MEDIA:
        fields.push({ kind: 'MEDIA', ...readFieldMediaBlock(block) });
        break;
      case Tag.FIELD_TABLE:
        fields.push({ kind: 'TABLE', ...readFieldTableBlock(block) });
        break;
      case Tag.FIELD_METRIC:
        fields.push({ kind: 'METRIC', ...readFieldMetricBlock(block) });
        break;
      case Tag.FIELD_CITATION:
        fields.push({ kind: 'CITATION', ...readFieldCitationBlock(block) });
        break;
      case Tag.LAW_ARTICLE: {
        const a = readLawArticleBlock(block);
        fields.push({
          kind: 'ARTICLE',
          fieldId: `article-${a.articleNum}-${idx}`,
          label: `Art. ${a.articleNum}`,
          articleNum: a.articleNum,
          text: a.text,
        });
        break;
      }
      default:
        break;
    }
    idx += 1;
  }

  if (fields.length === 0 && rawBody.length > 0) {
    fields.push({
      kind: 'TEXT',
      fieldId: 'body',
      label: 'Descrição',
      text: rawBody,
    });
  }

  return fields;
}
