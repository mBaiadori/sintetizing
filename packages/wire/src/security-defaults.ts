import { MEDIA_MIME_MAX_BYTES, WIRE_CONSTANTS } from './types.js';

/**
 * Camada 1 — Invariantes do protocolo binário (imutáveis por comunidade).
 * Alterar estes valores quebra a compatibilidade entre clientes.
 */
export const PROTOCOL_INVARIANTS = {
  VERSION: WIRE_CONSTANTS.VERSION,
  HEADER_SIZE: WIRE_CONSTANTS.HEADER_SIZE,
  AUTHOR_PUB_SIZE: WIRE_CONSTANTS.AUTHOR_PUB_SIZE,
  SEQ_SIZE: WIRE_CONSTANTS.SEQ_SIZE,
  SIGNATURE_SIZE: WIRE_CONSTANTS.SIGNATURE_SIZE,
  MAX_PACKET_SIZE: WIRE_CONSTANTS.MAX_PACKET_SIZE,
  MAX_GLOBAL_MEDIA_BYTES: Math.max(...Object.values(MEDIA_MIME_MAX_BYTES)),
} as const;

/**
 * Identificadores numéricos estáveis (Uint16BE) para blocos TLV `Tag.ADVANCED_PARAM (46)`.
 * Nunca reutilize um ID existente para outro significado.
 */
export const AdvancedParamId = {
  MAX_CLOCK_SKEW_SEC: 1,
  EPOCH_DAYS: 2,
  SNAPSHOT_GRACE_DAYS: 3,
  MAX_SUBJECTS_PER_EPOCH: 4,
  MAX_PROPOSALS_PER_EPOCH: 5,
  MAX_INVT_PER_EPOCH: 6,
  BOOTSTRAP_MAX_MEMBERS: 7,
  INVITE_ROTATION_WINDOW: 8,
  MEDIA_ORPHAN_DAYS: 9,
  MAX_MEDIA_BYTES_PER_FILE: 10,
  ORG_QUORUM_PCT: 11,
  MAX_ORG_ACTIONS_PER_EPOCH: 12,
} as const;

export type AdvancedParamIdValue = (typeof AdvancedParamId)[keyof typeof AdvancedParamId];

export interface AdvancedParamSpec<K extends string = string> {
  readonly id: AdvancedParamIdValue;
  readonly key: K;
  readonly defaultValue: number;
  readonly min: number;
  readonly max: number;
  readonly unit: string;
}

/**
 * Camada 2 — Parâmetros avançados da comunidade (Cold Start + evolução via .cmnt).
 * Cada item define valor inicial (cold start) e guardrails [min, max] obrigatórios.
 */
export const COMMUNITY_ADVANCED_DEFAULTS = {
  maxClockSkewSec: {
    id: AdvancedParamId.MAX_CLOCK_SKEW_SEC,
    key: 'maxClockSkewSec',
    defaultValue: 300,
    min: 60,
    max: 3_600,
    unit: 's',
  },
  epochDays: {
    id: AdvancedParamId.EPOCH_DAYS,
    key: 'epochDays',
    defaultValue: 30,
    min: 7,
    max: 365,
    unit: 'dias',
  },
  snapshotGraceDays: {
    id: AdvancedParamId.SNAPSHOT_GRACE_DAYS,
    key: 'snapshotGraceDays',
    defaultValue: 3,
    min: 1,
    max: 14,
    unit: 'dias',
  },
  maxSubjectsPerEpoch: {
    id: AdvancedParamId.MAX_SUBJECTS_PER_EPOCH,
    key: 'maxSubjectsPerEpoch',
    defaultValue: 20,
    min: 1,
    max: 200,
    unit: 'assuntos/época',
  },
  maxProposalsPerEpoch: {
    id: AdvancedParamId.MAX_PROPOSALS_PER_EPOCH,
    key: 'maxProposalsPerEpoch',
    defaultValue: 60,
    min: 5,
    max: 500,
    unit: 'propostas/época',
  },
  maxInvtPerEpoch: {
    id: AdvancedParamId.MAX_INVT_PER_EPOCH,
    key: 'maxInvtPerEpoch',
    defaultValue: 20,
    min: 1,
    max: 200,
    unit: 'pedidos/época',
  },
  bootstrapMaxMembers: {
    id: AdvancedParamId.BOOTSTRAP_MAX_MEMBERS,
    key: 'bootstrapMaxMembers',
    defaultValue: 10,
    min: 1,
    max: 100,
    unit: 'membros',
  },
  inviteRotationWindow: {
    id: AdvancedParamId.INVITE_ROTATION_WINDOW,
    key: 'inviteRotationWindow',
    defaultValue: 3,
    min: 1,
    max: 50,
    unit: 'entradas',
  },
  mediaOrphanDays: {
    id: AdvancedParamId.MEDIA_ORPHAN_DAYS,
    key: 'mediaOrphanDays',
    defaultValue: 30,
    min: 1,
    max: 365,
    unit: 'dias',
  },
  maxMediaBytesPerFile: {
    id: AdvancedParamId.MAX_MEDIA_BYTES_PER_FILE,
    key: 'maxMediaBytesPerFile',
    defaultValue: PROTOCOL_INVARIANTS.MAX_GLOBAL_MEDIA_BYTES,
    min: 65_536,
    max: PROTOCOL_INVARIANTS.MAX_GLOBAL_MEDIA_BYTES,
    unit: 'bytes',
  },
  orgQuorumPct: {
    id: AdvancedParamId.ORG_QUORUM_PCT,
    key: 'orgQuorumPct',
    defaultValue: 15,
    min: 1,
    max: 100,
    unit: '%',
  },
  maxOrgActionsPerEpoch: {
    id: AdvancedParamId.MAX_ORG_ACTIONS_PER_EPOCH,
    key: 'maxOrgActionsPerEpoch',
    defaultValue: 10,
    min: 1,
    max: 200,
    unit: 'ações/época',
  },
} as const satisfies Record<string, AdvancedParamSpec>;

