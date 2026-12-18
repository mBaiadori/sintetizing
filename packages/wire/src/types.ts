/**
 * Tipos e constantes do envelope binário único (102B + fita TLV)
 * nos universos lógicos do Sintetize: .cmnt, .memb, .stze, .snap, .chat e .invt.
 */

export const WIRE_CONSTANTS = {
  VERSION: 1,
  HEADER_SIZE: 102,
  AUTHOR_PUB_SIZE: 32,
  SEQ_SIZE: 4,
  SIGNATURE_SIZE: 64,
  TAG_SIZE: 1,
  LENGTH_SIZE: 2,
  MAX_TLV_TAG: 255,
  MAX_TLV_LENGTH: 65535,
  MAX_PACKET_SIZE: 102400,
} as const;

export type DocUniverse = 'cmnt' | 'memb' | 'stze' | 'snap' | 'chat' | 'invt';

export const DocType = {
  CONFIG: 0,
  PROPOSAL: 1,
  PICK: 2,
  COMMUNITY_PICK: 3,
  EXECUTION: 4,
  MEMB_JOIN: 5,
  MEMB_LEAVE: 6,
  SNAPSHOT: 7,
  CHAT_MESSAGE: 8,
  CHAT_DRAFT: 9,
  PROPOSAL_TEMPLATE: 10,
  INVESTMENT: 11,
  INVESTMENT_PICK: 12,
  MEMB_PROFILE: 13,
} as const;

export type DocTypeValue = (typeof DocType)[keyof typeof DocType];

export const InvestmentOperation = {
  CONTRIBUTION: 1,
  REDEMPTION: 2,
} as const;

export type InvestmentOperationValue =
  (typeof InvestmentOperation)[keyof typeof InvestmentOperation];

export const InvestmentPickAction = {
  SUPPORT: 1,
  WITHDRAW: 2,
} as const;

export type InvestmentPickActionValue =
  (typeof InvestmentPickAction)[keyof typeof InvestmentPickAction];

export const DraftStatus = {
  ACTIVE: 1,
  DELETED: 2,
} as const;

export type DraftStatusValue = (typeof DraftStatus)[keyof typeof DraftStatus];

export const ConfigKind = {
  COMMUNITY: 1,
  SUBJECT: 2,
  CATEGORY: 3,
  TEMPLATE_CATEGORY: 4,
  ORG_SUGGESTION: 5,
  KEY_REVOCATION: 6,
} as const;

export type ConfigKindValue = (typeof ConfigKind)[keyof typeof ConfigKind];

export const OrgAction = {
  MOVE_SUBJECT: 1,
  REPARENT_CATEGORY: 2,
  RENAME_CATEGORY: 3,
  ABSORB_CATEGORY: 4,
} as const;

export type OrgActionValue = (typeof OrgAction)[keyof typeof OrgAction];

export const InvitePolicy = {
  ANY_ACTIVE_MEMBER: 1,
  FOUNDER_ONLY: 2,
} as const;

export type InvitePolicyValue = (typeof InvitePolicy)[keyof typeof InvitePolicy];

export const DeliberationMode = {
  QUORUM: 1,
  OPEN: 2,
} as const;

export type DeliberationModeValue = (typeof DeliberationMode)[keyof typeof DeliberationMode];

export const CitationRelation = {
  CITES: 1,
  EXTENDS: 2,
  REPLICATES: 3,
  REFUTES: 4,
} as const;

export type CitationRelationValue = (typeof CitationRelation)[keyof typeof CitationRelation];

