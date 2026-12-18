import { ConfigKind, type ConfigKindValue, DocType, type DocTypeValue } from '@sintetizing/wire';

/**
 * Centralizador de prazos, limites e políticas de Push Notifications do Sintetize.
 * Altere aqui para ajustar antecedência de alertas, janelas de silêncio, limites de texto e defaults.
 */
export const PUSH_POLICY_DEFAULTS = {
  /** Antecedências (em horas) antes do `DEADLINE` para disparar alertas de prazo. */
  deadlineLeadHours: [24, 2] as readonly number[],
  /** Intervalo do agendador de prazos no Relay/Worker (ms). */
  deadlineCronIntervalMs: 5 * 60 * 1000,
  /** Hora local padrão para envio do resumo diário (0..23). */
  digestDailyHourLocal: 9,
  /** Dia da semana padrão para resumo semanal (0 = domingo .. 6 = sábado). */
  digestWeeklyDay: 1,
  /** Janela de silêncio padrão (22:00 às 08:00). */
  defaultQuietHours: {
    enabled: true,
    startHour: 22,
    endHour: 8,
    timezone: 'America/Sao_Paulo',
  },
  /** Tempo mínimo entre alertas repetidos com a mesma tag (ms). */
  cooldownPerTagMs: 15 * 60 * 1000,
  /** Limites de tamanho para exibição segura e teto de payload Web Push (<= 2 KB). */
  maxTitleChars: 80,
  maxBodyChars: 160,
  maxPayloadBytes: 2048,
  /** Tolerância de relógio (segundos) para autenticação de inscrição/remoção via evento Nostr. */
  authEventMaxSkewSec: 300,
  /** Frequência padrão de entrega para novas contas/dispositivos. */
  defaultFrequency: 'immediate' as const,
  /** Categorias ligadas/desligadas por padrão. */
  defaultCategories: {
    deadlines: true,
    governanceRules: true,
    executionProofs: true,
    investments: true,
    newSubjects: true,
    proposalsScope: 'followed' as const,
    chatDigest: false,
    membershipChanges: false,
  },
} as const;

export type NotificationFrequency = 'immediate' | 'daily' | 'weekly' | 'muted';

export type ProposalsAlertScope = 'none' | 'followed' | 'all';

export interface AlertCategoryToggles {
  readonly deadlines: boolean;
  readonly governanceRules: boolean;
  readonly executionProofs: boolean;
  readonly investments: boolean;
  readonly newSubjects: boolean;
  readonly proposalsScope: ProposalsAlertScope;
  readonly chatDigest: boolean;
  readonly membershipChanges: boolean;
}

export interface QuietHoursConfig {
  readonly enabled: boolean;
  readonly startHour: number;
  readonly endHour: number;
  readonly timezone: string;
}

export interface CommunityNotificationOverride {
  readonly frequency?: NotificationFrequency | undefined;
  readonly categories?: Partial<AlertCategoryToggles> | undefined;
  readonly mutedUntilMs?: number | null | undefined;
}

export interface MemberNotificationPreferences {
  readonly version: 1;
  readonly updatedAtMs: number;
  readonly defaultFrequency: NotificationFrequency;
  readonly defaultCategories: AlertCategoryToggles;
  readonly quietHours: QuietHoursConfig;
  readonly byCommunity: Readonly<Record<string, CommunityNotificationOverride>>;
}

export interface EffectiveCommunityPushPrefs {
  readonly frequency: NotificationFrequency;
  readonly categories: AlertCategoryToggles;
  readonly quietHours: QuietHoursConfig;
  readonly mutedUntilMs: number | null;
}

export type PushAlertKind =
  | 'deadline'
  | 'governance'
  | 'proposal'
  | 'execution'
  | 'investment'
  | 'subject'
  | 'chat'
  | 'membership'
  | 'digest'
  | 'test';

export type PushAlertPolicyCategory =
  | 'deadlines'
  | 'governanceRules'
  | 'executionProofs'
  | 'investments'
  | 'newSubjects'
  | 'proposalsScope'
  | 'chatDigest'
  | 'membershipChanges';

export interface PushNotificationPayload {
  readonly v: 1;
  readonly communityId: string;
  readonly kind: PushAlertKind;
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  readonly path: string;
  readonly timestampMs: number;
}

