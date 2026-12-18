import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { INVITE_ENDORSEMENT_SIZE, INVITE_PROOF_SIZE } from './invite.js';
import {
  COMMUNITY_ADVANCED_DEFAULTS,
  type CommunityAdvancedParamKey,
  type CommunityAdvancedParamsPatch,
  getAdvancedParamSpecById,
  getAdvancedParamSpecByKey,
} from './security-defaults.js';
import {
  ActiveMemberSnapshotRow,
  BinaryDocument,
  CitationRelation,
  CitationRelationValue,
  ConfigKind,
  ConfigKindValue,
  CosignatureEntry,
  DeliberationMode,
  DeliberationModeValue,
  DocType,
  DocUniverse,
  DraftStatus,
  DraftStatusValue,
  InvitePolicy,
  InvitePolicyValue,
  InvestmentOperation,
  InvestmentOperationValue,
  InvestmentPickAction,
  InvestmentPickActionValue,
  MEDIA_MIME_MAX_BYTES,
  MediaMimeType,
  OrgAction,
  OrgActionValue,
  StructuredCitationField,
  StructuredLinkField,
  StructuredMediaField,
  StructuredMetricField,
  StructuredSubtitleField,
  StructuredSummaryField,
  StructuredTableField,
  StructuredTextField,
  StructuredValueField,
  Tag,
  TLVBlock,
} from './types.js';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

const ACTIVE_MEMBER_ROW_SIZE = 40; // 32B pubKey + 8B lastActivityMs
const COSIGNATURE_ROW_SIZE = 96; // 32B pubKey + 64B signature
const MAX_FIELD_ID_BYTES = 32;
const MAX_FIELD_LABEL_BYTES = 120;
const MAX_SUBTITLE_LABEL_BYTES = 160;
const MAX_FIELD_TEXT_BYTES = 4000;
export const MAX_FIELD_SUMMARY_BYTES = 512;
const MAX_VALUE_UNIT_BYTES = 16;
const MIN_LINK_URL_BYTES = 8;
const MAX_LINK_URL_BYTES = 1024;
const MAX_MEDIA_MIME_BYTES = 128;
const MAX_MEDIA_ORPHAN_DAYS = 365;
const SHA256_BYTES = 32;
const MAX_TABLE_COLS = 12;
const MAX_TABLE_ROWS = 200;
const MAX_TABLE_CELL_BYTES = 500;
const MAX_TABLE_BLOCK_BYTES = 16384;
const MAX_CITATION_REF_BYTES = 512;
const MAX_CONTACT_EMAIL_BYTES = 120;
const MAX_CONTACT_PHONE_BYTES = 32;
const MAX_CURRENCY_BLOCK_BYTES = 68; // 4B valor + até 64B rótulo
const MAX_VALID_DATE_MS = 8_640_000_000_000_000;
const MAX_UINT32 = 0xffffffff;

const SINGLETON_TAGS: ReadonlySet<number> = new Set([
  Tag.SCOPE,
  Tag.PARENT_HASH,
  Tag.TIMESTAMP,
  Tag.TITLE,
  Tag.BODY,
  Tag.DEADLINE,
  Tag.AUTHOR_NAME,
  Tag.QUORUM_PCT,
  Tag.CONFIG_KIND,
  Tag.INACTIVITY_DAYS,
  Tag.INVITE_POLICY,
  Tag.PARENT_COMMUNITY_HASH,
  Tag.INVITE_PROOF,
  Tag.CATEGORY_HASH,
  Tag.DELIBERATION_MODE,
  Tag.CUTOFF_HASH,
  Tag.ACTIVE_CMNT_HASH,
  Tag.ACTIVE_MEMBERS_TABLE,
  Tag.COSIGNATURES,
  Tag.DRAFT_ID,
  Tag.DRAFT_STATUS,
  Tag.INVT_ENABLED,
  Tag.INVT_QUORUM_PCT,
  Tag.INVT_OPERATION,
  Tag.INVT_UNITS,
  Tag.INVT_INVESTOR_PUB,
  Tag.INVT_PICK_ACTION,
  Tag.MEDIA_SERVER_URL,
  Tag.MEDIA_ORPHAN_DAYS,
  Tag.KEPT_MERKLE_ROOT,
  Tag.PRUNED_MERKLE_ROOT,
  Tag.REVOKED_KEY_PUB,
  Tag.TEMPLATE_HASH,
  Tag.SUBJECT_HASH,
  Tag.INVITE_ENDORSEMENTS,
  Tag.ORG_ACTION,
  Tag.AUTHOR_AVATAR,
  Tag.CONTACT_EMAIL,
  Tag.CONTACT_PHONE,
]);

const DOC_TYPE_NAMES: Readonly<Record<number, string>> = {
  [DocType.CONFIG]: 'CONFIG',
  [DocType.PROPOSAL]: 'PROPOSAL',
  [DocType.PICK]: 'PICK',
  [DocType.COMMUNITY_PICK]: 'COMMUNITY_PICK',
  [DocType.EXECUTION]: 'EXECUTION',
  [DocType.MEMB_JOIN]: 'MEMB_JOIN',
  [DocType.MEMB_LEAVE]: 'MEMB_LEAVE',
  [DocType.SNAPSHOT]: 'SNAPSHOT',
  [DocType.CHAT_MESSAGE]: 'CHAT_MESSAGE',
  [DocType.CHAT_DRAFT]: 'CHAT_DRAFT',
  [DocType.PROPOSAL_TEMPLATE]: 'PROPOSAL_TEMPLATE',
  [DocType.INVESTMENT]: 'INVESTMENT',
  [DocType.INVESTMENT_PICK]: 'INVESTMENT_PICK',
  [DocType.MEMB_PROFILE]: 'MEMB_PROFILE',
};

function validateUtf8Range(value: Uint8Array, label: string, min: number, max: number): void {
  if (value.length < min || value.length > max) {
    throw new Error(
      `Tag ${label} inválida: tamanho de ${value.length} bytes fora do intervalo [${min}..${max}].`,
    );
  }
  try {
    textDecoder.decode(value);
  } catch {
    throw new Error(`Tag ${label} deve conter texto UTF-8 válido.`);
  }
}

function assertExactBytes(value: Uint8Array, expected: number, label: string): void {
  if (value.length !== expected) {
    throw new Error(`Tag ${label} inválida: esperado ${expected} bytes, recebido ${value.length}.`);
  }
}

/**
 * Valida os limites estritos de um bloco individual de acordo com sua TAG.
 * Tags desconhecidas são toleradas para compatibilidade futura (forward compatibility).
 */
export function validateBlock(block: TLVBlock): void {
  const { tag, value } = block;

  switch (tag) {
    case Tag.SCOPE:
      validateUtf8Range(value, 'SCOPE (1)', 3, 128);
      break;

    case Tag.PARENT_HASH:
      assertExactBytes(value, 32, 'PARENT_HASH (2)');
      break;

    case Tag.TIMESTAMP: {
      assertExactBytes(value, 8, 'TIMESTAMP (3)');
      const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
      if (view.getBigUint64(0, false) > BigInt(MAX_VALID_DATE_MS)) {
        throw new Error('Tag TIMESTAMP (3) inválida: valor excede o intervalo seguro de data.');
      }
      break;
    }

    case Tag.TITLE:
      validateUtf8Range(value, 'TITLE (10)', 5, 160);
      break;

    case Tag.BODY:
      validateUtf8Range(value, 'BODY (11)', 1, 4000);
      break;

    case Tag.CURRENCY: {
      if (value.length < 5 || value.length > MAX_CURRENCY_BLOCK_BYTES) {
        throw new Error(
          `Tag CURRENCY (12) inválida: tamanho ${value.length} fora do intervalo [5..${MAX_CURRENCY_BLOCK_BYTES}].`,
        );
      }
      try {
        textDecoder.decode(value.subarray(4));
      } catch {
        throw new Error('Tag CURRENCY (12) deve conter rótulo UTF-8 válido.');
      }
      break;
    }

    case Tag.DEADLINE:
      assertExactBytes(value, 4, 'DEADLINE (13)');
      break;

    case Tag.LAW_ARTICLE: {
      if (value.length < 3 || value.length > 2002) {
        throw new Error(
          `Tag LAW_ARTICLE (14) inválida: tamanho de ${value.length} bytes fora do intervalo [3..2002].`,
        );
      }
      const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
      if (view.getUint16(0, false) < 1) {
        throw new Error('Tag LAW_ARTICLE (14) inválida: número de artigo deve ser >= 1.');
      }
      try {
        textDecoder.decode(value.subarray(2));
      } catch {
        throw new Error('Tag LAW_ARTICLE (14) deve conter texto de artigo UTF-8 válido.');
      }
      break;
    }

    case Tag.AUTHOR_NAME:
      validateUtf8Range(value, 'AUTHOR_NAME (15)', 1, 64);
      break;

    case Tag.QUORUM_PCT: {
      assertExactBytes(value, 1, 'QUORUM_PCT (16)');
      const pct = value[0]!;
      if (pct < 1 || pct > 100) {
        throw new Error(
          `Tag QUORUM_PCT (16) inválida: percentual ${pct} fora do intervalo [1..100].`,
        );
      }
      break;
    }

    case Tag.CONFIG_KIND: {
      assertExactBytes(value, 1, 'CONFIG_KIND (17)');
      const kind = value[0]!;
      if (
        kind !== ConfigKind.COMMUNITY &&
        kind !== ConfigKind.SUBJECT &&
        kind !== ConfigKind.CATEGORY &&
        kind !== ConfigKind.TEMPLATE_CATEGORY &&
        kind !== ConfigKind.ORG_SUGGESTION &&
        kind !== ConfigKind.KEY_REVOCATION
      ) {
        throw new Error(`Tag CONFIG_KIND (17) inválida: tipo ${kind} desconhecido. Esperado 1..6.`);
      }
      break;
    }

    case Tag.INACTIVITY_DAYS:
      readUint16RangeBlock(block, 1, 3650, 'INACTIVITY_DAYS (18)');
      break;

    case Tag.INVITE_POLICY: {
      assertExactBytes(value, 1, 'INVITE_POLICY (19)');
      const policy = value[0]!;
      if (policy !== InvitePolicy.ANY_ACTIVE_MEMBER && policy !== InvitePolicy.FOUNDER_ONLY) {
        throw new Error(`Tag INVITE_POLICY (19) inválida: política ${policy} desconhecida.`);
      }
      break;
    }

    case Tag.PICK_TARGET:
      if (value.length !== 4 && value.length !== 32) {
        throw new Error(
          `Tag PICK_TARGET (20) inválida: esperado 4 bytes (índice) ou 32 bytes (hash), recebido ${value.length}.`,
        );
      }
      break;

    case Tag.PARENT_COMMUNITY_HASH:
      assertExactBytes(value, 32, 'PARENT_COMMUNITY_HASH (21)');
      break;

    case Tag.INVITE_PROOF:
      assertExactBytes(value, INVITE_PROOF_SIZE, 'INVITE_PROOF (22)');
      break;

    case Tag.CATEGORY_HASH:
      assertExactBytes(value, 32, 'CATEGORY_HASH (23)');
      break;

    case Tag.TEMPLATE_HASH:
      assertExactBytes(value, 32, 'TEMPLATE_HASH (52)');
      break;

    case Tag.SUBJECT_HASH:
      assertExactBytes(value, 32, 'SUBJECT_HASH (53)');
      break;

    case Tag.DELIBERATION_MODE:
      readDeliberationModeBlock(block);
      break;

    case Tag.FIELD_SUBTITLE:
      readFieldSubtitleBlock(block);
      break;

    case Tag.FIELD_TEXT:
      readFieldTextBlock(block);
      break;

    case Tag.FIELD_VALUE:
      readFieldValueBlock(block);
      break;

    case Tag.FIELD_LINK:
      readFieldLinkBlock(block);
      break;

    case Tag.FIELD_TABLE:
      readFieldTableBlock(block);
      break;

    case Tag.CUTOFF_HASH:
      assertExactBytes(value, 32, 'CUTOFF_HASH (30)');
      break;

    case Tag.ACTIVE_CMNT_HASH:
      assertExactBytes(value, 32, 'ACTIVE_CMNT_HASH (31)');
      break;

    case Tag.ACTIVE_MEMBERS_TABLE: {
      if (value.length === 0 || value.length % ACTIVE_MEMBER_ROW_SIZE !== 0) {
        throw new Error(
          `Tag ACTIVE_MEMBERS_TABLE (32) inválida: esperado múltiplo positivo de ${ACTIVE_MEMBER_ROW_SIZE} bytes, recebido ${value.length}.`,
        );
      }
      const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
      const count = value.length / ACTIVE_MEMBER_ROW_SIZE;
      for (let i = 0; i < count; i += 1) {
        if (view.getBigUint64(i * ACTIVE_MEMBER_ROW_SIZE + 32, false) > BigInt(MAX_VALID_DATE_MS)) {
          throw new Error(
            'Tag ACTIVE_MEMBERS_TABLE (32) inválida: timestamp de membro fora do intervalo seguro.',
          );
        }
      }
      break;
    }

    case Tag.COSIGNATURES:
      if (value.length === 0 || value.length % COSIGNATURE_ROW_SIZE !== 0) {
        throw new Error(
          `Tag COSIGNATURES (33) inválida: esperado múltiplo positivo de ${COSIGNATURE_ROW_SIZE} bytes, recebido ${value.length}.`,
        );
      }
      break;

    case Tag.DRAFT_ID:
      validateUtf8Range(value, 'DRAFT_ID (34)', 1, 64);
      break;

    case Tag.DRAFT_STATUS:
      readDraftStatusBlock(block);
      break;

    case Tag.INVITE_ENDORSEMENT:
      assertExactBytes(value, INVITE_ENDORSEMENT_SIZE, 'INVITE_ENDORSEMENT (36)');
      break;

    case Tag.INVT_ENABLED:
      readInvtEnabledBlock(block);
      break;

    case Tag.INVT_QUORUM_PCT:
      readInvtQuorumPctBlock(block);
      break;

    case Tag.INVT_OPERATION:
      readInvtOperationBlock(block);
      break;

    case Tag.INVT_UNITS:
      readInvtUnitsBlock(block);
      break;

    case Tag.INVT_INVESTOR_PUB:
      assertExactBytes(value, 32, 'INVT_INVESTOR_PUB (41)');
      break;

    case Tag.INVT_PICK_ACTION:
      readInvtPickActionBlock(block);
      break;

    case Tag.FIELD_MEDIA:
      readFieldMediaBlock(block);
      break;

    case Tag.MEDIA_SERVER_URL:
      readMediaServerUrlBlock(block);
      break;

    case Tag.MEDIA_ORPHAN_DAYS:
      readMediaOrphanDaysBlock(block);
      break;

    case Tag.ADVANCED_PARAM:
      readAdvancedParamBlock(block);
      break;

    case Tag.KEPT_MERKLE_ROOT:
      assertExactBytes(value, SHA256_BYTES, 'KEPT_MERKLE_ROOT (48)');
      break;

    case Tag.PRUNED_MERKLE_ROOT:
      assertExactBytes(value, SHA256_BYTES, 'PRUNED_MERKLE_ROOT (49)');
      break;

    case Tag.REVOKED_KEY_PUB:
      assertExactBytes(value, 32, 'REVOKED_KEY_PUB (50)');
      break;

    case Tag.RECOMMENDED_RELAY:
      validateUtf8Range(value, 'RECOMMENDED_RELAY (51)', 6, 256);
      break;

    case Tag.FIELD_METRIC:
      readFieldMetricBlock(block);
      break;

    case Tag.FIELD_CITATION:
      readFieldCitationBlock(block);
      break;

    case Tag.INVITE_ENDORSEMENTS:
      readInviteEndorsementsBlock(block);
      break;

    case Tag.ORG_ACTION:
      readOrgActionBlock(block);
      break;

    case Tag.FIELD_SUMMARY:
      readFieldSummaryBlock(block);
      break;

    case Tag.AUTHOR_AVATAR:
      assertExactBytes(value, SHA256_BYTES, 'AUTHOR_AVATAR (59)');
      break;

    case Tag.CONTACT_EMAIL:
      readContactEmailBlock(block);
      break;

    case Tag.CONTACT_PHONE:
      readContactPhoneBlock(block);
      break;

    default:
      break;
  }
}

