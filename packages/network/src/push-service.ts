import {
  buildDeadlinePushPayload,
  buildDigestPushPayload,
  buildTestPushPayload,
  type EffectiveCommunityPushPrefs,
  evaluateDeadlineAlertWindow,
  evaluateDocumentPushAlert,
  PUSH_POLICY_DEFAULTS,
  type PushNotificationPayload,
  resolveCommunityPushPrefs,
  sanitizeNotificationPreferences,
  shouldDeliverAlert,
} from '@sintetizing/domain';
import {
  ConfigKind,
  DocType,
  readConfigKindBlock,
  readDeadlineBlock,
  readUtf8Block,
  Tag,
  unpackAndVerifyDocument,
  WIRE_CONSTANTS,
} from '@sintetizing/wire';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { type Event, validateEvent, verifyEvent } from 'nostr-tools';
import webpush, { type PushSubscription as WebPushSubscription, WebPushError } from 'web-push';
import { base64ToBytes, SINTETIZE_CHAT_NOSTR_KIND, SINTETIZE_NOSTR_KIND } from './nostr-codec.js';
import { type PushAuthAction, SINTETIZE_PUSH_AUTH_KIND } from './notification-prefs.js';

export interface RelayPushServiceOptions {
  readonly dataDir?: string | undefined;
  readonly onLog?: ((message: string) => void) | undefined;
  readonly allowedOrigins?: readonly string[] | undefined;
  readonly resolveClientIp?: ((req: IncomingMessage) => string) | undefined;
  readonly isKnownCommunityParticipant?:
    ((communityId: string, nostrPubkey: string) => boolean) | undefined;
}

interface StoredVapidKeys {
  readonly publicKey: string;
  readonly privateKey: string;
  readonly subject: string;
}

interface StoredPushSubscriptionRecord {
  readonly key: string;
  readonly nostrPubkey: string;
  readonly communityId: string;
  readonly deviceIdHash: string;
  readonly subscription: WebPushSubscription;
  readonly prefs: EffectiveCommunityPushPrefs;
  readonly updatedAtMs: number;
}

interface TrackedSubjectDeadline {
  readonly communityId: string;
  readonly scope: string;
  readonly title: string;
  readonly deadlineMs: number;
  readonly sentLeadHours: Set<number>;
}

interface QueuedDigestEntry {
  readonly count: number;
  readonly latestTitle: string;
  readonly queuedAtMs: number;
}

const ALLOWED_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
]);

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.apple.com',
  '.notify.windows.com',
  '.fcm.googleapis.com',
] as const;

const MAX_HTTP_BODY_BYTES = 16_384;
const DIGEST_FLUSH_INTERVAL_MS = 60 * 60 * 1000;
const PUSH_HTTP_RATE_WINDOW_MS = 60_000;
const PUSH_HTTP_MAX_REQ_PER_MIN = 30;
const PUSH_TEST_MAX_REQ_PER_MIN = 5;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) {
      return true;
    }
    if (a === 169 && b === 254) {
      return true;
    }
    if (a === 192 && b === 168) {
      return true;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return true;
    }
  }
  return false;
}

/**
 * Valida endpoint Web Push contra SSRF (somente HTTPS e provedores Push reconhecidos).
 */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length === 0 || endpoint.length > 2048) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || isPrivateOrLoopbackHost(host)) {
    return false;
  }
  if (ALLOWED_PUSH_EXACT_HOSTS.has(host)) {
    return true;
  }
  return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

function sanitizeWebPushSubscription(raw: unknown): WebPushSubscription | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const endpoint = raw['endpoint'];
  const keys = raw['keys'];
  if (typeof endpoint !== 'string' || !isAllowedPushEndpoint(endpoint) || !isPlainObject(keys)) {
    return null;
  }
  const p256dh = keys['p256dh'];
  const auth = keys['auth'];
  if (
    typeof p256dh !== 'string' ||
    typeof auth !== 'string' ||
    p256dh.length < 16 ||
    p256dh.length > 512 ||
    auth.length < 8 ||
    auth.length > 256
  ) {
    return null;
  }
  const expirationTime = raw['expirationTime'];
  if (
    expirationTime !== undefined &&
    expirationTime !== null &&
    (typeof expirationTime !== 'number' || !Number.isFinite(expirationTime))
  ) {
    return null;
  }
  return {
    endpoint,
    expirationTime: expirationTime ?? null,
    keys: {
      p256dh,
      auth,
    },
  };
}