export type CommunityAdvancedParamKey = keyof typeof COMMUNITY_ADVANCED_DEFAULTS;

export type CommunityAdvancedParams = {
  readonly [K in CommunityAdvancedParamKey]: number;
};

export type CommunityAdvancedParamsPatch = Partial<CommunityAdvancedParams>;

const ADVANCED_PARAM_SPECS_LIST: readonly AdvancedParamSpec<CommunityAdvancedParamKey>[] =
  Object.values(COMMUNITY_ADVANCED_DEFAULTS);

const SPEC_BY_ID = new Map<number, AdvancedParamSpec<CommunityAdvancedParamKey>>(
  ADVANCED_PARAM_SPECS_LIST.map((spec) => [spec.id, spec]),
);

export function getAdvancedParamSpecById(
  paramId: number,
): AdvancedParamSpec<CommunityAdvancedParamKey> | null {
  return SPEC_BY_ID.get(paramId) ?? null;
}

export function getAdvancedParamSpecByKey(
  key: CommunityAdvancedParamKey,
): AdvancedParamSpec<CommunityAdvancedParamKey> {
  return COMMUNITY_ADVANCED_DEFAULTS[key];
}

/**
 * Retorna o conjunto completo de parâmetros avançados de Cold Start.
 */
export function getDefaultCommunityAdvancedParams(): CommunityAdvancedParams {
  return {
    maxClockSkewSec: COMMUNITY_ADVANCED_DEFAULTS.maxClockSkewSec.defaultValue,
    epochDays: COMMUNITY_ADVANCED_DEFAULTS.epochDays.defaultValue,
    snapshotGraceDays: COMMUNITY_ADVANCED_DEFAULTS.snapshotGraceDays.defaultValue,
    maxSubjectsPerEpoch: COMMUNITY_ADVANCED_DEFAULTS.maxSubjectsPerEpoch.defaultValue,
    maxProposalsPerEpoch: COMMUNITY_ADVANCED_DEFAULTS.maxProposalsPerEpoch.defaultValue,
    maxInvtPerEpoch: COMMUNITY_ADVANCED_DEFAULTS.maxInvtPerEpoch.defaultValue,
    bootstrapMaxMembers: COMMUNITY_ADVANCED_DEFAULTS.bootstrapMaxMembers.defaultValue,
    inviteRotationWindow: COMMUNITY_ADVANCED_DEFAULTS.inviteRotationWindow.defaultValue,
    mediaOrphanDays: COMMUNITY_ADVANCED_DEFAULTS.mediaOrphanDays.defaultValue,
    maxMediaBytesPerFile: COMMUNITY_ADVANCED_DEFAULTS.maxMediaBytesPerFile.defaultValue,
    orgQuorumPct: COMMUNITY_ADVANCED_DEFAULTS.orgQuorumPct.defaultValue,
    maxOrgActionsPerEpoch: COMMUNITY_ADVANCED_DEFAULTS.maxOrgActionsPerEpoch.defaultValue,
  };
}

/**
 * Aplica uma sequência de patches (ex.: v1 -> v2 -> vN) sobre o Cold Start,
 * ignorando valores fora dos guardrails [min, max].
 */
export function resolveCommunityAdvancedParams(
  base: CommunityAdvancedParams,
  patch: CommunityAdvancedParamsPatch,
): CommunityAdvancedParams {
  const next: Record<CommunityAdvancedParamKey, number> = { ...base };
  for (const spec of ADVANCED_PARAM_SPECS_LIST) {
    const candidate = patch[spec.key];
    if (
      typeof candidate === 'number' &&
      Number.isInteger(candidate) &&
      candidate >= spec.min &&
      candidate <= spec.max
    ) {
      next[spec.key] = candidate;
    }
  }
  return next;
}

/**
 * Camada 3 — Proteção física e operacional do Relay (defaults do projeto).
 * O operador da VPS pode sobrescrever via variáveis de ambiente, mas nunca
 * permitir que uma comunidade externa afrouxe limites físicos de IP/conexão.
 */
export const RELAY_INFRA_DEFAULTS = {
  maxConnectionsPerIp: 20,
  maxEventsPerMinPerIp: 120,
  maxBytesPerMinPerIp: 512_000,
  maxEventsPerMinPerPub: 60,
  maxSubscriptionsPerConn: 16,
  idleTimeoutMs: 120_000,
  maxFutureSkewSec: 300,
} as const;

export interface RelayInfraLimits {
  readonly maxConnectionsPerIp: number;
  readonly maxEventsPerMinPerIp: number;
  readonly maxBytesPerMinPerIp: number;
  readonly maxEventsPerMinPerPub: number;
  readonly maxSubscriptionsPerConn: number;
  readonly idleTimeoutMs: number;
  readonly maxFutureSkewSec: number;
}