function assertPositiveSeq(docType: number, seq: number): void {
  if (!Number.isInteger(seq) || seq < 1 || seq > MAX_UINT32) {
    throw new Error(
      `Documento de tipo ${docType} deve ter seq inteiro em [1..${MAX_UINT32}]. Recebido: ${seq}.`,
    );
  }
}

function assertHasTag(blocks: readonly TLVBlock[], tag: number, msg: string): void {
  if (!blocks.some((b) => b.tag === tag)) {
    throw new Error(msg);
  }
}

/**
 * Valida a coerência estrutural dos blocos em relação ao docType e seq.
 */
export function validateDocumentStructure(
  docType: number,
  seq: number,
  blocks: readonly TLVBlock[],
): void {
  const seenSingletonTags = new Set<number>();
  for (const block of blocks) {
    if (SINGLETON_TAGS.has(block.tag)) {
      if (seenSingletonTags.has(block.tag)) {
        throw new Error(`Documento inválido: tag singleton ${block.tag} duplicada na fita TLV.`);
      }
      seenSingletonTags.add(block.tag);
    }
    validateBlock(block);
  }

  switch (docType) {
    case DocType.CONFIG: {
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento CONFIG (0) requer a tag SCOPE (1).');
      assertHasTag(blocks, Tag.TITLE, 'Documento CONFIG (0) requer a tag TITLE (10).');
      const kindBlock = blocks.find((b) => b.tag === Tag.CONFIG_KIND);
      if (kindBlock && readConfigKindBlock(kindBlock) === ConfigKind.ORG_SUGGESTION) {
        assertHasTag(
          blocks,
          Tag.ORG_ACTION,
          'Documento ORG_SUGGESTION (5) requer a tag ORG_ACTION (57).',
        );
        const action = readOrgActionBlock(blocks.find((b) => b.tag === Tag.ORG_ACTION)!);
        if (action === OrgAction.MOVE_SUBJECT) {
          assertHasTag(
            blocks,
            Tag.SUBJECT_HASH,
            'ORG_SUGGESTION (MOVE_SUBJECT) requer a tag SUBJECT_HASH (53).',
          );
        } else {
          assertHasTag(
            blocks,
            Tag.PARENT_HASH,
            'ORG_SUGGESTION para categoria requer a tag PARENT_HASH (2) com o ID alvo.',
          );
          if (action === OrgAction.ABSORB_CATEGORY) {
            assertHasTag(
              blocks,
              Tag.CATEGORY_HASH,
              'ORG_SUGGESTION (ABSORB_CATEGORY) requer a tag CATEGORY_HASH (23) de destino.',
            );
          }
        }
      }
      break;
    }

    case DocType.PROPOSAL:
      if (seq !== 1) {
        throw new Error(`Documento PROPOSTA (1) deve ter seq = 1. Recebido: ${seq}.`);
      }
      assertHasTag(blocks, Tag.SCOPE, 'Documento PROPOSTA (1) requer a tag SCOPE (1).');
      assertHasTag(blocks, Tag.TITLE, 'Documento PROPOSTA (1) requer a tag TITLE (10).');
      break;

    case DocType.PROPOSAL_TEMPLATE:
      if (seq !== 1) {
        throw new Error(`Documento PROPOSAL_TEMPLATE (10) deve ter seq = 1. Recebido: ${seq}.`);
      }
      assertHasTag(blocks, Tag.SCOPE, 'Documento PROPOSAL_TEMPLATE (10) requer a tag SCOPE (1).');
      assertHasTag(blocks, Tag.TITLE, 'Documento PROPOSAL_TEMPLATE (10) requer a tag TITLE (10).');
      break;

    case DocType.PICK: {
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento PICK (2) requer a tag SCOPE (1).');
      const targets = blocks.filter((b) => b.tag === Tag.PICK_TARGET);
      if (targets.length !== 1) {
        throw new Error(
          `Documento PICK (2) deve conter exatamente 1 tag PICK_TARGET (20). Encontrados: ${targets.length}.`,
        );
      }
      break;
    }

    case DocType.COMMUNITY_PICK: {
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento COMMUNITY_PICK (3) requer a tag SCOPE (1).');
      const targets = blocks.filter((b) => b.tag === Tag.PICK_TARGET);
      if (targets.length !== 1 || targets[0]!.value.length !== 32) {
        throw new Error(
          'Documento COMMUNITY_PICK (3) deve conter exatamente 1 tag PICK_TARGET (20) de 32 bytes.',
        );
      }
      break;
    }

    case DocType.EXECUTION:
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento EXECUTION (4) requer a tag SCOPE (1).');
      break;

    case DocType.MEMB_JOIN:
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento MEMB_JOIN (5) requer a tag SCOPE (1).');
      assertHasTag(
        blocks,
        Tag.INVITE_PROOF,
        'Documento MEMB_JOIN (5) requer a tag INVITE_PROOF (22).',
      );
      break;

    case DocType.MEMB_LEAVE:
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento MEMB_LEAVE (6) requer a tag SCOPE (1).');
      break;

    case DocType.MEMB_PROFILE:
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento MEMB_PROFILE (13) requer a tag SCOPE (1).');
      break;

    case DocType.SNAPSHOT: {
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento SNAPSHOT (7) requer a tag SCOPE (1).');
      assertHasTag(
        blocks,
        Tag.CUTOFF_HASH,
        'Documento SNAPSHOT (7) requer a tag CUTOFF_HASH (30).',
      );
      assertHasTag(
        blocks,
        Tag.ACTIVE_CMNT_HASH,
        'Documento SNAPSHOT (7) requer a tag ACTIVE_CMNT_HASH (31).',
      );
      assertHasTag(
        blocks,
        Tag.ACTIVE_MEMBERS_TABLE,
        'Documento SNAPSHOT (7) requer a tag ACTIVE_MEMBERS_TABLE (32).',
      );
      const keptRoots = blocks.filter((b) => b.tag === Tag.KEPT_MERKLE_ROOT);
      if (keptRoots.length > 1 || (keptRoots[0] && keptRoots[0].value.length !== 32)) {
        throw new Error(
          'Documento SNAPSHOT (7) aceita no máximo 1 tag KEPT_MERKLE_ROOT (48) de 32 bytes.',
        );
      }
      const prunedRoots = blocks.filter((b) => b.tag === Tag.PRUNED_MERKLE_ROOT);
      if (prunedRoots.length > 1 || (prunedRoots[0] && prunedRoots[0].value.length !== 32)) {
        throw new Error(
          'Documento SNAPSHOT (7) aceita no máximo 1 tag PRUNED_MERKLE_ROOT (49) de 32 bytes.',
        );
      }
      break;
    }

    case DocType.CHAT_MESSAGE:
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento CHAT_MESSAGE (8) requer a tag SCOPE (1).');
      assertHasTag(blocks, Tag.BODY, 'Documento CHAT_MESSAGE (8) requer a tag BODY (11).');
      assertHasTag(blocks, Tag.TIMESTAMP, 'Documento CHAT_MESSAGE (8) requer a tag TIMESTAMP (3).');
      break;

    case DocType.CHAT_DRAFT: {
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento CHAT_DRAFT (9) requer a tag SCOPE (1).');
      assertHasTag(blocks, Tag.DRAFT_ID, 'Documento CHAT_DRAFT (9) requer a tag DRAFT_ID (34).');
      assertHasTag(
        blocks,
        Tag.DRAFT_STATUS,
        'Documento CHAT_DRAFT (9) requer a tag DRAFT_STATUS (35).',
      );
      assertHasTag(blocks, Tag.TIMESTAMP, 'Documento CHAT_DRAFT (9) requer a tag TIMESTAMP (3).');
      const statusBlock = blocks.find((b) => b.tag === Tag.DRAFT_STATUS);
      if (statusBlock && readDraftStatusBlock(statusBlock) === DraftStatus.ACTIVE) {
        assertHasTag(blocks, Tag.TITLE, 'Documento CHAT_DRAFT (9) ativo requer a tag TITLE (10).');
      }
      break;
    }

    case DocType.INVESTMENT:
      if (seq !== 1) {
        throw new Error(`Documento INVESTMENT (11) deve ter seq = 1. Recebido: ${seq}.`);
      }
      assertHasTag(blocks, Tag.SCOPE, 'Documento INVESTMENT (11) requer a tag SCOPE (1).');
      assertHasTag(blocks, Tag.TITLE, 'Documento INVESTMENT (11) requer a tag TITLE (10).');
      assertHasTag(blocks, Tag.TIMESTAMP, 'Documento INVESTMENT (11) requer a tag TIMESTAMP (3).');
      assertHasTag(
        blocks,
        Tag.INVT_OPERATION,
        'Documento INVESTMENT (11) requer a tag INVT_OPERATION (39).',
      );
      assertHasTag(
        blocks,
        Tag.INVT_UNITS,
        'Documento INVESTMENT (11) requer a tag INVT_UNITS (40).',
      );
      break;

    case DocType.INVESTMENT_PICK: {
      assertPositiveSeq(docType, seq);
      assertHasTag(blocks, Tag.SCOPE, 'Documento INVESTMENT_PICK (12) requer a tag SCOPE (1).');
      assertHasTag(
        blocks,
        Tag.TIMESTAMP,
        'Documento INVESTMENT_PICK (12) requer a tag TIMESTAMP (3).',
      );
      const targets = blocks.filter((b) => b.tag === Tag.PICK_TARGET);
      if (targets.length !== 1 || targets[0]!.value.length !== 32) {
        throw new Error(
          'Documento INVESTMENT_PICK (12) deve conter exatamente 1 tag PICK_TARGET (20) de 32 bytes.',
        );
      }
      break;
    }

    default:
      throw new Error(`Tipo de documento desconhecido: ${docType}. Esperado 0..13.`);
  }
}