function resolveCorsHeaders(
  req: IncomingMessage,
  allowedOrigins: readonly string[] | null,
): Record<string, string> {
  const originHeader =
    typeof req.headers['origin'] === 'string' ? req.headers['origin'].trim() : '';
  let allowOrigin = '*';
  if (allowedOrigins && allowedOrigins.length > 0 && !allowedOrigins.includes('*')) {
    allowOrigin =
      originHeader && allowedOrigins.includes(originHeader) ? originHeader : allowedOrigins[0]!;
  }
  return {
    'access-control-allow-origin': allowOrigin,
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization',
    ...(allowOrigin !== '*' ? { vary: 'Origin' } : {}),
  };
}

function sendJsonResponse(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  body: unknown,
  allowedOrigins: readonly string[] | null,
): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    ...resolveCorsHeaders(req, allowedOrigins),
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    total += buf.length;
    if (total > MAX_HTTP_BODY_BYTES) {
      throw new Error('Payload HTTP excede o limite permitido.');
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) {
    return {};
  }
  return JSON.parse(text) as unknown;
}

function verifyPushAuthHeader(
  req: IncomingMessage,
  expectedAction: PushAuthAction,
  expectedCommunityId: string,
  nowMs: number,
): Event | null {
  const authHeader = req.headers['authorization'];
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Nostr ')) {
    return null;
  }
  const b64 = authHeader.slice('Nostr '.length).trim();
  if (!b64 || b64.length > 8192) {
    return null;
  }
  let eventRaw: unknown;
  try {
    const decoded = Buffer.from(b64, 'base64').toString('utf8');
    eventRaw = JSON.parse(decoded);
  } catch {
    return null;
  }
  if (
    !validateEvent(eventRaw) ||
    !('id' in eventRaw) ||
    typeof eventRaw.id !== 'string' ||
    !('sig' in eventRaw) ||
    typeof eventRaw.sig !== 'string'
  ) {
    return null;
  }
  const event = eventRaw as Event;
  if (event.kind !== SINTETIZE_PUSH_AUTH_KIND || !verifyEvent(event)) {
    return null;
  }
  const nowSec = Math.floor(nowMs / 1000);
  if (Math.abs(nowSec - event.created_at) > PUSH_POLICY_DEFAULTS.authEventMaxSkewSec) {
    return null;
  }
  const hasCommunity = event.tags.some((t) => t[0] === 't' && t[1] === expectedCommunityId);
  const hasAction = event.tags.some((t) => t[0] === 'action' && t[1] === expectedAction);
  if (!hasCommunity || !hasAction) {
    return null;
  }
  return event;
}

/**
 * Serviço Web Push VAPID acoplado ao Relay Nostr local.
 * Gerencia inscrições por aparelho, envio imediato para eventos TLV, prazos e resumos.
 */
export class RelayPushService {
  private readonly onLog: ((message: string) => void) | undefined;
  private readonly allowedOrigins: readonly string[] | null;
  private readonly resolveClientIp: (req: IncomingMessage) => string;
  private readonly isKnownCommunityParticipant:
    ((communityId: string, nostrPubkey: string) => boolean) | undefined;
  private readonly subsFile: string | null;
  private readonly vapidKeys: StoredVapidKeys;
  private readonly subscriptions = new Map<string, StoredPushSubscriptionRecord>();
  private readonly communityTitles = new Map<string, string>();
  private readonly subjectTitles = new Map<string, string>();
  private readonly followedScopesByMember = new Map<string, Set<string>>();
  private readonly trackedDeadlines = new Map<string, TrackedSubjectDeadline>();
  private readonly lastSentTagMs = new Map<string, number>();
  private readonly digestQueue = new Map<string, QueuedDigestEntry>();
  private readonly httpRateWindows = new Map<string, { windowStartMs: number; count: number }>();
  private readonly testRateWindows = new Map<string, { windowStartMs: number; count: number }>();
  private readonly seenAuthEventIds = new Map<string, number>();
  private deadlineTimer: ReturnType<typeof setInterval> | null = null;
  private lastDigestFlushHour = -1;