export interface EvaluateDocumentPushAlertInput {
  readonly communityId: string;
  readonly communityTitle?: string | undefined;
  readonly docType: DocTypeValue | number;
  readonly configKind?: ConfigKindValue | number | undefined;
  readonly scope?: string | undefined;
  readonly title?: string | undefined;
  readonly authorName?: string | undefined;
  readonly docIdHex: string;
  readonly nowMs: number;
}

export interface EvaluatedDocumentPushAlert {
  readonly category: PushAlertPolicyCategory;
  readonly isUrgent: boolean;
  readonly scope: string | null;
  readonly payload: PushNotificationPayload;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNotificationFrequency(value: unknown): value is NotificationFrequency {
  return value === 'immediate' || value === 'daily' || value === 'weekly' || value === 'muted';
}

function isProposalsAlertScope(value: unknown): value is ProposalsAlertScope {
  return value === 'none' || value === 'followed' || value === 'all';
}

function sanitizeHour(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const intVal = Math.trunc(value);
  if (intVal < 0 || intVal > 23) {
    return fallback;
  }
  return intVal;
}

function sanitizeTimezone(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) {
    return fallback;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return trimmed;
  } catch {
    return fallback;
  }
}

function sanitizeCategoryToggles(
  raw: unknown,
  fallback: AlertCategoryToggles,
): AlertCategoryToggles {
  if (!isPlainObject(raw)) {
    return fallback;
  }
  return {
    deadlines: typeof raw['deadlines'] === 'boolean' ? raw['deadlines'] : fallback.deadlines,
    governanceRules:
      typeof raw['governanceRules'] === 'boolean'
        ? raw['governanceRules']
        : fallback.governanceRules,
    executionProofs:
      typeof raw['executionProofs'] === 'boolean'
        ? raw['executionProofs']
        : fallback.executionProofs,
    investments:
      typeof raw['investments'] === 'boolean' ? raw['investments'] : fallback.investments,
    newSubjects:
      typeof raw['newSubjects'] === 'boolean' ? raw['newSubjects'] : fallback.newSubjects,
    proposalsScope: isProposalsAlertScope(raw['proposalsScope'])
      ? raw['proposalsScope']
      : fallback.proposalsScope,
    chatDigest: typeof raw['chatDigest'] === 'boolean' ? raw['chatDigest'] : fallback.chatDigest,
    membershipChanges:
      typeof raw['membershipChanges'] === 'boolean'
        ? raw['membershipChanges']
        : fallback.membershipChanges,
  };
}