/**
 * Classifica um documento verificado em um dos universos lógicos (.cmnt, .memb, .stze, .snap, .chat, .invt).
 */
export function getDocumentUniverse(doc: BinaryDocument): DocUniverse {
  switch (doc.docType) {
    case DocType.CONFIG: {
      const kindBlock = doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
      const kind = kindBlock ? readConfigKindBlock(kindBlock) : ConfigKind.COMMUNITY;
      if (
        kind === ConfigKind.SUBJECT ||
        kind === ConfigKind.CATEGORY ||
        kind === ConfigKind.TEMPLATE_CATEGORY ||
        kind === ConfigKind.ORG_SUGGESTION
      ) {
        return 'stze';
      }
      return 'cmnt';
    }
    case DocType.MEMB_JOIN:
    case DocType.MEMB_LEAVE:
    case DocType.MEMB_PROFILE:
    case DocType.PICK:
    case DocType.COMMUNITY_PICK:
    case DocType.INVESTMENT_PICK:
      return 'memb';
    case DocType.SNAPSHOT:
      return 'snap';
    case DocType.CHAT_MESSAGE:
    case DocType.CHAT_DRAFT:
      return 'chat';
    case DocType.INVESTMENT:
      return 'invt';
    case DocType.PROPOSAL:
    case DocType.EXECUTION:
    case DocType.PROPOSAL_TEMPLATE:
    default:
      return 'stze';
  }
}

/**
 * Retorna o nome legível de um docType numérico.
 */
export function getDocTypeName(docType: number): string {
  return DOC_TYPE_NAMES[docType] ?? `UNKNOWN(${docType})`;
}

// -------------------------------------------------------------
// Helpers utilitários para criar blocos padronizados
// -------------------------------------------------------------

export function createScopeBlock(scope: string): TLVBlock {
  return { tag: Tag.SCOPE, value: textEncoder.encode(scope) };
}

export function createParentHashBlock(hash: Uint8Array): TLVBlock {
  if (hash.length !== 32) {
    throw new Error(`Parent hash deve ter exatamente 32 bytes. Recebido: ${hash.length}.`);
  }
  return { tag: Tag.PARENT_HASH, value: new Uint8Array(hash) };
}

export function createTimestampBlock(timestampMs: number): TLVBlock {
  if (!Number.isSafeInteger(timestampMs) || timestampMs < 0) {
    throw new Error(`Timestamp inválido: ${timestampMs}.`);
  }
  const value = new Uint8Array(8);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  view.setBigUint64(0, BigInt(timestampMs), false);
  return { tag: Tag.TIMESTAMP, value };
}

export function createTitleBlock(title: string): TLVBlock {
  return { tag: Tag.TITLE, value: textEncoder.encode(title) };
}

export function createBodyBlock(body: string): TLVBlock {
  return { tag: Tag.BODY, value: textEncoder.encode(body) };
}

export function createCurrencyBlock(cents: number, label: string): TLVBlock {
  if (cents < 0 || !Number.isInteger(cents) || cents > 0xffffffff) {
    throw new Error(`Valor em centavos inválido: ${cents}.`);
  }
  const labelBytes = textEncoder.encode(label);
  const value = new Uint8Array(4 + labelBytes.length);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  view.setUint32(0, cents, false);
  value.set(labelBytes, 4);
  return { tag: Tag.CURRENCY, value };
}

export function createDeadlineBlock(deadlineUnixSeconds: number): TLVBlock {
  if (
    deadlineUnixSeconds < 0 ||
    !Number.isInteger(deadlineUnixSeconds) ||
    deadlineUnixSeconds > 0xffffffff
  ) {
    throw new Error(`Deadline inválido: ${deadlineUnixSeconds}.`);
  }
  const value = new Uint8Array(4);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  view.setUint32(0, deadlineUnixSeconds, false);
  return { tag: Tag.DEADLINE, value };
}

export function createLawArticleBlock(articleNum: number, text: string): TLVBlock {
  if (articleNum < 1 || articleNum > 0xffff || !Number.isInteger(articleNum)) {
    throw new Error(`Número de artigo inválido: ${articleNum}.`);
  }
  const textBytes = textEncoder.encode(text);
  const value = new Uint8Array(2 + textBytes.length);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  view.setUint16(0, articleNum, false);
  value.set(textBytes, 2);
  return { tag: Tag.LAW_ARTICLE, value };
}

export function createAuthorNameBlock(name: string): TLVBlock {
  return { tag: Tag.AUTHOR_NAME, value: textEncoder.encode(name) };
}

function validateContactEmailText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > MAX_CONTACT_EMAIL_BYTES) {
    throw new Error(
      `CONTACT_EMAIL (60) inválido: esperado entre 3 e ${MAX_CONTACT_EMAIL_BYTES} caracteres.`,
    );
  }
  if (/[\s<>'"`\\]/.test(trimmed) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    throw new Error('CONTACT_EMAIL (60) inválido: formato de e-mail não permitido.');
  }
  return trimmed;
}

function validateContactPhoneText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > MAX_CONTACT_PHONE_BYTES) {
    throw new Error(
      `CONTACT_PHONE (61) inválido: esperado entre 3 e ${MAX_CONTACT_PHONE_BYTES} caracteres.`,
    );
  }
  if (!/^[+\d()\s.-]+$/.test(trimmed) || !/\d{3,}/.test(trimmed)) {
    throw new Error('CONTACT_PHONE (61) inválido: use apenas dígitos, espaços ou + - ( ) .');
  }
  return trimmed;
}

export function createAuthorAvatarBlock(sha256Hex: string): TLVBlock {
  const cleanSha = sha256Hex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanSha)) {
    throw new Error('AUTHOR_AVATAR (59) inválido: sha256 deve conter 64 hex chars.');
  }
  return { tag: Tag.AUTHOR_AVATAR, value: hexToBytes(cleanSha) };
}

export function readAuthorAvatarBlock(block: TLVBlock): string {
  if (block.tag !== Tag.AUTHOR_AVATAR) {
    throw new Error(`Esperada tag AUTHOR_AVATAR (59), recebida ${block.tag}.`);
  }
  assertExactBytes(block.value, SHA256_BYTES, 'AUTHOR_AVATAR (59)');
  return bytesToHex(block.value);
}

export function createContactEmailBlock(email: string): TLVBlock {
  const clean = validateContactEmailText(email);
  const encoded = textEncoder.encode(clean);
  validateUtf8Range(encoded, 'CONTACT_EMAIL (60)', 3, MAX_CONTACT_EMAIL_BYTES);
  return { tag: Tag.CONTACT_EMAIL, value: encoded };
}

export function readContactEmailBlock(block: TLVBlock): string {
  if (block.tag !== Tag.CONTACT_EMAIL) {
    throw new Error(`Esperada tag CONTACT_EMAIL (60), recebida ${block.tag}.`);
  }
  validateUtf8Range(block.value, 'CONTACT_EMAIL (60)', 3, MAX_CONTACT_EMAIL_BYTES);
  return validateContactEmailText(textDecoder.decode(block.value));
}

export function createContactPhoneBlock(phone: string): TLVBlock {
  const clean = validateContactPhoneText(phone);
  const encoded = textEncoder.encode(clean);
  validateUtf8Range(encoded, 'CONTACT_PHONE (61)', 3, MAX_CONTACT_PHONE_BYTES);
  return { tag: Tag.CONTACT_PHONE, value: encoded };
}

export function readContactPhoneBlock(block: TLVBlock): string {
  if (block.tag !== Tag.CONTACT_PHONE) {
    throw new Error(`Esperada tag CONTACT_PHONE (61), recebida ${block.tag}.`);
  }
  validateUtf8Range(block.value, 'CONTACT_PHONE (61)', 3, MAX_CONTACT_PHONE_BYTES);
  return validateContactPhoneText(textDecoder.decode(block.value));
}

export function createQuorumPctBlock(pct: number): TLVBlock {
  if (pct < 1 || pct > 100 || !Number.isInteger(pct)) {
    throw new Error(`Percentual de quórum inválido: ${pct}. Esperado inteiro entre 1 e 100.`);
  }
  return { tag: Tag.QUORUM_PCT, value: new Uint8Array([pct]) };
}