  constructor(options?: RelayPushServiceOptions) {
    this.onLog = options?.onLog;
    this.allowedOrigins =
      options?.allowedOrigins && options.allowedOrigins.length > 0 ? options.allowedOrigins : null;
    this.resolveClientIp =
      options?.resolveClientIp ?? ((req) => req.socket.remoteAddress ?? 'unknown');
    this.isKnownCommunityParticipant = options?.isKnownCommunityParticipant;
    if (options?.dataDir) {
      if (!existsSync(options.dataDir)) {
        mkdirSync(options.dataDir, { recursive: true });
      }
      this.subsFile = join(options.dataDir, 'push-subscriptions.json');
      this.vapidKeys = this.loadOrCreateVapidKeys(join(options.dataDir, 'vapid.json'));
      this.loadSubscriptions();
    } else {
      this.subsFile = null;
      this.vapidKeys = this.loadOrCreateVapidKeys(null);
    }

    const cronMs = PUSH_POLICY_DEFAULTS.deadlineCronIntervalMs;
    this.deadlineTimer = setInterval(() => {
      void this.runPeriodicChecks(Date.now());
    }, cronMs);
    this.deadlineTimer.unref?.();
  }

  public getPublicKey(): string {
    return this.vapidKeys.publicKey;
  }

  public stop(): void {
    if (this.deadlineTimer) {
      clearInterval(this.deadlineTimer);
      this.deadlineTimer = null;
    }
  }

  private log(message: string): void {
    this.onLog?.(`[push] ${message}`);
  }