function sanitizePartialCategoryToggles(raw: unknown): Partial<AlertCategoryToggles> | undefined {
  if (!isPlainObject(raw)) {
    return undefined;
  }
  const out: {
    deadlines?: boolean;
    governanceRules?: boolean;
    executionProofs?: boolean;
    investments?: boolean;
    newSubjects?: boolean;
    proposalsScope?: ProposalsAlertScope;
    chatDigest?: boolean;
    membershipChanges?: boolean;
  } = {};

  if (typeof raw['deadlines'] === 'boolean') {
    out.deadlines = raw['deadlines'];
  }
  if (typeof raw['governanceRules'] === 'boolean') {
    out.governanceRules = raw['governanceRules'];
  }
  if (typeof raw['executionProofs'] === 'boolean') {
    out.executionProofs = raw['executionProofs'];
  }
  if (typeof raw['investments'] === 'boolean') {
    out.investments = raw['investments'];
  }
  if (typeof raw['newSubjects'] === 'boolean') {
    out.newSubjects = raw['newSubjects'];
  }
  if (isProposalsAlertScope(raw['proposalsScope'])) {
    out.proposalsScope = raw['proposalsScope'];
  }
  if (typeof raw['chatDigest'] === 'boolean') {
    out.chatDigest = raw['chatDigest'];
  }
  if (typeof raw['membershipChanges'] === 'boolean') {
    out.membershipChanges = raw['membershipChanges'];
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Cria o objeto padrão de preferências de notificação do membro.
 */
export function createDefaultNotificationPreferences(
  nowMs: number,
  timezone?: string,
): MemberNotificationPreferences {
  return {
    version: 1,
    updatedAtMs: Math.max(0, Math.trunc(nowMs)),
    defaultFrequency: PUSH_POLICY_DEFAULTS.defaultFrequency,
    defaultCategories: { ...PUSH_POLICY_DEFAULTS.defaultCategories },
    quietHours: {
      enabled: PUSH_POLICY_DEFAULTS.defaultQuietHours.enabled,
      startHour: PUSH_POLICY_DEFAULTS.defaultQuietHours.startHour,
      endHour: PUSH_POLICY_DEFAULTS.defaultQuietHours.endHour,
      timezone: sanitizeTimezone(timezone, PUSH_POLICY_DEFAULTS.defaultQuietHours.timezone),
    },
    byCommunity: {},
  };
}

/**
 * Valida e sanitiza preferências vindas de armazenamento local, rede ou HTTP.
 */
export function sanitizeNotificationPreferences(
  raw: unknown,
  nowMs: number,
): MemberNotificationPreferences {
  const defaults = createDefaultNotificationPreferences(nowMs);
  if (!isPlainObject(raw)) {
    return defaults;
  }

  const updatedAtMs =
    typeof raw['updatedAtMs'] === 'number' &&
    Number.isFinite(raw['updatedAtMs']) &&
    raw['updatedAtMs'] >= 0
      ? Math.trunc(raw['updatedAtMs'])
      : defaults.updatedAtMs;

  const defaultFrequency = isNotificationFrequency(raw['defaultFrequency'])
    ? raw['defaultFrequency']
    : defaults.defaultFrequency;

  const defaultCategories = sanitizeCategoryToggles(
    raw['defaultCategories'],
    defaults.defaultCategories,
  );

  const rawQuiet = raw['quietHours'];
  const quietHours: QuietHoursConfig = isPlainObject(rawQuiet)
    ? {
        enabled:
          typeof rawQuiet['enabled'] === 'boolean'
            ? rawQuiet['enabled']
            : defaults.quietHours.enabled,
        startHour: sanitizeHour(rawQuiet['startHour'], defaults.quietHours.startHour),
        endHour: sanitizeHour(rawQuiet['endHour'], defaults.quietHours.endHour),
        timezone: sanitizeTimezone(rawQuiet['timezone'], defaults.quietHours.timezone),
      }
    : defaults.quietHours;

  const byCommunity: Record<string, CommunityNotificationOverride> = {};
  if (isPlainObject(raw['byCommunity'])) {
    const entries = Object.entries(raw['byCommunity']).slice(0, 100);
    for (const [communityId, overrideRaw] of entries) {
      const cleanId = communityId.trim();
      if (!cleanId || cleanId.length > 128 || !isPlainObject(overrideRaw)) {
        continue;
      }
      const categories = sanitizePartialCategoryToggles(overrideRaw['categories']);
      const frequency = isNotificationFrequency(overrideRaw['frequency'])
        ? overrideRaw['frequency']
        : undefined;
      const mutedUntilMs =
        typeof overrideRaw['mutedUntilMs'] === 'number' &&
        Number.isFinite(overrideRaw['mutedUntilMs']) &&
        overrideRaw['mutedUntilMs'] >= 0
          ? Math.trunc(overrideRaw['mutedUntilMs'])
          : overrideRaw['mutedUntilMs'] === null
            ? null
            : undefined;

      const overrideObj: {
        frequency?: NotificationFrequency;
        categories?: Partial<AlertCategoryToggles>;
        mutedUntilMs?: number | null;
      } = {};
      if (frequency !== undefined) {
        overrideObj.frequency = frequency;
      }
      if (categories !== undefined) {
        overrideObj.categories = categories;
      }
      if (mutedUntilMs !== undefined) {
        overrideObj.mutedUntilMs = mutedUntilMs;
      }
      if (Object.keys(overrideObj).length > 0) {
        byCommunity[cleanId] = overrideObj;
      }
    }
  }

  return {
    version: 1,
    updatedAtMs,
    defaultFrequency,
    defaultCategories,
    quietHours,
    byCommunity,
  };
}

/**
 * Resolve as preferências efetivas de uma comunidade mesclando defaults com overrides.
 */
export function resolveCommunityPushPrefs(
  prefs: MemberNotificationPreferences,
  communityId: string,
): EffectiveCommunityPushPrefs {
  const override = prefs.byCommunity[communityId];
  return {
    frequency: override?.frequency ?? prefs.defaultFrequency,
    categories: override?.categories
      ? {
          ...prefs.defaultCategories,
          ...override.categories,
        }
      : prefs.defaultCategories,
    quietHours: prefs.quietHours,
    mutedUntilMs: override?.mutedUntilMs ?? null,
  };
}

function getLocalHourInTimezone(nowMs: number, timezone: string): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      hour12: false,
    });
    const parts = formatter.formatToParts(new Date(nowMs));
    const hourPart = parts.find((p) => p.type === 'hour')?.value;
    if (hourPart !== undefined) {
      const parsed = Number.parseInt(hourPart, 10);
      if (Number.isFinite(parsed)) {
        return parsed === 24 ? 0 : Math.max(0, Math.min(23, parsed));
      }
    }
  } catch {
    // Fallback para UTC se timezone inválido no runtime
  }
  return new Date(nowMs).getUTCHours();
}