export function createConfigKindBlock(kind: ConfigKindValue): TLVBlock {
  if (
    kind !== ConfigKind.COMMUNITY &&
    kind !== ConfigKind.SUBJECT &&
    kind !== ConfigKind.CATEGORY &&
    kind !== ConfigKind.TEMPLATE_CATEGORY &&
    kind !== ConfigKind.ORG_SUGGESTION &&
    kind !== ConfigKind.KEY_REVOCATION
  ) {
    throw new Error(`Tipo de configuração inválido: ${String(kind)}. Esperado 1..6.`);
  }
  return { tag: Tag.CONFIG_KIND, value: new Uint8Array([kind]) };
}

/** Cria bloco TLV indicando a ação organizacional de uma `ORG_SUGGESTION (5)`. */
export function createOrgActionBlock(action: OrgActionValue): TLVBlock {
  if (
    action !== OrgAction.MOVE_SUBJECT &&
    action !== OrgAction.REPARENT_CATEGORY &&
    action !== OrgAction.RENAME_CATEGORY &&
    action !== OrgAction.ABSORB_CATEGORY
  ) {
    throw new Error(`Ação organizacional inválida: ${String(action)}. Esperado 1..4.`);
  }
  return { tag: Tag.ORG_ACTION, value: new Uint8Array([action]) };
}

function createFixedHashBlock(tag: number, hash: Uint8Array, label: string): TLVBlock {
  if (hash.length !== 32) {
    throw new Error(`${label} deve ter 32 bytes. Recebido: ${hash.length}.`);
  }
  return { tag, value: new Uint8Array(hash) };
}

function readFixedHashBlock(block: TLVBlock, label: string): Uint8Array {
  assertExactBytes(block.value, 32, label);
  return new Uint8Array(block.value);
}

export function createCategoryHashBlock(hash: Uint8Array): TLVBlock {
  return createFixedHashBlock(Tag.CATEGORY_HASH, hash, 'CATEGORY_HASH (23)');
}

/** Cria bloco TLV opcional associando um modelo (`PROPOSAL_TEMPLATE`) sugerido a um Assunto. */
export function createTemplateHashBlock(hash: Uint8Array): TLVBlock {
  return createFixedHashBlock(Tag.TEMPLATE_HASH, hash, 'TEMPLATE_HASH (52)');
}

/** Lê os 32 bytes da tag opcional `TEMPLATE_HASH (52)`. */
export function readTemplateHashBlock(block: TLVBlock): Uint8Array {
  return readFixedHashBlock(block, 'TEMPLATE_HASH (52)');
}

/** Cria bloco TLV opcional vinculando um `PROPOSAL_TEMPLATE` ao Assunto de origem. */
export function createSubjectHashBlock(hash: Uint8Array): TLVBlock {
  return createFixedHashBlock(Tag.SUBJECT_HASH, hash, 'SUBJECT_HASH (53)');
}

/** Lê os 32 bytes da tag opcional `SUBJECT_HASH (53)`. */
export function readSubjectHashBlock(block: TLVBlock): Uint8Array {
  return readFixedHashBlock(block, 'SUBJECT_HASH (53)');
}

function createUint16RangeBlock(
  tag: number,
  val: number,
  min: number,
  max: number,
  label: string,
): TLVBlock {
  if (!Number.isInteger(val) || val < min || val > max) {
    throw new Error(`${label} inválido: ${val}. Esperado inteiro em [${min}..${max}].`);
  }
  const value = new Uint8Array(2);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  view.setUint16(0, val, false);
  return { tag, value };
}

function readUint16RangeBlock(block: TLVBlock, min: number, max: number, label: string): number {
  assertExactBytes(block.value, 2, label);
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  const val = view.getUint16(0, false);
  if (val < min || val > max) {
    throw new Error(`Bloco ${label} corrompido: valor ${val} fora do intervalo [${min}..${max}].`);
  }
  return val;
}

export function createInactivityDaysBlock(days: number): TLVBlock {
  return createUint16RangeBlock(Tag.INACTIVITY_DAYS, days, 1, 3650, 'INACTIVITY_DAYS');
}

export function createInvitePolicyBlock(policy: InvitePolicyValue): TLVBlock {
  if (policy !== InvitePolicy.ANY_ACTIVE_MEMBER && policy !== InvitePolicy.FOUNDER_ONLY) {
    throw new Error(`INVITE_POLICY inválida: ${String(policy)}.`);
  }
  return { tag: Tag.INVITE_POLICY, value: new Uint8Array([policy]) };
}

/**
 * Cria o bloco `Tag.INVITE_ENDORSEMENTS (56)` com a quantidade de endossos exigida por convite (Uint32BE >= 0, sem teto).
 */
export function createInviteEndorsementsBlock(count: number): TLVBlock {
  if (!Number.isInteger(count) || count < 0 || count > 0xffffffff) {
    throw new Error(
      `INVITE_ENDORSEMENTS (56) inválido: esperado inteiro >= 0 (até ${0xffffffff}). Recebido: ${count}.`,
    );
  }
  const value = new Uint8Array(4);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  view.setUint32(0, count, false);
  return { tag: Tag.INVITE_ENDORSEMENTS, value };
}

/**
 * Lê e valida a quantidade de endossos exigida por convite em `Tag.INVITE_ENDORSEMENTS (56)`.
 */
export function readInviteEndorsementsBlock(block: TLVBlock): number {
  assertExactBytes(block.value, 4, 'INVITE_ENDORSEMENTS (56)');
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  return view.getUint32(0, false);
}

export function createPickTargetBlock(target: number | Uint8Array): TLVBlock {
  if (typeof target === 'number') {
    if (target < 0 || !Number.isInteger(target) || target > 0xffffffff) {
      throw new Error(`Target numérico inválido: ${target}.`);
    }
    const value = new Uint8Array(4);
    const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
    view.setUint32(0, target, false);
    return { tag: Tag.PICK_TARGET, value };
  }
  if (target.length !== 32) {
    throw new Error(`Target em hash deve ter 32 bytes. Recebido: ${target.length}.`);
  }
  return { tag: Tag.PICK_TARGET, value: new Uint8Array(target) };
}

export function createParentCommunityHashBlock(hash: Uint8Array): TLVBlock {
  if (hash.length !== 32) {
    throw new Error(`PARENT_COMMUNITY_HASH deve ter 32 bytes. Recebido: ${hash.length}.`);
  }
  return { tag: Tag.PARENT_COMMUNITY_HASH, value: new Uint8Array(hash) };
}

export function createInviteProofBlock(proofBytes: Uint8Array): TLVBlock {
  if (proofBytes.length !== INVITE_PROOF_SIZE) {
    throw new Error(
      `INVITE_PROOF deve ter ${INVITE_PROOF_SIZE} bytes. Recebido: ${proofBytes.length}.`,
    );
  }
  return { tag: Tag.INVITE_PROOF, value: new Uint8Array(proofBytes) };
}

export function createInviteEndorsementBlock(endorsementBytes: Uint8Array): TLVBlock {
  if (endorsementBytes.length !== INVITE_ENDORSEMENT_SIZE) {
    throw new Error(
      `INVITE_ENDORSEMENT deve ter ${INVITE_ENDORSEMENT_SIZE} bytes. Recebido: ${endorsementBytes.length}.`,
    );
  }
  return { tag: Tag.INVITE_ENDORSEMENT, value: new Uint8Array(endorsementBytes) };
}

export function readInviteEndorsementBlock(block: TLVBlock): Uint8Array {
  assertExactBytes(block.value, INVITE_ENDORSEMENT_SIZE, 'INVITE_ENDORSEMENT (36)');
  return block.value.slice();
}

export function createCutoffHashBlock(hash: Uint8Array): TLVBlock {
  if (hash.length !== 32) {
    throw new Error(`CUTOFF_HASH deve ter 32 bytes. Recebido: ${hash.length}.`);
  }
  return { tag: Tag.CUTOFF_HASH, value: new Uint8Array(hash) };
}

export function createActiveCmntHashBlock(hash: Uint8Array): TLVBlock {
  if (hash.length !== 32) {
    throw new Error(`ACTIVE_CMNT_HASH deve ter 32 bytes. Recebido: ${hash.length}.`);
  }
  return { tag: Tag.ACTIVE_CMNT_HASH, value: new Uint8Array(hash) };
}

export function createKeptMerkleRootBlock(hash: Uint8Array): TLVBlock {
  if (hash.length !== 32) {
    throw new Error(`KEPT_MERKLE_ROOT (48) deve ter 32 bytes. Recebido: ${hash.length}.`);
  }
  return { tag: Tag.KEPT_MERKLE_ROOT, value: new Uint8Array(hash) };
}

export function readKeptMerkleRootBlock(block: TLVBlock): Uint8Array {
  assertExactBytes(block.value, 32, 'KEPT_MERKLE_ROOT (48)');
  return block.value.slice();
}

export function createPrunedMerkleRootBlock(hash: Uint8Array): TLVBlock {
  if (hash.length !== 32) {
    throw new Error(`PRUNED_MERKLE_ROOT (49) deve ter 32 bytes. Recebido: ${hash.length}.`);
  }
  return { tag: Tag.PRUNED_MERKLE_ROOT, value: new Uint8Array(hash) };
}

export function readPrunedMerkleRootBlock(block: TLVBlock): Uint8Array {
  assertExactBytes(block.value, 32, 'PRUNED_MERKLE_ROOT (49)');
  return block.value.slice();
}

export function createActiveMembersTableBlock(rows: readonly ActiveMemberSnapshotRow[]): TLVBlock {
  if (rows.length === 0) {
    throw new Error('ACTIVE_MEMBERS_TABLE exige ao menos 1 membro ativo.');
  }
  const value = new Uint8Array(rows.length * ACTIVE_MEMBER_ROW_SIZE);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.pubKey.length !== 32) {
      throw new Error(`pubKey da linha ${i} deve ter 32 bytes.`);
    }
    if (!Number.isSafeInteger(row.lastActivityMs) || row.lastActivityMs < 0) {
      throw new Error(`lastActivityMs inválido na linha ${i}.`);
    }
    const offset = i * ACTIVE_MEMBER_ROW_SIZE;
    value.set(row.pubKey, offset);
    view.setBigUint64(offset + 32, BigInt(row.lastActivityMs), false);
  }
  return { tag: Tag.ACTIVE_MEMBERS_TABLE, value };
}

export function createCosignaturesBlock(entries: readonly CosignatureEntry[]): TLVBlock {
  if (entries.length === 0) {
    throw new Error('COSIGNATURES exige ao menos 1 assinatura.');
  }
  const value = new Uint8Array(entries.length * COSIGNATURE_ROW_SIZE);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    if (entry.pubKey.length !== 32 || entry.signature.length !== 64) {
      throw new Error(`Co-assinatura ${i} inválida: esperado 32B pubKey + 64B signature.`);
    }
    const offset = i * COSIGNATURE_ROW_SIZE;
    value.set(entry.pubKey, offset);
    value.set(entry.signature, offset + 32);
  }
  return { tag: Tag.COSIGNATURES, value };
}

function decodeStrictUtf8(bytes: Uint8Array, label: string): string {
  try {
    return textDecoder.decode(bytes);
  } catch {
    throw new Error(`Tag ${label} deve conter texto UTF-8 válido.`);
  }
}