  private loadOrCreateVapidKeys(vapidFile: string | null): StoredVapidKeys {
    const envPublic = process.env['SINTETIZE_VAPID_PUBLIC_KEY']?.trim();
    const envPrivate = process.env['SINTETIZE_VAPID_PRIVATE_KEY']?.trim();
    const envSubject =
      process.env['SINTETIZE_VAPID_SUBJECT']?.trim() || 'mailto:alerts@sintetize.local';

    if (envPublic && envPrivate) {
      return { publicKey: envPublic, privateKey: envPrivate, subject: envSubject };
    }

    if (vapidFile && existsSync(vapidFile)) {
      try {
        const parsed: unknown = JSON.parse(readFileSync(vapidFile, 'utf8'));
        if (
          isPlainObject(parsed) &&
          typeof parsed['publicKey'] === 'string' &&
          typeof parsed['privateKey'] === 'string'
        ) {
          return {
            publicKey: parsed['publicKey'],
            privateKey: parsed['privateKey'],
            subject:
              typeof parsed['subject'] === 'string' && parsed['subject'].trim()
                ? parsed['subject']
                : envSubject,
          };
        }
      } catch {
        // Regenera se corrompido
      }
    }

    const generated = webpush.generateVAPIDKeys();
    const keys: StoredVapidKeys = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: envSubject,
    };
    if (vapidFile) {
      writeFileSync(vapidFile, `${JSON.stringify(keys, null, 2)}\n`, 'utf8');
    }
    return keys;
  }

  private loadSubscriptions(): void {
    if (!this.subsFile || !existsSync(this.subsFile)) {
      return;
    }
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.subsFile, 'utf8'));
      if (!Array.isArray(parsed)) {
        return;
      }
      const nowMs = Date.now();
      for (const item of parsed) {
        if (!isPlainObject(item)) {
          continue;
        }
        const nostrPubkey = item['nostrPubkey'];
        const communityId = item['communityId'];
        const deviceIdHash = item['deviceIdHash'];
        const sub = sanitizeWebPushSubscription(item['subscription']);
        if (
          typeof nostrPubkey !== 'string' ||
          typeof communityId !== 'string' ||
          typeof deviceIdHash !== 'string' ||
          !sub
        ) {
          continue;
        }
        const sanitizedPrefs = sanitizeNotificationPreferences(
          {
            version: 1,
            updatedAtMs: nowMs,
            byCommunity: { [communityId]: item['prefs'] },
          },
          nowMs,
        );
        const key = `${communityId}:${nostrPubkey}:${deviceIdHash}`;
        this.subscriptions.set(key, {
          key,
          nostrPubkey,
          communityId,
          deviceIdHash,
          subscription: sub,
          prefs: resolveCommunityPushPrefs(sanitizedPrefs, communityId),
          updatedAtMs:
            typeof item['updatedAtMs'] === 'number' && Number.isFinite(item['updatedAtMs'])
              ? item['updatedAtMs']
              : nowMs,
        });
      }
    } catch {
      // Ignora arquivo inválido na inicialização
    }
  }

  private persistSubscriptions(): void {
    if (!this.subsFile) {
      return;
    }
    const list = Array.from(this.subscriptions.values());
    const tmpFile = `${this.subsFile}.tmp`;
    writeFileSync(tmpFile, `${JSON.stringify(list, null, 2)}\n`, 'utf8');
    renameSync(tmpFile, this.subsFile);
  }

  private checkHttpRate(
    bucket: Map<string, { windowStartMs: number; count: number }>,
    key: string,
    maxPerMin: number,
    nowMs: number,
  ): boolean {
    const existing = bucket.get(key);
    if (!existing || nowMs - existing.windowStartMs >= PUSH_HTTP_RATE_WINDOW_MS) {
      bucket.set(key, { windowStartMs: nowMs, count: 1 });
      return true;
    }
    if (existing.count >= maxPerMin) {
      return false;
    }
    existing.count += 1;
    return true;
  }

  private registerAuthEventOnce(eventId: string, nowMs: number): boolean {
    const maxAgeMs = PUSH_POLICY_DEFAULTS.authEventMaxSkewSec * 2 * 1000;
    const prev = this.seenAuthEventIds.get(eventId);
    if (prev !== undefined && nowMs - prev < maxAgeMs) {
      return false;
    }
    this.seenAuthEventIds.set(eventId, nowMs);
    return true;
  }

  public async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const rawUrl = req.url ?? '/';
    const pathname = rawUrl.split('?')[0] ?? '/';
    if (!pathname.startsWith('/push/')) {
      return false;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, resolveCorsHeaders(req, this.allowedOrigins));
      res.end();
      return true;
    }

    const nowMs = Date.now();
    const clientIp = this.resolveClientIp(req);
    if (!this.checkHttpRate(this.httpRateWindows, clientIp, PUSH_HTTP_MAX_REQ_PER_MIN, nowMs)) {
      sendJsonResponse(
        req,
        res,
        429,
        { error: 'Muitas requisições de push. Aguarde um minuto.' },
        this.allowedOrigins,
      );
      return true;
    }

    if (req.method === 'GET' && pathname === '/push/vapid-public-key') {
      sendJsonResponse(req, res, 200, { publicKey: this.vapidKeys.publicKey }, this.allowedOrigins);
      return true;
    }

    let body: unknown;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'JSON inválido.';
      sendJsonResponse(req, res, 400, { error: msg }, this.allowedOrigins);
      return true;
    }

    if (!isPlainObject(body)) {
      sendJsonResponse(req, res, 400, { error: 'Corpo JSON inválido.' }, this.allowedOrigins);
      return true;
    }

    const communityId = typeof body['communityId'] === 'string' ? body['communityId'].trim() : '';
    const deviceIdHash =
      typeof body['deviceIdHash'] === 'string' ? body['deviceIdHash'].trim() : '';
    if (!communityId || communityId.length > 128 || !deviceIdHash || deviceIdHash.length > 128) {
      sendJsonResponse(
        req,
        res,
        400,
        { error: 'communityId e deviceIdHash são obrigatórios.' },
        this.allowedOrigins,
      );
      return true;
    }

    if (req.method === 'POST' && pathname === '/push/subscriptions') {
      const authEvent = verifyPushAuthHeader(req, 'subscribe', communityId, nowMs);
      if (!authEvent || !this.registerAuthEventOnce(authEvent.id, nowMs)) {
        sendJsonResponse(
          req,
          res,
          401,
          { error: 'Assinatura Nostr inválida, expirada ou reutilizada.' },
          this.allowedOrigins,
        );
        return true;
      }
      if (
        this.isKnownCommunityParticipant &&
        !this.isKnownCommunityParticipant(communityId, authEvent.pubkey)
      ) {
        sendJsonResponse(
          req,
          res,
          403,
          { error: 'Apenas membros participantes desta comunidade podem ativar alertas.' },
          this.allowedOrigins,
        );
        return true;
      }
      const subscription = sanitizeWebPushSubscription(body['subscription']);
      if (!subscription) {
        sendJsonResponse(
          req,
          res,
          400,
          { error: 'PushSubscription inválida ou não permitida.' },
          this.allowedOrigins,
        );
        return true;
      }
      const fullPrefs = sanitizeNotificationPreferences(body['preferences'], nowMs);
      const effectivePrefs = resolveCommunityPushPrefs(fullPrefs, communityId);
      const key = `${communityId}:${authEvent.pubkey}:${deviceIdHash}`;
      this.subscriptions.set(key, {
        key,
        nostrPubkey: authEvent.pubkey,
        communityId,
        deviceIdHash,
        subscription,
        prefs: effectivePrefs,
        updatedAtMs: nowMs,
      });
      this.persistSubscriptions();
      this.log(`subscribe comm=${communityId.slice(0, 12)} pub=${authEvent.pubkey.slice(0, 8)}`);
      sendJsonResponse(req, res, 200, { ok: true }, this.allowedOrigins);
      return true;
    }

    if (req.method === 'DELETE' && pathname === '/push/subscriptions') {
      const authEvent = verifyPushAuthHeader(req, 'unsubscribe', communityId, nowMs);
      if (!authEvent || !this.registerAuthEventOnce(authEvent.id, nowMs)) {
        sendJsonResponse(
          req,
          res,
          401,
          { error: 'Assinatura Nostr inválida, expirada ou reutilizada.' },
          this.allowedOrigins,
        );
        return true;
      }
      const key = `${communityId}:${authEvent.pubkey}:${deviceIdHash}`;
      const existed = this.subscriptions.delete(key);
      if (existed) {
        this.persistSubscriptions();
      }
      this.log(`unsubscribe comm=${communityId.slice(0, 12)} pub=${authEvent.pubkey.slice(0, 8)}`);
      sendJsonResponse(req, res, 200, { ok: true, removed: existed }, this.allowedOrigins);
      return true;
    }

    if (req.method === 'POST' && pathname === '/push/test') {
      if (!this.checkHttpRate(this.testRateWindows, clientIp, PUSH_TEST_MAX_REQ_PER_MIN, nowMs)) {
        sendJsonResponse(
          req,
          res,
          429,
          { error: 'Limite de testes de push excedido. Aguarde um minuto.' },
          this.allowedOrigins,
        );
        return true;
      }
      const authEvent = verifyPushAuthHeader(req, 'test', communityId, nowMs);
      if (!authEvent || !this.registerAuthEventOnce(authEvent.id, nowMs)) {
        sendJsonResponse(
          req,
          res,
          401,
          { error: 'Assinatura Nostr inválida, expirada ou reutilizada.' },
          this.allowedOrigins,
        );
        return true;
      }
      const key = `${communityId}:${authEvent.pubkey}:${deviceIdHash}`;
      const record = this.subscriptions.get(key);
      if (!record) {
        sendJsonResponse(
          req,
          res,
          404,
          { error: 'Dispositivo ainda não inscrito nesta comunidade.' },
          this.allowedOrigins,
        );
        return true;
      }
      const payload = buildTestPushPayload({
        communityId,
        communityTitle: this.communityTitles.get(communityId),
        nowMs,
      });
      const sent = await this.sendWebPush(record, payload, true);
      if (!sent) {
        sendJsonResponse(
          req,
          res,
          502,
          { error: 'Falha ao entregar notificação no provedor Push.' },
          this.allowedOrigins,
        );
        return true;
      }
      sendJsonResponse(req, res, 200, { ok: true }, this.allowedOrigins);
      return true;
    }

    sendJsonResponse(req, res, 404, { error: 'Rota Push não encontrada.' }, this.allowedOrigins);
    return true;
  }

  /**
   * Reidrata títulos de comunidades, assuntos, prazos e tópicos seguidos
   * a partir dos eventos carregados do disco no boot (sem disparar Web Push).
   */
  public async hydrateMetadataFromEvent(event: Event): Promise<void> {
    if (event.kind !== SINTETIZE_NOSTR_KIND) {
      return;
    }
    const communityId = event.tags.find((t) => t[0] === 't')?.[1];
    if (!communityId) {
      return;
    }
    let rawBytes: Uint8Array;
    try {
      rawBytes = base64ToBytes(event.content);
    } catch {
      return;
    }
    if (rawBytes.length === 0 || rawBytes.length > WIRE_CONSTANTS.MAX_PACKET_SIZE) {
      return;
    }
    let doc;
    try {
      doc = await unpackAndVerifyDocument(rawBytes);
    } catch {
      return;
    }
    const scopeBlock = doc.blocks.find((b) => b.tag === Tag.SCOPE);
    const titleBlock = doc.blocks.find((b) => b.tag === Tag.TITLE);
    const configKindBlock = doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
    const deadlineBlock = doc.blocks.find((b) => b.tag === Tag.DEADLINE);

    const scope = scopeBlock ? readUtf8Block(scopeBlock) : undefined;
    const rawTitle = titleBlock ? readUtf8Block(titleBlock) : undefined;
    const configKind = configKindBlock ? readConfigKindBlock(configKindBlock) : undefined;
    const deadlineUnix = deadlineBlock ? readDeadlineBlock(deadlineBlock) : undefined;
    const nowMs = Date.now();

    if (doc.docType === DocType.CONFIG && configKind === ConfigKind.COMMUNITY && rawTitle) {
      this.communityTitles.set(communityId, rawTitle);
    }
    if (doc.docType === DocType.CONFIG && configKind === ConfigKind.SUBJECT && scope) {
      if (rawTitle) {
        this.subjectTitles.set(`${communityId}:${scope}`, rawTitle);
      }
      if (deadlineUnix && deadlineUnix * 1000 > nowMs) {
        const trackKey = `${communityId}:${scope}`;
        const prev = this.trackedDeadlines.get(trackKey);
        this.trackedDeadlines.set(trackKey, {
          communityId,
          scope,
          title: rawTitle ?? prev?.title ?? 'Assunto em votação',
          deadlineMs: deadlineUnix * 1000,
          sentLeadHours: prev?.sentLeadHours ?? new Set<number>(),
        });
      }
    }
    if ((doc.docType === DocType.PICK || doc.docType === DocType.PROPOSAL) && scope) {
      const followKey = `${communityId}:${event.pubkey}`;
      let scopes = this.followedScopesByMember.get(followKey);
      if (!scopes) {
        scopes = new Set<string>();
        this.followedScopesByMember.set(followKey, scopes);
      }
      scopes.add(scope);
    }
  }

  public async handleAcceptedRelayEvent(event: Event): Promise<void> {
    if (event.kind !== SINTETIZE_NOSTR_KIND && event.kind !== SINTETIZE_CHAT_NOSTR_KIND) {
      return;
    }
    const communityId = event.tags.find((t) => t[0] === 't')?.[1];
    if (!communityId) {
      return;
    }

    let rawBytes: Uint8Array;
    try {
      rawBytes = base64ToBytes(event.content);
    } catch {
      return;
    }
    if (rawBytes.length === 0 || rawBytes.length > WIRE_CONSTANTS.MAX_PACKET_SIZE) {
      return;
    }

    let doc;
    try {
      doc = await unpackAndVerifyDocument(rawBytes);
    } catch {
      return;
    }

    const scopeBlock = doc.blocks.find((b) => b.tag === Tag.SCOPE);
    const titleBlock = doc.blocks.find((b) => b.tag === Tag.TITLE);
    const authorNameBlock = doc.blocks.find((b) => b.tag === Tag.AUTHOR_NAME);
    const configKindBlock = doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
    const deadlineBlock = doc.blocks.find((b) => b.tag === Tag.DEADLINE);

    const scope = scopeBlock ? readUtf8Block(scopeBlock) : undefined;
    const rawTitle = titleBlock ? readUtf8Block(titleBlock) : undefined;
    const authorName = authorNameBlock ? readUtf8Block(authorNameBlock) : undefined;
    const configKind = configKindBlock ? readConfigKindBlock(configKindBlock) : undefined;
    const deadlineUnix = deadlineBlock ? readDeadlineBlock(deadlineBlock) : undefined;
    const nowMs = Date.now();

    if (doc.docType === DocType.CONFIG && configKind === ConfigKind.COMMUNITY && rawTitle) {
      this.communityTitles.set(communityId, rawTitle);
    }

    if (doc.docType === DocType.CONFIG && configKind === ConfigKind.SUBJECT && scope) {
      if (rawTitle) {
        this.subjectTitles.set(`${communityId}:${scope}`, rawTitle);
      }
      if (deadlineUnix && deadlineUnix > 0) {
        const deadlineMs = deadlineUnix * 1000;
        const trackKey = `${communityId}:${scope}`;
        const prev = this.trackedDeadlines.get(trackKey);
        this.trackedDeadlines.set(trackKey, {
          communityId,
          scope,
          title: rawTitle ?? prev?.title ?? 'Assunto em votação',
          deadlineMs,
          sentLeadHours: prev?.sentLeadHours ?? new Set<number>(),
        });
      }
    }

    if ((doc.docType === DocType.PICK || doc.docType === DocType.PROPOSAL) && scope) {
      const followKey = `${communityId}:${event.pubkey}`;
      let scopes = this.followedScopesByMember.get(followKey);
      if (!scopes) {
        scopes = new Set<string>();
        this.followedScopesByMember.set(followKey, scopes);
      }
      scopes.add(scope);
    }

    const resolvedTitle =
      rawTitle ?? (scope ? this.subjectTitles.get(`${communityId}:${scope}`) : undefined);
    const docIdHex = event.tags.find((t) => t[0] === 'h')?.[1] ?? event.id;

    const evaluated = evaluateDocumentPushAlert({
      communityId,
      communityTitle: this.communityTitles.get(communityId),
      docType: doc.docType,
      configKind,
      scope,
      title: resolvedTitle,
      authorName,
      docIdHex,
      nowMs,
    });
    if (!evaluated) {
      return;
    }

    for (const sub of this.subscriptions.values()) {
      if (sub.communityId !== communityId || sub.nostrPubkey === event.pubkey) {
        continue;
      }
      const followedScopes = this.followedScopesByMember.get(`${communityId}:${sub.nostrPubkey}`);
      const isFollowed = evaluated.scope !== null && Boolean(followedScopes?.has(evaluated.scope));
      const decision = shouldDeliverAlert(
        sub.prefs,
        evaluated.category,
        evaluated.isUrgent,
        isFollowed,
        nowMs,
      );
      if (decision === 'skip') {
        continue;
      }
      if (decision === 'queue_digest') {
        const current = this.digestQueue.get(sub.key);
        this.digestQueue.set(sub.key, {
          count: (current?.count ?? 0) + 1,
          latestTitle: evaluated.payload.title,
          queuedAtMs: nowMs,
        });
        continue;
      }
      await this.sendWebPush(sub, evaluated.payload, evaluated.isUrgent);
    }
  }

  private async runPeriodicChecks(nowMs: number): Promise<void> {
    for (const [trackKey, tracked] of this.trackedDeadlines.entries()) {
      if (tracked.deadlineMs <= nowMs) {
        this.trackedDeadlines.delete(trackKey);
        continue;
      }
      const leadHours = evaluateDeadlineAlertWindow(
        tracked.deadlineMs,
        nowMs,
        tracked.sentLeadHours,
      );
      if (leadHours === null) {
        continue;
      }
      tracked.sentLeadHours.add(leadHours);
      const payload = buildDeadlinePushPayload({
        communityId: tracked.communityId,
        communityTitle: this.communityTitles.get(tracked.communityId),
        scope: tracked.scope,
        title: tracked.title,
        leadHours,
        nowMs,
      });

      for (const sub of this.subscriptions.values()) {
        if (sub.communityId !== tracked.communityId) {
          continue;
        }
        const decision = shouldDeliverAlert(sub.prefs, 'deadlines', true, true, nowMs);
        if (decision === 'send_now') {
          await this.sendWebPush(sub, payload, true);
        }
      }
    }

    const currentUtcHour = new Date(nowMs).getUTCHours();
    if (
      currentUtcHour !== this.lastDigestFlushHour &&
      nowMs % DIGEST_FLUSH_INTERVAL_MS < PUSH_POLICY_DEFAULTS.deadlineCronIntervalMs * 2
    ) {
      this.lastDigestFlushHour = currentUtcHour;
      await this.flushPendingDigests(nowMs);
    }

    // Evicta mapas voláteis para impedir vazamento de memória em operação 24/7
    const maxAuthAgeMs = PUSH_POLICY_DEFAULTS.authEventMaxSkewSec * 2 * 1000;
    for (const [id, seenAt] of this.seenAuthEventIds.entries()) {
      if (nowMs - seenAt > maxAuthAgeMs) {
        this.seenAuthEventIds.delete(id);
      }
    }
    for (const [key, lastAt] of this.lastSentTagMs.entries()) {
      if (nowMs - lastAt > PUSH_POLICY_DEFAULTS.cooldownPerTagMs * 2) {
        this.lastSentTagMs.delete(key);
      }
    }
    for (const [ip, win] of this.httpRateWindows.entries()) {
      if (nowMs - win.windowStartMs >= PUSH_HTTP_RATE_WINDOW_MS) {
        this.httpRateWindows.delete(ip);
      }
    }
    for (const [ip, win] of this.testRateWindows.entries()) {
      if (nowMs - win.windowStartMs >= PUSH_HTTP_RATE_WINDOW_MS) {
        this.testRateWindows.delete(ip);
      }
    }
  }

  private async flushPendingDigests(nowMs: number): Promise<void> {
    const entries = Array.from(this.digestQueue.entries());
    for (const [subKey, queued] of entries) {
      const sub = this.subscriptions.get(subKey);
      if (!sub) {
        this.digestQueue.delete(subKey);
        continue;
      }
      if (
        sub.prefs.frequency === 'muted' ||
        (sub.prefs.mutedUntilMs !== null && nowMs < sub.prefs.mutedUntilMs)
      ) {
        this.digestQueue.delete(subKey);
        continue;
      }
      const payload = buildDigestPushPayload({
        communityId: sub.communityId,
        communityTitle: this.communityTitles.get(sub.communityId),
        count: queued.count,
        latestTitle: queued.latestTitle,
        nowMs,
      });
      const sent = await this.sendWebPush(sub, payload, false);
      if (sent) {
        this.digestQueue.delete(subKey);
      }
    }
  }

  private async sendWebPush(
    record: StoredPushSubscriptionRecord,
    payload: PushNotificationPayload,
    isUrgent: boolean,
  ): Promise<boolean> {
    const nowMs = Date.now();
    const cooldownKey = `${record.key}:${payload.tag}`;
    const lastSent = this.lastSentTagMs.get(cooldownKey);
    if (
      payload.kind !== 'test' &&
      lastSent !== undefined &&
      nowMs - lastSent < PUSH_POLICY_DEFAULTS.cooldownPerTagMs
    ) {
      return false;
    }

    const serialized = JSON.stringify(payload);
    if (Buffer.byteLength(serialized, 'utf8') > PUSH_POLICY_DEFAULTS.maxPayloadBytes) {
      return false;
    }

    try {
      await webpush.sendNotification(record.subscription, serialized, {
        vapidDetails: {
          subject: this.vapidKeys.subject,
          publicKey: this.vapidKeys.publicKey,
          privateKey: this.vapidKeys.privateKey,
        },
        TTL: isUrgent ? 86_400 : 43_200,
        urgency: isUrgent ? 'high' : 'normal',
      });
      this.lastSentTagMs.set(cooldownKey, nowMs);
      return true;
    } catch (err) {
      if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410)) {
        this.subscriptions.delete(record.key);
        this.persistSubscriptions();
        this.log(`removed expired subscription key=${record.key.slice(0, 24)}`);
        return false;
      }
      const msg = err instanceof Error ? err.message : String(err);
      this.log(`send error (${record.key.slice(0, 20)}): ${msg}`);
      return false;
    }
  }
}