/**
 * Verifica se o instante `nowMs` cai dentro da janela de silêncio configurada.
 */
export function isWithinQuietHours(quietHours: QuietHoursConfig, nowMs: number): boolean {
  if (!quietHours.enabled) {
    return false;
  }
  const { startHour, endHour } = quietHours;
  if (startHour === endHour) {
    return false;
  }
  const currentHour = getLocalHourInTimezone(nowMs, quietHours.timezone);
  if (startHour < endHour) {
    return currentHour >= startHour && currentHour < endHour;
  }
  return currentHour >= startHour || currentHour < endHour;
}

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      out += ' ';
    } else {
      out += input[i]!;
    }
  }
  return out;
}

function hasControlOrWhitespace(input: string): boolean {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || /\s/.test(input[i]!)) {
      return true;
    }
  }
  return false;
}

/**
 * Remove caracteres de controle e trunca texto mantendo legibilidade na notificação.
 */
export function truncatePushText(text: string, maxChars: number): string {
  const normalized = stripControlChars(text).replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) {
    return normalized;
  }
  if (maxChars <= 1) {
    return normalized.slice(0, Math.max(0, maxChars));
  }
  return `${normalized.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Garante rota relativa segura dentro do PWA para evitar open redirect no `notificationclick`.
 */
export function sanitizePushPath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || hasControlOrWhitespace(trimmed)) {
    return '/';
  }
  return trimmed;
}

function buildSubjectPath(communityId: string, scope?: string): string {
  const c = encodeURIComponent(communityId);
  if (scope && scope.trim().length > 0) {
    return sanitizePushPath(`/c/${c}/workspace/geral/s/${encodeURIComponent(scope.trim())}`);
  }
  return sanitizePushPath(`/c/${c}/feed`);
}

function buildPrefix(communityTitle?: string): string {
  const clean = communityTitle ? truncatePushText(communityTitle, 28) : '';
  return clean ? `${clean}: ` : '';
}

/**
 * Avalia um documento TLV aceito e gera o payload descritivo de alerta correspondente,
 * ou `null` para eventos silenciosos (PICK avulso, CHAT_DRAFT, SNAPSHOT, PROPOSAL_TEMPLATE).
 */
export function evaluateDocumentPushAlert(
  input: EvaluateDocumentPushAlertInput,
): EvaluatedDocumentPushAlert | null {
  const { communityId, communityTitle, docType, configKind, scope, title, authorName, docIdHex } =
    input;
  const nowMs = Math.max(0, Math.trunc(input.nowMs));
  const prefix = buildPrefix(communityTitle);
  const cleanTitle = title ? truncatePushText(title, 90) : '';
  const cleanAuthor = authorName ? truncatePushText(authorName, 32) : '';
  const cleanScope = scope?.trim() ? scope.trim() : null;
  const cEncoded = encodeURIComponent(communityId);

  switch (docType) {
    case DocType.CONFIG: {
      if (configKind === ConfigKind.SUBJECT) {
        return {
          category: 'newSubjects',
          isUrgent: false,
          scope: cleanScope,
          payload: {
            v: 1,
            communityId,
            kind: 'subject',
            title: truncatePushText(
              `${prefix}Novo assunto aberto`,
              PUSH_POLICY_DEFAULTS.maxTitleChars,
            ),
            body: truncatePushText(
              cleanTitle || 'Um novo assunto entrou na pauta da comunidade.',
              PUSH_POLICY_DEFAULTS.maxBodyChars,
            ),
            tag: `stze:subject:${communityId}:${cleanScope ?? docIdHex.slice(0, 12)}`,
            path: buildSubjectPath(communityId, cleanScope ?? undefined),
            timestampMs: nowMs,
          },
        };
      }
      if (configKind === ConfigKind.COMMUNITY) {
        return {
          category: 'governanceRules',
          isUrgent: true,
          scope: cleanScope,
          payload: {
            v: 1,
            communityId,
            kind: 'governance',
            title: truncatePushText(
              `${prefix}Alteração de regras proposta`,
              PUSH_POLICY_DEFAULTS.maxTitleChars,
            ),
            body: truncatePushText(
              cleanTitle || 'Há uma nova proposta de alteração nas regras da comunidade.',
              PUSH_POLICY_DEFAULTS.maxBodyChars,
            ),
            tag: `stze:gov:${communityId}:${docIdHex.slice(0, 12)}`,
            path: sanitizePushPath(`/c/${cEncoded}/settings`),
            timestampMs: nowMs,
          },
        };
      }
      return null;
    }

    case DocType.COMMUNITY_PICK: {
      return {
        category: 'governanceRules',
        isUrgent: true,
        scope: cleanScope,
        payload: {
          v: 1,
          communityId,
          kind: 'governance',
          title: truncatePushText(
            `${prefix}Votação de governança atualizada`,
            PUSH_POLICY_DEFAULTS.maxTitleChars,
          ),
          body: truncatePushText(
            cleanTitle || 'Um apoio em alteração de regras foi registrado na comunidade.',
            PUSH_POLICY_DEFAULTS.maxBodyChars,
          ),
          tag: `stze:gov-pick:${communityId}`,
          path: sanitizePushPath(`/c/${cEncoded}/settings`),
          timestampMs: nowMs,
        },
      };
    }

    case DocType.PROPOSAL: {
      const subjectLabel = cleanTitle ? `“${cleanTitle}”` : 'um assunto da comunidade';
      const authorLabel = cleanAuthor ? ` por ${cleanAuthor}` : '';
      return {
        category: 'proposalsScope',
        isUrgent: false,
        scope: cleanScope,
        payload: {
          v: 1,
          communityId,
          kind: 'proposal',
          title: truncatePushText(
            `${prefix}Nova proposta publicada`,
            PUSH_POLICY_DEFAULTS.maxTitleChars,
          ),
          body: truncatePushText(
            `Proposta enviada${authorLabel}: ${subjectLabel}`,
            PUSH_POLICY_DEFAULTS.maxBodyChars,
          ),
          tag: `stze:proposal:${communityId}:${cleanScope ?? docIdHex.slice(0, 12)}`,
          path: buildSubjectPath(communityId, cleanScope ?? undefined),
          timestampMs: nowMs,
        },
      };
    }

    case DocType.EXECUTION: {
      return {
        category: 'executionProofs',
        isUrgent: true,
        scope: cleanScope,
        payload: {
          v: 1,
          communityId,
          kind: 'execution',
          title: truncatePushText(
            `${prefix}Comprovação de execução anexada`,
            PUSH_POLICY_DEFAULTS.maxTitleChars,
          ),
          body: truncatePushText(
            cleanTitle || 'Uma decisão aprovada recebeu evidência de execução.',
            PUSH_POLICY_DEFAULTS.maxBodyChars,
          ),
          tag: `stze:exec:${communityId}:${cleanScope ?? docIdHex.slice(0, 12)}`,
          path: buildSubjectPath(communityId, cleanScope ?? undefined),
          timestampMs: nowMs,
        },
      };
    }

    case DocType.INVESTMENT:
    case DocType.INVESTMENT_PICK: {
      return {
        category: 'investments',
        isUrgent: true,
        scope: cleanScope,
        payload: {
          v: 1,
          communityId,
          kind: 'investment',
          title: truncatePushText(
            `${prefix}Movimentação em investimentos`,
            PUSH_POLICY_DEFAULTS.maxTitleChars,
          ),
          body: truncatePushText(
            cleanTitle || 'Há registro de aporte ou resgate aguardando atenção.',
            PUSH_POLICY_DEFAULTS.maxBodyChars,
          ),
          tag: `stze:invt:${communityId}`,
          path: sanitizePushPath(`/c/${cEncoded}/investments`),
          timestampMs: nowMs,
        },
      };
    }

    case DocType.CHAT_MESSAGE: {
      const bodyPrefix = cleanAuthor ? `${cleanAuthor}: ` : '';
      return {
        category: 'chatDigest',
        isUrgent: false,
        scope: cleanScope,
        payload: {
          v: 1,
          communityId,
          kind: 'chat',
          title: truncatePushText(
            `${prefix}Novo comentário no debate`,
            PUSH_POLICY_DEFAULTS.maxTitleChars,
          ),
          body: truncatePushText(
            `${bodyPrefix}${cleanTitle || 'Nova mensagem em assunto da comunidade.'}`,
            PUSH_POLICY_DEFAULTS.maxBodyChars,
          ),
          tag: `stze:chat:${communityId}:${cleanScope ?? 'geral'}`,
          path: buildSubjectPath(communityId, cleanScope ?? undefined),
          timestampMs: nowMs,
        },
      };
    }

    case DocType.MEMB_JOIN:
    case DocType.MEMB_LEAVE: {
      const isJoin = docType === DocType.MEMB_JOIN;
      return {
        category: 'membershipChanges',
        isUrgent: false,
        scope: null,
        payload: {
          v: 1,
          communityId,
          kind: 'membership',
          title: truncatePushText(
            `${prefix}${isJoin ? 'Novo membro na comunidade' : 'Saída de membro'}`,
            PUSH_POLICY_DEFAULTS.maxTitleChars,
          ),
          body: truncatePushText(
            cleanAuthor
              ? `${cleanAuthor} ${isJoin ? 'entrou na' : 'saiu da'} comunidade.`
              : isJoin
                ? 'Um novo membro ingressou na comunidade.'
                : 'Um membro deixou a comunidade.',
            PUSH_POLICY_DEFAULTS.maxBodyChars,
          ),
          tag: `stze:memb:${communityId}`,
          path: sanitizePushPath(`/c/${cEncoded}/members`),
          timestampMs: nowMs,
        },
      };
    }

    case DocType.PICK:
    case DocType.CHAT_DRAFT:
    case DocType.SNAPSHOT:
    case DocType.PROPOSAL_TEMPLATE:
    default:
      return null;
  }
}

/**
 * Decide se um alerta deve ser enviado agora, enfileirado para resumo ou ignorado.
 */
export function shouldDeliverAlert(
  prefs: EffectiveCommunityPushPrefs,
  category: PushAlertPolicyCategory,
  isUrgent: boolean,
  isFollowedSubject: boolean,
  nowMs: number,
): 'send_now' | 'queue_digest' | 'skip' {
  if (prefs.frequency === 'muted') {
    return 'skip';
  }
  if (prefs.mutedUntilMs !== null && nowMs < prefs.mutedUntilMs) {
    return 'skip';
  }

  let enabled = false;
  switch (category) {
    case 'deadlines':
      enabled = prefs.categories.deadlines;
      break;
    case 'governanceRules':
      enabled = prefs.categories.governanceRules;
      break;
    case 'executionProofs':
      enabled = prefs.categories.executionProofs;
      break;
    case 'investments':
      enabled = prefs.categories.investments;
      break;
    case 'newSubjects':
      enabled = prefs.categories.newSubjects;
      break;
    case 'proposalsScope':
      if (prefs.categories.proposalsScope === 'all') {
        enabled = true;
      } else if (prefs.categories.proposalsScope === 'followed') {
        enabled = isFollowedSubject;
      }
      break;
    case 'chatDigest':
      enabled = prefs.categories.chatDigest;
      break;
    case 'membershipChanges':
      enabled = prefs.categories.membershipChanges;
      break;
  }

  if (!enabled) {
    return 'skip';
  }

  if (isUrgent) {
    return 'send_now';
  }

  if (prefs.frequency === 'daily' || prefs.frequency === 'weekly') {
    return 'queue_digest';
  }

  if (isWithinQuietHours(prefs.quietHours, nowMs)) {
    return 'queue_digest';
  }

  return 'send_now';
}

/**
 * Monta payload descritivo de alerta de prazo próximo (24h / 2h).
 */
export function buildDeadlinePushPayload(input: {
  readonly communityId: string;
  readonly communityTitle?: string | undefined;
  readonly scope: string;
  readonly title?: string | undefined;
  readonly leadHours: number;
  readonly nowMs: number;
}): PushNotificationPayload {
  const prefix = buildPrefix(input.communityTitle);
  const cleanTitle = input.title ? truncatePushText(input.title, 90) : 'Assunto em votação';
  const hoursLabel = input.leadHours === 1 ? '1 hora' : `${input.leadHours} horas`;
  return {
    v: 1,
    communityId: input.communityId,
    kind: 'deadline',
    title: truncatePushText(
      `${prefix}Prazo encerra em menos de ${hoursLabel}`,
      PUSH_POLICY_DEFAULTS.maxTitleChars,
    ),
    body: truncatePushText(
      `“${cleanTitle}” ainda aceita apoios antes do fechamento.`,
      PUSH_POLICY_DEFAULTS.maxBodyChars,
    ),
    tag: `stze:deadline:${input.communityId}:${input.scope}:${input.leadHours}h`,
    path: buildSubjectPath(input.communityId, input.scope),
    timestampMs: Math.max(0, Math.trunc(input.nowMs)),
  };
}

/**
 * Monta payload descritivo de resumo acumulado (diário, semanal ou pós-silêncio).
 */
export function buildDigestPushPayload(input: {
  readonly communityId: string;
  readonly communityTitle?: string | undefined;
  readonly count: number;
  readonly latestTitle?: string | undefined;
  readonly nowMs: number;
}): PushNotificationPayload {
  const prefix = buildPrefix(input.communityTitle);
  const itemLabel =
    input.count === 1 ? '1 atualização importante' : `${input.count} atualizações importantes`;
  const detail = input.latestTitle
    ? `${itemLabel} (última: ${truncatePushText(input.latestTitle, 80)})`
    : `${itemLabel} aguardando sua revisão.`;
  return {
    v: 1,
    communityId: input.communityId,
    kind: 'digest',
    title: truncatePushText(`${prefix}Resumo de atividades`, PUSH_POLICY_DEFAULTS.maxTitleChars),
    body: truncatePushText(detail, PUSH_POLICY_DEFAULTS.maxBodyChars),
    tag: `stze:digest:${input.communityId}`,
    path: sanitizePushPath(`/c/${encodeURIComponent(input.communityId)}/feed`),
    timestampMs: Math.max(0, Math.trunc(input.nowMs)),
  };
}

/**
 * Monta payload de teste de push notification.
 */
export function buildTestPushPayload(input: {
  readonly communityId: string;
  readonly communityTitle?: string | undefined;
  readonly nowMs: number;
}): PushNotificationPayload {
  const prefix = buildPrefix(input.communityTitle);
  return {
    v: 1,
    communityId: input.communityId,
    kind: 'test',
    title: truncatePushText(`${prefix}Notificações ativas`, PUSH_POLICY_DEFAULTS.maxTitleChars),
    body: truncatePushText(
      'Este dispositivo está pronto para receber alertas importantes da comunidade.',
      PUSH_POLICY_DEFAULTS.maxBodyChars,
    ),
    tag: `stze:test:${input.communityId}`,
    path: sanitizePushPath(`/c/${encodeURIComponent(input.communityId)}/feed`),
    timestampMs: Math.max(0, Math.trunc(input.nowMs)),
  };
}

/**
 * Retorna qual janela de antecedência (ex.: 24h ou 2h) deve disparar agora para um `deadlineMs`,
 * ou `null` caso não esteja em nenhuma janela pendente.
 */
export function evaluateDeadlineAlertWindow(
  deadlineMs: number,
  nowMs: number,
  alreadySentLeadHours: ReadonlySet<number>,
): number | null {
  const remainingMs = deadlineMs - nowMs;
  if (remainingMs <= 0) {
    return null;
  }
  const sorted = [...PUSH_POLICY_DEFAULTS.deadlineLeadHours].sort((a, b) => a - b);
  for (const leadHours of sorted) {
    const windowMs = leadHours * 60 * 60 * 1000;
    if (remainingMs <= windowMs && !alreadySentLeadHours.has(leadHours)) {
      return leadHours;
    }
  }
  return null;
}