function encodeFieldHeader(
  fieldId: string,
  label: string,
  minLabelBytes: number,
  maxLabelBytes: number,
  tagLabel: string,
): Uint8Array {
  const idBytes = textEncoder.encode(fieldId.trim());
  if (idBytes.length < 1 || idBytes.length > MAX_FIELD_ID_BYTES) {
    throw new Error(
      `Tag ${tagLabel} inválida: fieldId deve ter entre 1 e ${MAX_FIELD_ID_BYTES} bytes.`,
    );
  }
  const labelBytes = textEncoder.encode(label.trim());
  if (labelBytes.length < minLabelBytes || labelBytes.length > maxLabelBytes) {
    throw new Error(
      `Tag ${tagLabel} inválida: rótulo deve ter entre ${minLabelBytes} e ${maxLabelBytes} bytes.`,
    );
  }
  const header = new Uint8Array(2 + idBytes.length + labelBytes.length);
  header[0] = idBytes.length;
  header.set(idBytes, 1);
  header[1 + idBytes.length] = labelBytes.length;
  header.set(labelBytes, 2 + idBytes.length);
  return header;
}

function decodeFieldHeader(
  value: Uint8Array,
  tagLabel: string,
  minLabelBytes: number,
  maxLabelBytes: number,
): { fieldId: string; label: string; payloadOffset: number } {
  if (value.length < 3) {
    throw new Error(`Tag ${tagLabel} corrompida: cabeçalho de campo truncado.`);
  }
  const idLen = value[0]!;
  if (idLen < 1 || idLen > MAX_FIELD_ID_BYTES || 2 + idLen > value.length) {
    throw new Error(`Tag ${tagLabel} inválida: tamanho de fieldId (${idLen}) fora do intervalo.`);
  }
  const fieldId = decodeStrictUtf8(value.subarray(1, 1 + idLen), tagLabel);
  const labelLenOffset = 1 + idLen;
  const labelLen = value[labelLenOffset]!;
  if (
    labelLen < minLabelBytes ||
    labelLen > maxLabelBytes ||
    labelLenOffset + 1 + labelLen > value.length
  ) {
    throw new Error(
      `Tag ${tagLabel} inválida: tamanho de rótulo (${labelLen}) fora de [${minLabelBytes}..${maxLabelBytes}].`,
    );
  }
  const labelStart = labelLenOffset + 1;
  const label = decodeStrictUtf8(value.subarray(labelStart, labelStart + labelLen), tagLabel);
  return {
    fieldId,
    label,
    payloadOffset: labelStart + labelLen,
  };
}

function assertValidHttpUrl(url: string, label: string): void {
  if (!url.startsWith('https://') && !url.startsWith('http://')) {
    throw new Error(`URL do bloco ${label} deve iniciar com http:// ou https://.`);
  }
  for (let i = 0; i < url.length; i += 1) {
    const code = url.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || /\s/.test(url[i] ?? '')) {
      throw new Error(`URL do bloco ${label} não pode conter espaços ou caracteres de controle.`);
    }
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`URL do bloco ${label} malformada.`);
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.hostname.length === 0
  ) {
    throw new Error(`URL do bloco ${label} deve possuir host válido.`);
  }
}

function encodeHttpUrlBytes(url: string, label: string): Uint8Array {
  const cleanUrl = url.trim();
  assertValidHttpUrl(cleanUrl, label);
  const urlBytes = textEncoder.encode(cleanUrl);
  if (urlBytes.length < MIN_LINK_URL_BYTES || urlBytes.length > MAX_LINK_URL_BYTES) {
    throw new Error(
      `${label} inválido: URL com ${urlBytes.length} bytes fora de [${MIN_LINK_URL_BYTES}..${MAX_LINK_URL_BYTES}].`,
    );
  }
  return urlBytes;
}

function decodeHttpUrlBytes(urlBytes: Uint8Array, label: string): string {
  if (urlBytes.length < MIN_LINK_URL_BYTES || urlBytes.length > MAX_LINK_URL_BYTES) {
    throw new Error(
      `Bloco ${label} inválido: URL com ${urlBytes.length} bytes fora de [${MIN_LINK_URL_BYTES}..${MAX_LINK_URL_BYTES}].`,
    );
  }
  const url = decodeStrictUtf8(urlBytes, label);
  assertValidHttpUrl(url, label);
  return url;
}

function isAllowedMediaMime(mime: string): mime is MediaMimeType {
  return Object.prototype.hasOwnProperty.call(MEDIA_MIME_MAX_BYTES, mime);
}

export function createDeliberationModeBlock(mode: DeliberationModeValue): TLVBlock {
  if (mode !== DeliberationMode.QUORUM && mode !== DeliberationMode.OPEN) {
    throw new Error(`DELIBERATION_MODE inválido: ${String(mode)}.`);
  }
  return { tag: Tag.DELIBERATION_MODE, value: new Uint8Array([mode]) };
}

export function createFieldSubtitleBlock(field: StructuredSubtitleField): TLVBlock {
  const value = encodeFieldHeader(
    field.fieldId,
    field.label,
    1,
    MAX_SUBTITLE_LABEL_BYTES,
    'FIELD_SUBTITLE (25)',
  );
  return { tag: Tag.FIELD_SUBTITLE, value };
}

export function createFieldTextBlock(field: StructuredTextField): TLVBlock {
  const header = encodeFieldHeader(
    field.fieldId,
    field.label,
    0,
    MAX_FIELD_LABEL_BYTES,
    'FIELD_TEXT (26)',
  );
  const textBytes = textEncoder.encode(field.text);
  if (textBytes.length < 1 || textBytes.length > MAX_FIELD_TEXT_BYTES) {
    throw new Error(
      `FIELD_TEXT (26) inválido: texto com ${textBytes.length} bytes fora de [1..${MAX_FIELD_TEXT_BYTES}].`,
    );
  }
  const value = new Uint8Array(header.length + textBytes.length);
  value.set(header, 0);
  value.set(textBytes, header.length);
  return { tag: Tag.FIELD_TEXT, value };
}

export function createFieldSummaryBlock(field: StructuredSummaryField): TLVBlock {
  const header = encodeFieldHeader(field.fieldId, '', 0, 0, 'FIELD_SUMMARY (58)');
  const textBytes = textEncoder.encode(field.text);
  if (textBytes.length < 1 || textBytes.length > MAX_FIELD_SUMMARY_BYTES) {
    throw new Error(
      `FIELD_SUMMARY (58) inválido: resumo com ${textBytes.length} bytes fora de [1..${MAX_FIELD_SUMMARY_BYTES}].`,
    );
  }
  const value = new Uint8Array(header.length + textBytes.length);
  value.set(header, 0);
  value.set(textBytes, header.length);
  return { tag: Tag.FIELD_SUMMARY, value };
}

export function createFieldValueBlock(field: StructuredValueField): TLVBlock {
  if (!Number.isSafeInteger(field.amountCents)) {
    throw new Error(`FIELD_VALUE (27) inválido: amountCents deve ser inteiro seguro.`);
  }
  const header = encodeFieldHeader(
    field.fieldId,
    field.label,
    1,
    MAX_FIELD_LABEL_BYTES,
    'FIELD_VALUE (27)',
  );
  const unitBytes = textEncoder.encode(field.unit.trim());
  if (unitBytes.length < 1 || unitBytes.length > MAX_VALUE_UNIT_BYTES) {
    throw new Error(
      `FIELD_VALUE (27) inválido: unidade com ${unitBytes.length} bytes fora de [1..${MAX_VALUE_UNIT_BYTES}].`,
    );
  }
  const value = new Uint8Array(header.length + 9 + unitBytes.length);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  value.set(header, 0);
  view.setBigInt64(header.length, BigInt(field.amountCents), false);
  value[header.length + 8] = unitBytes.length;
  value.set(unitBytes, header.length + 9);
  return { tag: Tag.FIELD_VALUE, value };
}

export function createFieldLinkBlock(field: StructuredLinkField): TLVBlock {
  const header = encodeFieldHeader(
    field.fieldId,
    field.label,
    0,
    MAX_FIELD_LABEL_BYTES,
    'FIELD_LINK (28)',
  );
  const urlBytes = encodeHttpUrlBytes(field.url, 'FIELD_LINK (28)');
  const value = new Uint8Array(header.length + urlBytes.length);
  value.set(header, 0);
  value.set(urlBytes, header.length);
  return { tag: Tag.FIELD_LINK, value };
}

export function createFieldMediaBlock(field: StructuredMediaField): TLVBlock {
  const header = encodeFieldHeader(
    field.fieldId,
    field.label,
    0,
    MAX_FIELD_LABEL_BYTES,
    'FIELD_MEDIA (43)',
  );
  const cleanSha = field.sha256.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanSha)) {
    throw new Error(
      'FIELD_MEDIA (43) inválido: sha256 deve conter exatamente 64 caracteres hexadecimais.',
    );
  }
  const cleanMime = field.mimeType.trim().toLowerCase();
  if (!isAllowedMediaMime(cleanMime)) {
    throw new Error(`FIELD_MEDIA (43) inválido: MIME "${field.mimeType}" não permitido.`);
  }
  const maxBytes = MEDIA_MIME_MAX_BYTES[cleanMime];
  if (!Number.isSafeInteger(field.sizeBytes) || field.sizeBytes < 1 || field.sizeBytes > maxBytes) {
    throw new Error(
      `FIELD_MEDIA (43) inválido: sizeBytes (${field.sizeBytes}) fora de [1..${maxBytes}] para ${cleanMime}.`,
    );
  }
  const mimeBytes = textEncoder.encode(cleanMime);
  if (mimeBytes.length < 1 || mimeBytes.length > MAX_MEDIA_MIME_BYTES) {
    throw new Error(`FIELD_MEDIA (43) inválido: MIME excede ${MAX_MEDIA_MIME_BYTES} bytes.`);
  }
  const shaBytes = hexToBytes(cleanSha);
  const value = new Uint8Array(header.length + SHA256_BYTES + 4 + 1 + mimeBytes.length);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  let offset = 0;
  value.set(header, offset);
  offset += header.length;
  value.set(shaBytes, offset);
  offset += SHA256_BYTES;
  view.setUint32(offset, field.sizeBytes, false);
  offset += 4;
  value[offset] = mimeBytes.length;
  offset += 1;
  value.set(mimeBytes, offset);
  return { tag: Tag.FIELD_MEDIA, value };
}

export function createFieldTableBlock(field: StructuredTableField): TLVBlock {
  const header = encodeFieldHeader(
    field.fieldId,
    field.label,
    0,
    MAX_FIELD_LABEL_BYTES,
    'FIELD_TABLE (29)',
  );
  const colCount = field.columns.length;
  const rowCount = field.rows.length;
  if (colCount < 1 || colCount > MAX_TABLE_COLS) {
    throw new Error(
      `FIELD_TABLE (29) inválida: colunas (${colCount}) fora de [1..${MAX_TABLE_COLS}].`,
    );
  }
  if (rowCount < 1 || rowCount > MAX_TABLE_ROWS) {
    throw new Error(
      `FIELD_TABLE (29) inválida: linhas (${rowCount}) fora de [1..${MAX_TABLE_ROWS}].`,
    );
  }

  const encodedCells: Uint8Array[] = [];
  let cellsByteLength = 0;

  const pushCell = (raw: string) => {
    const bytes = textEncoder.encode(raw);
    if (bytes.length > MAX_TABLE_CELL_BYTES) {
      throw new Error(`FIELD_TABLE (29) inválida: célula excede ${MAX_TABLE_CELL_BYTES} bytes.`);
    }
    encodedCells.push(bytes);
    cellsByteLength += 2 + bytes.length;
  };

  for (const col of field.columns) {
    pushCell(col);
  }
  for (const row of field.rows) {
    if (row.length !== colCount) {
      throw new Error(
        `FIELD_TABLE (29) inválida: linha com ${row.length} colunas, esperado ${colCount}.`,
      );
    }
    for (const cell of row) {
      pushCell(cell);
    }
  }

  const totalLength = header.length + 3 + cellsByteLength;
  if (totalLength > MAX_TABLE_BLOCK_BYTES) {
    throw new Error(
      `FIELD_TABLE (29) inválida: tamanho total (${totalLength}B) excede ${MAX_TABLE_BLOCK_BYTES} bytes.`,
    );
  }

  const value = new Uint8Array(totalLength);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  value.set(header, 0);
  let offset = header.length;
  value[offset++] = colCount;
  view.setUint16(offset, rowCount, false);
  offset += 2;

  for (const cellBytes of encodedCells) {
    view.setUint16(offset, cellBytes.length, false);
    offset += 2;
    value.set(cellBytes, offset);
    offset += cellBytes.length;
  }

  return { tag: Tag.FIELD_TABLE, value };
}