export const Tag = {
  SCOPE: 1,
  PARENT_HASH: 2,
  TIMESTAMP: 3,
  TITLE: 10,
  BODY: 11,
  CURRENCY: 12,
  DEADLINE: 13,
  LAW_ARTICLE: 14,
  AUTHOR_NAME: 15,
  QUORUM_PCT: 16,
  CONFIG_KIND: 17,
  INACTIVITY_DAYS: 18,
  INVITE_POLICY: 19,
  PICK_TARGET: 20,
  PARENT_COMMUNITY_HASH: 21,
  INVITE_PROOF: 22,
  CATEGORY_HASH: 23,
  DELIBERATION_MODE: 24,
  FIELD_SUBTITLE: 25,
  FIELD_TEXT: 26,
  FIELD_VALUE: 27,
  FIELD_LINK: 28,
  FIELD_TABLE: 29,
  CUTOFF_HASH: 30,
  ACTIVE_CMNT_HASH: 31,
  ACTIVE_MEMBERS_TABLE: 32,
  COSIGNATURES: 33,
  DRAFT_ID: 34,
  DRAFT_STATUS: 35,
  INVITE_ENDORSEMENT: 36,
  INVT_ENABLED: 37,
  INVT_QUORUM_PCT: 38,
  INVT_OPERATION: 39,
  INVT_UNITS: 40,
  INVT_INVESTOR_PUB: 41,
  INVT_PICK_ACTION: 42,
  FIELD_MEDIA: 43,
  MEDIA_SERVER_URL: 44,
  MEDIA_ORPHAN_DAYS: 45,
  ADVANCED_PARAM: 46,
  KEPT_MERKLE_ROOT: 48,
  PRUNED_MERKLE_ROOT: 49,
  REVOKED_KEY_PUB: 50,
  RECOMMENDED_RELAY: 51,
  TEMPLATE_HASH: 52,
  SUBJECT_HASH: 53,
  FIELD_METRIC: 54,
  FIELD_CITATION: 55,
  INVITE_ENDORSEMENTS: 56,
  ORG_ACTION: 57,
  FIELD_SUMMARY: 58,
  AUTHOR_AVATAR: 59,
  CONTACT_EMAIL: 60,
  CONTACT_PHONE: 61,
} as const;

export const DEFAULT_INVITE_ENDORSEMENTS = 1;

export const MEDIA_MIME_MAX_BYTES = {
  'image/webp': 512_000,
  'image/png': 2_097_152,
  'application/pdf': 2_097_152,
  'text/markdown': 2_097_152,
  'text/plain': 2_097_152,
  'text/csv': 2_097_152,
  'application/json': 2_097_152,
  'application/x-bibtex': 2_097_152,
  'application/x-research-info-systems': 2_097_152,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 2_097_152,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 2_097_152,
  'application/vnd.oasis.opendocument.text': 2_097_152,
  'application/vnd.oasis.opendocument.spreadsheet': 2_097_152,
} as const;

export type MediaMimeType = keyof typeof MEDIA_MIME_MAX_BYTES;

export type TagValue = (typeof Tag)[keyof typeof Tag] | number;

export interface StructuredSubtitleField {
  readonly fieldId: string;
  readonly label: string;
}

export interface StructuredTextField {
  readonly fieldId: string;
  readonly label: string;
  readonly text: string;
}

export interface StructuredSummaryField {
  readonly fieldId: string;
  readonly text: string;
}

export interface StructuredValueField {
  readonly fieldId: string;
  readonly label: string;
  readonly amountCents: number;
  readonly unit: string;
}

export interface StructuredLinkField {
  readonly fieldId: string;
  readonly label: string;
  readonly url: string;
}

export interface StructuredMediaField {
  readonly fieldId: string;
  readonly label: string;
  readonly sha256: string;
  readonly mimeType: MediaMimeType;
  readonly sizeBytes: number;
}

export interface StructuredTableField {
  readonly fieldId: string;
  readonly label: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export interface StructuredMetricField {
  readonly fieldId: string;
  readonly label: string;
  readonly value: number;
  readonly uncertainty?: number | undefined;
  readonly unit: string;
}

export interface StructuredCitationField {
  readonly fieldId: string;
  readonly label: string;
  readonly relation: CitationRelationValue;
  readonly targetDocIdHex?: string | undefined;
  readonly reference: string;
  readonly url?: string | undefined;
}

export interface TLVBlock {
  readonly tag: number;
  readonly value: Uint8Array;
}

export interface BinaryDocument {
  readonly version: number;
  readonly docType: number;
  readonly authorPub: Uint8Array;
  readonly seq: number;
  readonly signature: Uint8Array;
  readonly blocks: readonly TLVBlock[];
}

export interface UnsignedBinaryDocument {
  readonly version?: number;
  readonly docType: number;
  readonly authorPub: Uint8Array;
  readonly seq: number;
  readonly blocks: readonly TLVBlock[];
}

export interface ActiveMemberSnapshotRow {
  readonly pubKey: Uint8Array;
  readonly lastActivityMs: number;
}

export interface CosignatureEntry {
  readonly pubKey: Uint8Array;
  readonly signature: Uint8Array;
}