function isValidCitationRelation(relation: number): relation is CitationRelationValue {
  return (
    relation === CitationRelation.CITES ||
    relation === CitationRelation.EXTENDS ||
    relation === CitationRelation.REPLICATES ||
    relation === CitationRelation.REFUTES
  );
}

/**
 * Codifica uma métrica científica em ponto flutuante (`Float64BE`) com incerteza opcional (`±`) e unidade.
 */
export function createFieldMetricBlock(field: StructuredMetricField): TLVBlock {
  if (!Number.isFinite(field.value)) {
    throw new Error('FIELD_METRIC (54) inválido: valor numérico deve ser finito.');
  }
  const uncertainty = field.uncertainty;
  if (uncertainty !== undefined && (!Number.isFinite(uncertainty) || uncertainty < 0)) {
    throw new Error('FIELD_METRIC (54) inválido: incerteza deve ser finita e >= 0.');
  }
  const header = encodeFieldHeader(
    field.fieldId,
    field.label,
    1,
    MAX_FIELD_LABEL_BYTES,
    'FIELD_METRIC (54)',
  );
  const unitBytes = textEncoder.encode(field.unit.trim());
  if (unitBytes.length > MAX_VALUE_UNIT_BYTES) {
    throw new Error(
      `FIELD_METRIC (54) inválido: unidade com ${unitBytes.length} bytes excede ${MAX_VALUE_UNIT_BYTES}.`,
    );
  }
  const hasUncertainty = uncertainty !== undefined ? 1 : 0;
  const totalLen = header.length + 8 + 1 + (hasUncertainty ? 8 : 0) + 1 + unitBytes.length;
  const value = new Uint8Array(totalLen);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  let offset = 0;
  value.set(header, offset);
  offset += header.length;
  view.setFloat64(offset, field.value, false);
  offset += 8;
  value[offset++] = hasUncertainty;
  if (uncertainty !== undefined) {
    view.setFloat64(offset, uncertainty, false);
    offset += 8;
  }
  value[offset++] = unitBytes.length;
  value.set(unitBytes, offset);
  return { tag: Tag.FIELD_METRIC, value };
}

/**
 * Decodifica e valida um bloco `Tag.FIELD_METRIC (54)`.
 */
export function readFieldMetricBlock(block: TLVBlock): StructuredMetricField {
  const { fieldId, label, payloadOffset } = decodeFieldHeader(
    block.value,
    'FIELD_METRIC (54)',
    1,
    MAX_FIELD_LABEL_BYTES,
  );
  if (block.value.length < payloadOffset + 10) {
    throw new Error('Bloco FIELD_METRIC (54) truncado.');
  }
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  let offset = payloadOffset;
  const metricValue = view.getFloat64(offset, false);
  offset += 8;
  if (!Number.isFinite(metricValue)) {
    throw new Error('Bloco FIELD_METRIC (54) inválido: valor não finito.');
  }
  const hasUncertainty = block.value[offset++]!;
  if (hasUncertainty !== 0 && hasUncertainty !== 1) {
    throw new Error('Bloco FIELD_METRIC (54) corrompido: flag de incerteza inválida.');
  }
  let uncertainty: number | undefined;
  if (hasUncertainty === 1) {
    if (block.value.length < offset + 9) {
      throw new Error('Bloco FIELD_METRIC (54) truncado na leitura da incerteza.');
    }
    uncertainty = view.getFloat64(offset, false);
    offset += 8;
    if (!Number.isFinite(uncertainty) || uncertainty < 0) {
      throw new Error('Bloco FIELD_METRIC (54) inválido: incerteza inválida.');
    }
  }
  const unitLen = block.value[offset++]!;
  if (unitLen > MAX_VALUE_UNIT_BYTES || offset + unitLen !== block.value.length) {
    throw new Error('Bloco FIELD_METRIC (54) corrompido: unidade com tamanho inválido.');
  }
  const unit =
    unitLen > 0 ? decodeStrictUtf8(block.value.subarray(offset), 'FIELD_METRIC (54)') : '';
  return {
    fieldId,
    label,
    value: metricValue,
    ...(uncertainty !== undefined ? { uncertainty } : {}),
    unit,
  };
}

/**
 * Codifica uma citação/referência estruturada (`Tag.FIELD_CITATION (55)`) apontando para
 * outro documento do Sintetize (SHA-256), DOI/arXiv/referência textual e/ou URL externa.
 */
export function createFieldCitationBlock(field: StructuredCitationField): TLVBlock {
  if (!isValidCitationRelation(field.relation)) {
    throw new Error(
      `FIELD_CITATION (55) inválido: relação ${String(field.relation)} desconhecida.`,
    );
  }
  const header = encodeFieldHeader(
    field.fieldId,
    field.label,
    0,
    MAX_FIELD_LABEL_BYTES,
    'FIELD_CITATION (55)',
  );
  const cleanTarget = field.targetDocIdHex?.trim().toLowerCase() ?? '';
  let targetBytes: Uint8Array | null = null;
  if (cleanTarget.length > 0) {
    if (!/^[0-9a-f]{64}$/.test(cleanTarget)) {
      throw new Error(
        'FIELD_CITATION (55) inválido: targetDocIdHex deve conter exatamente 64 hex chars.',
      );
    }
    targetBytes = hexToBytes(cleanTarget);
  }
  const refBytes = textEncoder.encode(field.reference.trim());
  if (refBytes.length > MAX_CITATION_REF_BYTES) {
    throw new Error(
      `FIELD_CITATION (55) inválido: referência com ${refBytes.length} bytes excede ${MAX_CITATION_REF_BYTES}.`,
    );
  }
  const cleanUrl = field.url?.trim() ?? '';
  const urlBytes =
    cleanUrl.length > 0 ? encodeHttpUrlBytes(cleanUrl, 'FIELD_CITATION (55)') : new Uint8Array(0);
  if (!targetBytes && refBytes.length === 0 && urlBytes.length === 0) {
    throw new Error(
      'FIELD_CITATION (55) inválido: informe ao menos um hash de documento, referência ou URL.',
    );
  }

  const totalLen =
    header.length +
    2 +
    (targetBytes ? SHA256_BYTES : 0) +
    2 +
    refBytes.length +
    2 +
    urlBytes.length;
  const value = new Uint8Array(totalLen);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  let offset = 0;
  value.set(header, offset);
  offset += header.length;
  value[offset++] = field.relation;
  value[offset++] = targetBytes ? 1 : 0;
  if (targetBytes) {
    value.set(targetBytes, offset);
    offset += SHA256_BYTES;
  }
  view.setUint16(offset, refBytes.length, false);
  offset += 2;
  value.set(refBytes, offset);
  offset += refBytes.length;
  view.setUint16(offset, urlBytes.length, false);
  offset += 2;
  value.set(urlBytes, offset);
  return { tag: Tag.FIELD_CITATION, value };
}

/**
 * Decodifica e valida um bloco `Tag.FIELD_CITATION (55)`.
 */
export function readFieldCitationBlock(block: TLVBlock): StructuredCitationField {
  const { fieldId, label, payloadOffset } = decodeFieldHeader(
    block.value,
    'FIELD_CITATION (55)',
    0,
    MAX_FIELD_LABEL_BYTES,
  );
  if (block.value.length < payloadOffset + 6) {
    throw new Error('Bloco FIELD_CITATION (55) truncado.');
  }
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  let offset = payloadOffset;
  const relation = block.value[offset++]!;
  if (!isValidCitationRelation(relation)) {
    throw new Error(`Bloco FIELD_CITATION (55) inválido: relação ${relation} desconhecida.`);
  }
  const hasTarget = block.value[offset++]!;
  if (hasTarget !== 0 && hasTarget !== 1) {
    throw new Error('Bloco FIELD_CITATION (55) corrompido: flag de documento alvo inválida.');
  }
  let targetDocIdHex: string | undefined;
  if (hasTarget === 1) {
    if (block.value.length < offset + SHA256_BYTES + 4) {
      throw new Error('Bloco FIELD_CITATION (55) truncado ao ler targetDocId.');
    }
    targetDocIdHex = bytesToHex(block.value.subarray(offset, offset + SHA256_BYTES));
    offset += SHA256_BYTES;
  }
  if (block.value.length < offset + 2) {
    throw new Error('Bloco FIELD_CITATION (55) truncado ao ler tamanho da referência.');
  }
  const refLen = view.getUint16(offset, false);
  offset += 2;
  if (refLen > MAX_CITATION_REF_BYTES || block.value.length < offset + refLen + 2) {
    throw new Error('Bloco FIELD_CITATION (55) inválido: tamanho de referência fora dos limites.');
  }
  const reference =
    refLen > 0
      ? decodeStrictUtf8(block.value.subarray(offset, offset + refLen), 'FIELD_CITATION (55)')
      : '';
  offset += refLen;
  const urlLen = view.getUint16(offset, false);
  offset += 2;
  if (offset + urlLen !== block.value.length) {
    throw new Error('Bloco FIELD_CITATION (55) corrompido: tamanho de URL incompatível.');
  }
  const url =
    urlLen > 0
      ? decodeHttpUrlBytes(block.value.subarray(offset, offset + urlLen), 'FIELD_CITATION (55)')
      : undefined;
  if (!targetDocIdHex && reference.length === 0 && !url) {
    throw new Error('Bloco FIELD_CITATION (55) inválido: citação sem destino.');
  }
  return {
    fieldId,
    label,
    relation,
    ...(targetDocIdHex ? { targetDocIdHex } : {}),
    reference,
    ...(url ? { url } : {}),
  };
}

// -------------------------------------------------------------
// Helpers utilitários para ler blocos padronizados
// -------------------------------------------------------------

export function readUtf8Block(block: TLVBlock): string {
  return textDecoder.decode(block.value);
}

export function readTimestampBlock(block: TLVBlock): number {
  assertExactBytes(block.value, 8, 'TIMESTAMP (3)');
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  const raw = view.getBigUint64(0, false);
  if (raw > BigInt(MAX_VALID_DATE_MS)) {
    throw new Error('Bloco TIMESTAMP (3) corrompido: valor fora do intervalo seguro de data.');
  }
  return Number(raw);
}

export function readCurrencyBlock(block: TLVBlock): { cents: number; label: string } {
  if (block.value.length < 5) {
    throw new Error('Bloco de moeda corrompido: tamanho menor que 5 bytes.');
  }
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  const cents = view.getUint32(0, false);
  const label = textDecoder.decode(block.value.subarray(4));
  return { cents, label };
}

export function readLawArticleBlock(block: TLVBlock): { articleNum: number; text: string } {
  if (block.value.length < 3) {
    throw new Error('Bloco de artigo corrompido: tamanho menor que 3 bytes.');
  }
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  const articleNum = view.getUint16(0, false);
  if (articleNum < 1) {
    throw new Error('Bloco de artigo corrompido: número de artigo deve ser >= 1.');
  }
  const text = textDecoder.decode(block.value.subarray(2));
  return { articleNum, text };
}

export function readPickTargetBlock(block: TLVBlock): {
  targetSeq?: number;
  targetHash?: Uint8Array;
} {
  if (block.value.length === 4) {
    const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
    return { targetSeq: view.getUint32(0, false) };
  }
  if (block.value.length === 32) {
    return { targetHash: block.value.slice() };
  }
  throw new Error('Bloco PICK_TARGET corrompido: tamanho diferente de 4 e 32 bytes.');
}

export function readDeadlineBlock(block: TLVBlock): number {
  assertExactBytes(block.value, 4, 'DEADLINE (13)');
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  return view.getUint32(0, false);
}

export function readQuorumPctBlock(block: TLVBlock): number {
  assertExactBytes(block.value, 1, 'QUORUM_PCT (16)');
  const pct = block.value[0]!;
  if (pct < 1 || pct > 100) {
    throw new Error(`Bloco QUORUM_PCT corrompido: valor ${pct} fora do intervalo [1..100].`);
  }
  return pct;
}

export function readConfigKindBlock(block: TLVBlock): ConfigKindValue {
  assertExactBytes(block.value, 1, 'CONFIG_KIND (17)');
  const kind = block.value[0]!;
  if (
    kind !== ConfigKind.COMMUNITY &&
    kind !== ConfigKind.SUBJECT &&
    kind !== ConfigKind.CATEGORY &&
    kind !== ConfigKind.TEMPLATE_CATEGORY &&
    kind !== ConfigKind.ORG_SUGGESTION &&
    kind !== ConfigKind.KEY_REVOCATION
  ) {
    throw new Error(`Bloco CONFIG_KIND corrompido: tipo ${kind} inválido.`);
  }
  return kind;
}

/** Lê e valida a ação organizacional de `Tag.ORG_ACTION (57)`. */
export function readOrgActionBlock(block: TLVBlock): OrgActionValue {
  assertExactBytes(block.value, 1, 'ORG_ACTION (57)');
  const action = block.value[0]!;
  if (
    action !== OrgAction.MOVE_SUBJECT &&
    action !== OrgAction.REPARENT_CATEGORY &&
    action !== OrgAction.RENAME_CATEGORY &&
    action !== OrgAction.ABSORB_CATEGORY
  ) {
    throw new Error(`Bloco ORG_ACTION corrompido: ação ${action} inválida.`);
  }
  return action;
}

export function readInactivityDaysBlock(block: TLVBlock): number {
  return readUint16RangeBlock(block, 1, 3650, 'INACTIVITY_DAYS (18)');
}

export function readInvitePolicyBlock(block: TLVBlock): InvitePolicyValue {
  assertExactBytes(block.value, 1, 'INVITE_POLICY (19)');
  const policy = block.value[0]!;
  if (policy !== InvitePolicy.ANY_ACTIVE_MEMBER && policy !== InvitePolicy.FOUNDER_ONLY) {
    throw new Error(`Bloco INVITE_POLICY corrompido: política ${policy} inválida.`);
  }
  return policy;
}

export function readActiveMembersTableBlock(block: TLVBlock): ActiveMemberSnapshotRow[] {
  if (block.value.length === 0 || block.value.length % ACTIVE_MEMBER_ROW_SIZE !== 0) {
    throw new Error('Bloco ACTIVE_MEMBERS_TABLE corrompido.');
  }
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  const count = block.value.length / ACTIVE_MEMBER_ROW_SIZE;
  const rows: ActiveMemberSnapshotRow[] = [];
  for (let i = 0; i < count; i++) {
    const offset = i * ACTIVE_MEMBER_ROW_SIZE;
    rows.push({
      pubKey: block.value.slice(offset, offset + 32),
      lastActivityMs: Number(view.getBigUint64(offset + 32, false)),
    });
  }
  return rows;
}

export function readCosignaturesBlock(block: TLVBlock): CosignatureEntry[] {
  if (block.value.length === 0 || block.value.length % COSIGNATURE_ROW_SIZE !== 0) {
    throw new Error('Bloco COSIGNATURES corrompido.');
  }
  const count = block.value.length / COSIGNATURE_ROW_SIZE;
  const entries: CosignatureEntry[] = [];
  for (let i = 0; i < count; i++) {
    const offset = i * COSIGNATURE_ROW_SIZE;
    entries.push({
      pubKey: block.value.slice(offset, offset + 32),
      signature: block.value.slice(offset + 32, offset + 96),
    });
  }
  return entries;
}

export function readDeliberationModeBlock(block: TLVBlock): DeliberationModeValue {
  assertExactBytes(block.value, 1, 'DELIBERATION_MODE (24)');
  const mode = block.value[0]!;
  if (mode !== DeliberationMode.QUORUM && mode !== DeliberationMode.OPEN) {
    throw new Error(`Bloco DELIBERATION_MODE corrompido: modo ${mode} inválido.`);
  }
  return mode;
}

export function readFieldSubtitleBlock(block: TLVBlock): StructuredSubtitleField {
  const { fieldId, label, payloadOffset } = decodeFieldHeader(
    block.value,
    'FIELD_SUBTITLE (25)',
    1,
    MAX_SUBTITLE_LABEL_BYTES,
  );
  if (payloadOffset !== block.value.length) {
    throw new Error('Bloco FIELD_SUBTITLE (25) contém bytes extras inesperados.');
  }
  return { fieldId, label };
}

export function readFieldTextBlock(block: TLVBlock): StructuredTextField {
  const { fieldId, label, payloadOffset } = decodeFieldHeader(
    block.value,
    'FIELD_TEXT (26)',
    0,
    MAX_FIELD_LABEL_BYTES,
  );
  const textBytes = block.value.subarray(payloadOffset);
  if (textBytes.length < 1 || textBytes.length > MAX_FIELD_TEXT_BYTES) {
    throw new Error(
      `Bloco FIELD_TEXT (26) inválido: texto com ${textBytes.length} bytes fora de [1..${MAX_FIELD_TEXT_BYTES}].`,
    );
  }
  const text = decodeStrictUtf8(textBytes, 'FIELD_TEXT (26)');
  return { fieldId, label, text };
}

export function readFieldSummaryBlock(block: TLVBlock): StructuredSummaryField {
  const { fieldId, payloadOffset } = decodeFieldHeader(block.value, 'FIELD_SUMMARY (58)', 0, 0);
  const textBytes = block.value.subarray(payloadOffset);
  if (textBytes.length < 1 || textBytes.length > MAX_FIELD_SUMMARY_BYTES) {
    throw new Error(
      `Bloco FIELD_SUMMARY (58) inválido: resumo com ${textBytes.length} bytes fora de [1..${MAX_FIELD_SUMMARY_BYTES}].`,
    );
  }
  const text = decodeStrictUtf8(textBytes, 'FIELD_SUMMARY (58)');
  return { fieldId, text };
}

export function readFieldValueBlock(block: TLVBlock): StructuredValueField {
  const { fieldId, label, payloadOffset } = decodeFieldHeader(
    block.value,
    'FIELD_VALUE (27)',
    1,
    MAX_FIELD_LABEL_BYTES,
  );
  if (block.value.length < payloadOffset + 9) {
    throw new Error('Bloco FIELD_VALUE (27) truncado.');
  }
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  const amountCents = Number(view.getBigInt64(payloadOffset, false));
  if (!Number.isSafeInteger(amountCents)) {
    throw new Error('Bloco FIELD_VALUE (27) inválido: valor fora da faixa segura.');
  }
  const unitLen = block.value[payloadOffset + 8]!;
  if (
    unitLen < 1 ||
    unitLen > MAX_VALUE_UNIT_BYTES ||
    payloadOffset + 9 + unitLen !== block.value.length
  ) {
    throw new Error('Bloco FIELD_VALUE (27) corrompido: unidade com tamanho inválido.');
  }
  const unit = decodeStrictUtf8(block.value.subarray(payloadOffset + 9), 'FIELD_VALUE (27)');
  return { fieldId, label, amountCents, unit };
}

export function readFieldLinkBlock(block: TLVBlock): StructuredLinkField {
  const { fieldId, label, payloadOffset } = decodeFieldHeader(
    block.value,
    'FIELD_LINK (28)',
    0,
    MAX_FIELD_LABEL_BYTES,
  );
  const url = decodeHttpUrlBytes(block.value.subarray(payloadOffset), 'FIELD_LINK (28)');
  return { fieldId, label, url };
}

export function readFieldMediaBlock(block: TLVBlock): StructuredMediaField {
  const { fieldId, label, payloadOffset } = decodeFieldHeader(
    block.value,
    'FIELD_MEDIA (43)',
    0,
    MAX_FIELD_LABEL_BYTES,
  );
  const minTail = SHA256_BYTES + 4 + 1 + 1;
  if (block.value.length < payloadOffset + minTail) {
    throw new Error('Bloco FIELD_MEDIA (43) truncado.');
  }
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  let offset = payloadOffset;
  const sha256 = bytesToHex(block.value.subarray(offset, offset + SHA256_BYTES));
  offset += SHA256_BYTES;
  const sizeBytes = view.getUint32(offset, false);
  offset += 4;
  const mimeLen = block.value[offset]!;
  offset += 1;
  if (mimeLen < 1 || mimeLen > MAX_MEDIA_MIME_BYTES || offset + mimeLen !== block.value.length) {
    throw new Error('Bloco FIELD_MEDIA (43) corrompido: tamanho de MIME inválido.');
  }
  const mimeRaw = decodeStrictUtf8(block.value.subarray(offset), 'FIELD_MEDIA (43)');
  if (!isAllowedMediaMime(mimeRaw)) {
    throw new Error(`Bloco FIELD_MEDIA (43) inválido: MIME "${mimeRaw}" não permitido.`);
  }
  const maxBytes = MEDIA_MIME_MAX_BYTES[mimeRaw];
  if (sizeBytes < 1 || sizeBytes > maxBytes) {
    throw new Error(
      `Bloco FIELD_MEDIA (43) inválido: sizeBytes (${sizeBytes}) fora de [1..${maxBytes}] para ${mimeRaw}.`,
    );
  }
  return { fieldId, label, sha256, mimeType: mimeRaw, sizeBytes };
}

export function readFieldTableBlock(block: TLVBlock): StructuredTableField {
  if (block.value.length > MAX_TABLE_BLOCK_BYTES) {
    throw new Error(`Bloco FIELD_TABLE (29) excede o limite de ${MAX_TABLE_BLOCK_BYTES} bytes.`);
  }
  const { fieldId, label, payloadOffset } = decodeFieldHeader(
    block.value,
    'FIELD_TABLE (29)',
    0,
    MAX_FIELD_LABEL_BYTES,
  );
  if (block.value.length < payloadOffset + 3) {
    throw new Error('Bloco FIELD_TABLE (29) truncado.');
  }
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  const colCount = block.value[payloadOffset]!;
  const rowCount = view.getUint16(payloadOffset + 1, false);
  if (colCount < 1 || colCount > MAX_TABLE_COLS) {
    throw new Error(`Bloco FIELD_TABLE (29) inválido: colunas (${colCount}).`);
  }
  if (rowCount < 1 || rowCount > MAX_TABLE_ROWS) {
    throw new Error(`Bloco FIELD_TABLE (29) inválido: linhas (${rowCount}).`);
  }

  let offset = payloadOffset + 3;
  const readCell = (): string => {
    if (offset + 2 > block.value.length) {
      throw new Error('Bloco FIELD_TABLE (29) corrompido: cabeçalho de célula truncado.');
    }
    const len = view.getUint16(offset, false);
    offset += 2;
    if (len > MAX_TABLE_CELL_BYTES || offset + len > block.value.length) {
      throw new Error('Bloco FIELD_TABLE (29) corrompido: célula fora dos limites.');
    }
    const text = decodeStrictUtf8(block.value.subarray(offset, offset + len), 'FIELD_TABLE (29)');
    offset += len;
    return text;
  };

  const columns: string[] = [];
  for (let c = 0; c < colCount; c += 1) {
    columns.push(readCell());
  }

  const rows: string[][] = [];
  for (let r = 0; r < rowCount; r += 1) {
    const row: string[] = [];
    for (let c = 0; c < colCount; c += 1) {
      row.push(readCell());
    }
    rows.push(row);
  }

  if (offset !== block.value.length) {
    throw new Error('Bloco FIELD_TABLE (29) contém bytes extras inesperados.');
  }

  return { fieldId, label, columns, rows };
}

export function createDraftIdBlock(draftId: string): TLVBlock {
  const bytes = textEncoder.encode(draftId.trim());
  validateUtf8Range(bytes, 'DRAFT_ID (34)', 1, 64);
  return { tag: Tag.DRAFT_ID, value: bytes };
}

export function readDraftIdBlock(block: TLVBlock): string {
  validateUtf8Range(block.value, 'DRAFT_ID (34)', 1, 64);
  return textDecoder.decode(block.value);
}

export function createDraftStatusBlock(status: DraftStatusValue): TLVBlock {
  if (status !== DraftStatus.ACTIVE && status !== DraftStatus.DELETED) {
    throw new Error(`DRAFT_STATUS inválido: ${String(status)}.`);
  }
  return { tag: Tag.DRAFT_STATUS, value: new Uint8Array([status]) };
}

export function readDraftStatusBlock(block: TLVBlock): DraftStatusValue {
  assertExactBytes(block.value, 1, 'DRAFT_STATUS (35)');
  const status = block.value[0]!;
  if (status !== DraftStatus.ACTIVE && status !== DraftStatus.DELETED) {
    throw new Error(`Bloco DRAFT_STATUS corrompido: valor ${status} inválido.`);
  }
  return status;
}

export function createInvtEnabledBlock(enabled: boolean): TLVBlock {
  return { tag: Tag.INVT_ENABLED, value: new Uint8Array([enabled ? 1 : 0]) };
}

export function readInvtEnabledBlock(block: TLVBlock): boolean {
  assertExactBytes(block.value, 1, 'INVT_ENABLED (37)');
  const raw = block.value[0]!;
  if (raw !== 0 && raw !== 1) {
    throw new Error(`Bloco INVT_ENABLED (37) inválido: esperado 0 ou 1, recebido ${raw}.`);
  }
  return raw === 1;
}

export function createInvtQuorumPctBlock(pct: number): TLVBlock {
  if (!Number.isInteger(pct) || pct < 1 || pct > 100) {
    throw new Error(`INVT_QUORUM_PCT (38) inválido: percentual ${pct} fora do intervalo [1..100].`);
  }
  return { tag: Tag.INVT_QUORUM_PCT, value: new Uint8Array([pct]) };
}

export function readInvtQuorumPctBlock(block: TLVBlock): number {
  assertExactBytes(block.value, 1, 'INVT_QUORUM_PCT (38)');
  const pct = block.value[0]!;
  if (pct < 1 || pct > 100) {
    throw new Error(`Bloco INVT_QUORUM_PCT (38) corrompido: valor ${pct} fora de [1..100].`);
  }
  return pct;
}

export function createInvtOperationBlock(operation: InvestmentOperationValue): TLVBlock {
  if (
    operation !== InvestmentOperation.CONTRIBUTION &&
    operation !== InvestmentOperation.REDEMPTION
  ) {
    throw new Error(`INVT_OPERATION (39) inválida: ${String(operation)}.`);
  }
  return { tag: Tag.INVT_OPERATION, value: new Uint8Array([operation]) };
}

export function readInvtOperationBlock(block: TLVBlock): InvestmentOperationValue {
  assertExactBytes(block.value, 1, 'INVT_OPERATION (39)');
  const op = block.value[0]!;
  if (op !== InvestmentOperation.CONTRIBUTION && op !== InvestmentOperation.REDEMPTION) {
    throw new Error(`Bloco INVT_OPERATION (39) corrompido: operação ${op} inválida.`);
  }
  return op;
}

export function createInvtUnitsBlock(units: number): TLVBlock {
  if (!Number.isSafeInteger(units) || units < 1) {
    throw new Error(
      `INVT_UNITS (40) inválido: esperado inteiro positivo seguro (>= 1), recebido ${units}.`,
    );
  }
  const value = new Uint8Array(8);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  view.setBigUint64(0, BigInt(units), false);
  return { tag: Tag.INVT_UNITS, value };
}

export function readInvtUnitsBlock(block: TLVBlock): number {
  assertExactBytes(block.value, 8, 'INVT_UNITS (40)');
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  const raw = view.getBigUint64(0, false);
  if (raw < 1n || raw > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(
      `Bloco INVT_UNITS (40) fora da faixa segura [1..${Number.MAX_SAFE_INTEGER}]: ${raw.toString()}.`,
    );
  }
  return Number(raw);
}

export function createInvtInvestorPubBlock(pubKey: Uint8Array): TLVBlock {
  if (pubKey.length !== 32) {
    throw new Error(`INVT_INVESTOR_PUB (41) deve ter 32 bytes. Recebido: ${pubKey.length}.`);
  }
  return { tag: Tag.INVT_INVESTOR_PUB, value: new Uint8Array(pubKey) };
}

export function readInvtInvestorPubBlock(block: TLVBlock): Uint8Array {
  assertExactBytes(block.value, 32, 'INVT_INVESTOR_PUB (41)');
  return block.value.slice();
}

export function createInvtPickActionBlock(action: InvestmentPickActionValue): TLVBlock {
  if (action !== InvestmentPickAction.SUPPORT && action !== InvestmentPickAction.WITHDRAW) {
    throw new Error(`INVT_PICK_ACTION (42) inválida: ${String(action)}.`);
  }
  return { tag: Tag.INVT_PICK_ACTION, value: new Uint8Array([action]) };
}

export function readInvtPickActionBlock(block: TLVBlock): InvestmentPickActionValue {
  assertExactBytes(block.value, 1, 'INVT_PICK_ACTION (42)');
  const action = block.value[0]!;
  if (action !== InvestmentPickAction.SUPPORT && action !== InvestmentPickAction.WITHDRAW) {
    throw new Error(`Bloco INVT_PICK_ACTION (42) corrompido: ação ${action} inválida.`);
  }
  return action;
}

export function createMediaServerUrlBlock(url: string): TLVBlock {
  const value = encodeHttpUrlBytes(url, 'MEDIA_SERVER_URL (44)');
  return { tag: Tag.MEDIA_SERVER_URL, value };
}

export function readMediaServerUrlBlock(block: TLVBlock): string {
  return decodeHttpUrlBytes(block.value, 'MEDIA_SERVER_URL (44)');
}

export function createMediaOrphanDaysBlock(days: number): TLVBlock {
  return createUint16RangeBlock(
    Tag.MEDIA_ORPHAN_DAYS,
    days,
    1,
    MAX_MEDIA_ORPHAN_DAYS,
    'MEDIA_ORPHAN_DAYS (45)',
  );
}

export function readMediaOrphanDaysBlock(block: TLVBlock): number {
  return readUint16RangeBlock(block, 1, MAX_MEDIA_ORPHAN_DAYS, 'MEDIA_ORPHAN_DAYS (45)');
}

export interface AdvancedParamBlockValue {
  readonly paramId: number;
  readonly key: CommunityAdvancedParamKey | null;
  readonly value: number;
}

const ADVANCED_PARAM_BLOCK_SIZE = 6;

/**
 * Cria um bloco TLV `Tag.ADVANCED_PARAM (46)` de 6 bytes: [paramId: Uint16BE | value: Uint32BE].
 * Valida contra os guardrails [min, max] do arquivo central `COMMUNITY_ADVANCED_DEFAULTS`.
 */
export function createAdvancedParamBlock(key: CommunityAdvancedParamKey, value: number): TLVBlock {
  const spec = getAdvancedParamSpecByKey(key);
  if (!Number.isInteger(value) || value < spec.min || value > spec.max) {
    throw new Error(
      `ADVANCED_PARAM (${spec.key}) deve ser inteiro entre ${spec.min} e ${spec.max}. Recebido: ${value}.`,
    );
  }
  const bytes = new Uint8Array(ADVANCED_PARAM_BLOCK_SIZE);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint16(0, spec.id, false);
  view.setUint32(2, value, false);
  return { tag: Tag.ADVANCED_PARAM, value: bytes };
}

/**
 * Cria múltiplos blocos `Tag.ADVANCED_PARAM (46)` a partir de um patch parcial.
 */
export function createAdvancedParamBlocks(patch: CommunityAdvancedParamsPatch): TLVBlock[] {
  const blocks: TLVBlock[] = [];
  for (const [rawKey, rawVal] of Object.entries(patch)) {
    if (rawVal === undefined) {
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(COMMUNITY_ADVANCED_DEFAULTS, rawKey)) {
      throw new Error(`Parâmetro avançado desconhecido: ${rawKey}.`);
    }
    blocks.push(createAdvancedParamBlock(rawKey as CommunityAdvancedParamKey, rawVal));
  }
  return blocks;
}

/**
 * Lê e valida um bloco `Tag.ADVANCED_PARAM (46)`.
 * Se o `paramId` for desconhecido (versão futura), valida apenas os 6 bytes e retorna `key: null`
 * para manter compatibilidade futura (forward compatibility).
 */
export function readAdvancedParamBlock(block: TLVBlock): AdvancedParamBlockValue {
  if (block.value.length !== ADVANCED_PARAM_BLOCK_SIZE) {
    throw new Error(
      `ADVANCED_PARAM (46) deve ter exatamente ${ADVANCED_PARAM_BLOCK_SIZE} bytes. Recebido: ${block.value.length}.`,
    );
  }
  const view = new DataView(block.value.buffer, block.value.byteOffset, block.value.byteLength);
  const paramId = view.getUint16(0, false);
  const value = view.getUint32(2, false);
  const spec = getAdvancedParamSpecById(paramId);
  if (!spec) {
    return { paramId, key: null, value };
  }
  if (value < spec.min || value > spec.max) {
    throw new Error(
      `ADVANCED_PARAM (${spec.key}) fora da faixa permitida [${spec.min}, ${spec.max}]. Recebido: ${value}.`,
    );
  }
  return { paramId, key: spec.key, value };
}

/**
 * Extrai todos os parâmetros avançados conhecidos de uma lista de blocos TLV.
 * Em caso de repetição do mesmo parâmetro na mesma fita, prevalece o último bloco.
 */
export function extractAdvancedParamsPatch(
  blocks: readonly TLVBlock[],
): CommunityAdvancedParamsPatch {
  const patch: Record<string, number> = {};
  for (const block of blocks) {
    if (block.tag !== Tag.ADVANCED_PARAM) {
      continue;
    }
    const decoded = readAdvancedParamBlock(block);
    if (decoded.key !== null) {
      patch[decoded.key] = decoded.value;
    }
  }
  return patch as CommunityAdvancedParamsPatch;
}
