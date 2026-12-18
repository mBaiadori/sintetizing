import { bytesToHex } from '@noble/hashes/utils';
import {
  COMMUNITY_ADVANCED_DEFAULTS,
  ConfigKind,
  DocType,
  extractAdvancedParamsPatch,
  matchesCommunityGenesisAuthor,
  MEDIA_MIME_MAX_BYTES,
  type MediaMimeType,
  readAuthorAvatarBlock,
  readConfigKindBlock,
  readFieldMediaBlock,
  readMediaOrphanDaysBlock,
  readUtf8Block,
  Tag,
  unpackAndVerifyDocument,
  WIRE_CONSTANTS,
} from '@sintetizing/wire';
import type { MediaWorkerEnv, R2Bucket } from './r2-types.js';
import {
  computeSha256Hex,
  constantTimeEqual,
  getMaxAllowedUploadBytes,
  inspectMagicBytes,
  parseSha256PathParam,
  resolveCorsOrigin,
  verifyBlossomActionAuth,
} from './security.js';

const DAY_MS = 86_400_000;
const FALLBACK_DEFAULT_ORPHAN_DAYS = COMMUNITY_ADVANCED_DEFAULTS.mediaOrphanDays.defaultValue;
const FALLBACK_SERVER_MAX_ORPHAN_DAYS = COMMUNITY_ADVANCED_DEFAULTS.mediaOrphanDays.max;
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const RATE_WINDOW_MS = 60_000;
const MAX_UPLOADS_PER_MIN_PER_PUB = 30;
const MAX_PINS_PER_MIN_PER_PUB = 60;

const uploadRateByPub = new Map<string, { windowStartMs: number; count: number }>();
const pinRateByPub = new Map<string, { windowStartMs: number; count: number }>();

function checkPubRate(
  bucket: Map<string, { windowStartMs: number; count: number }>,
  pubkey: string,
  limit: number,
  nowMs: number,
): boolean {
  if (bucket.size > 2_000) {
    for (const [k, win] of bucket.entries()) {
      if (nowMs - win.windowStartMs >= RATE_WINDOW_MS) {
        bucket.delete(k);
      }
    }
  }
  const existing = bucket.get(pubkey);
  if (!existing || nowMs - existing.windowStartMs >= RATE_WINDOW_MS) {
    bucket.set(pubkey, { windowStartMs: nowMs, count: 1 });
    return true;
  }
  if (existing.count >= limit) {
    return false;
  }
  existing.count += 1;
  return true;
}

export function resetMediaRateLimitsForTest(): void {
  uploadRateByPub.clear();
  pinRateByPub.clear();
}

interface PendingRecord {
  readonly sha256: string;
  readonly communityId: string;
  readonly uploaderPub: string;
  readonly mimeType: MediaMimeType;
  readonly sizeBytes: number;
  readonly uploadedAtMs: number;
}

interface PinSource {
  readonly communityId: string;
  readonly docIdHex: string;
  readonly pinnedAtMs: number;
}

interface PinRecord {
  readonly sha256: string;
  readonly sources: readonly PinSource[];
}

interface PolicyRecord {
  readonly communityId: string;
  readonly orphanDays: number;
  readonly docIdHex: string;
  readonly updatedAtMs: number;
}

interface BlocklistRecord {
  readonly sha256: string;
  readonly reason: string;
  readonly actor: string;
  readonly blockedAtMs: number;
}

interface AuditRecord {
  readonly action: 'UPLOAD' | 'PIN' | 'DELETE';
  readonly sha256: string;
  readonly timestampMs: number;
  readonly communityId?: string | undefined;
  readonly actor?: string | undefined;
  readonly reason?: string | undefined;
  readonly sizeBytes?: number | undefined;
  readonly mimeType?: string | undefined;
  readonly sourceDocId?: string | undefined;
}

export interface GcRunSummary {
  readonly scannedPending: number;
  readonly reconciledPinned: number;
  readonly deletedExpired: number;
}

function blobKey(sha256: string): string {
  return `blobs/${sha256}`;
}

function pendingKey(sha256: string): string {
  return `pending/${sha256}.json`;
}

function pinKey(sha256: string): string {
  return `pins/${sha256}.json`;
}

function blocklistKey(sha256: string): string {
  return `blocklist/${sha256}.json`;
}

function policyKey(communityId: string): string {
  return `policies/${encodeURIComponent(communityId)}.json`;
}

function auditKey(timestampMs: number, action: string, sha256: string): string {
  const day = new Date(timestampMs).toISOString().slice(0, 10);
  return `audit/${day}/${timestampMs}-${action.toLowerCase()}-${sha256.slice(0, 12)}.json`;
}

function parsePositiveIntEnv(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}

function getCorsHeaders(request: Request, env: MediaWorkerEnv): Record<string, string> {
  const allowOrigin = resolveCorsOrigin(request.headers.get('Origin'), env.ALLOWED_ORIGINS);
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    ...(allowOrigin !== '*' ? { Vary: 'Origin' } : {}),
    'Access-Control-Allow-Methods': 'GET, HEAD, PUT, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(
  request: Request,
  env: MediaWorkerEnv,
  status: number,
  body: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...getCorsHeaders(request, env),
      ...extraHeaders,
    },
  });
}

async function readJsonFromR2<T>(bucket: R2Bucket, key: string): Promise<T | null> {
  const obj = await bucket.get(key);
  if (!obj) {
    return null;
  }
  try {
    return JSON.parse(await obj.text()) as T;
  } catch {
    return null;
  }
}

async function writeJsonToR2(bucket: R2Bucket, key: string, data: unknown): Promise<void> {
  await bucket.put(key, JSON.stringify(data), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });
}

async function appendAudit(bucket: R2Bucket, entry: AuditRecord): Promise<void> {
  await writeJsonToR2(bucket, auditKey(entry.timestampMs, entry.action, entry.sha256), entry);
}

async function handleReadBlob(
  request: Request,
  env: MediaWorkerEnv,
  sha256: string,
): Promise<Response> {
  const bucket = env.MEDIA_BUCKET;
  const blocked = await bucket.head(blocklistKey(sha256));
  if (blocked) {
    return jsonResponse(request, env, 410, {
      error: 'Mídia removida por moderação.',
      sha256,
    });
  }

  if (request.method === 'HEAD') {
    const head = await bucket.head(blobKey(sha256));
    if (!head) {
      return jsonResponse(request, env, 404, { error: 'Arquivo não encontrado.', sha256 });
    }
    return new Response(null, {
      status: 200,
      headers: {
        'Content-Type': head.httpMetadata?.contentType || 'application/octet-stream',
        'Content-Length': String(head.size),
        'Cache-Control': IMMUTABLE_CACHE_CONTROL,
        ETag: `"${sha256}"`,
        'X-Content-Type-Options': 'nosniff',
        ...getCorsHeaders(request, env),
      },
    });
  }

  const obj = await bucket.get(blobKey(sha256));
  if (!obj) {
    return jsonResponse(request, env, 404, { error: 'Arquivo não encontrado.', sha256 });
  }

  const bytes = await obj.arrayBuffer();
  const contentType = obj.httpMetadata?.contentType || 'application/octet-stream';
  const isInlineSafe = contentType === 'image/webp' || contentType === 'image/png';
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(obj.size),
      'Cache-Control': IMMUTABLE_CACHE_CONTROL,
      ETag: `"${sha256}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      ...(isInlineSafe ? {} : { 'Content-Disposition': 'attachment' }),
      ...getCorsHeaders(request, env),
    },
  });
}

async function handleUpload(
  request: Request,
  env: MediaWorkerEnv,
  nowMs: number,
): Promise<Response> {
  const envMaxBytes = parsePositiveIntEnv(env.MAX_UPLOAD_BYTES, 0);
  const protocolMaxBytes = getMaxAllowedUploadBytes();
  const maxAnyBytes = envMaxBytes > 0 ? Math.min(envMaxBytes, protocolMaxBytes) : protocolMaxBytes;
  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (!Number.isFinite(declared) || declared < 1 || declared > maxAnyBytes) {
      return jsonResponse(request, env, 413, {
        error: `Tamanho declarado (${contentLengthHeader}) excede o limite máximo de ${maxAnyBytes} bytes.`,
      });
    }
  }

  // Autentica e aplica rate-limit ANTES de ler/hashear/inspecionar o corpo da requisição
  let auth;
  try {
    auth = verifyBlossomActionAuth(request.headers.get('Authorization'), 'upload', nowMs);
  } catch (err) {
    return jsonResponse(request, env, 401, {
      error: err instanceof Error ? err.message : 'Falha na autorização.',
    });
  }

  if (!checkPubRate(uploadRateByPub, auth.pubkey, MAX_UPLOADS_PER_MIN_PER_PUB, nowMs)) {
    return jsonResponse(request, env, 429, {
      error: 'Limite de uploads por minuto excedido. Aguarde antes de enviar novos arquivos.',
    });
  }

  const rawBuffer = await request.arrayBuffer();
  const bytes = new Uint8Array(rawBuffer);
  if (bytes.length < 1 || bytes.length > maxAnyBytes) {
    return jsonResponse(request, env, 413, {
      error: `Arquivo com ${bytes.length} bytes fora do intervalo [1..${maxAnyBytes}].`,
    });
  }

  const detectedMime = inspectMagicBytes(bytes, request.headers.get('Content-Type'));
  if (!detectedMime) {
    return jsonResponse(request, env, 415, {
      error:
        'Formato não suportado pelos magic bytes. Permitido: WebP, PNG, PDF, MD, TXT, CSV, JSON, BIB, RIS, DOCX, XLSX, ODT e ODS.',
    });
  }

  const mimeLimit = Math.min(MEDIA_MIME_MAX_BYTES[detectedMime], maxAnyBytes);
  if (bytes.length > mimeLimit) {
    return jsonResponse(request, env, 413, {
      error: `Arquivo ${detectedMime} com ${bytes.length} bytes excede o teto de ${mimeLimit} bytes.`,
    });
  }

  const sha256 = computeSha256Hex(bytes);
  if (sha256 !== auth.expectedHash) {
    return jsonResponse(request, env, 401, {
      error: "Hash ['x'] da autorização não confere com o SHA-256 real do arquivo.",
    });
  }

  const bucket = env.MEDIA_BUCKET;
  const blocked = await bucket.head(blocklistKey(sha256));
  if (blocked) {
    return jsonResponse(request, env, 403, {
      error: 'Upload recusado: hash bloqueado por moderação.',
      sha256,
    });
  }

  // Anti-sobrescrita: se o blob já existe, retorna sucesso idempotente sem reescrever
  const existingBlob = await bucket.head(blobKey(sha256));
  if (existingBlob) {
    return jsonResponse(request, env, 200, {
      sha256,
      mimeType: existingBlob.httpMetadata?.contentType ?? detectedMime,
      sizeBytes: existingBlob.size,
      deduplicated: true,
    });
  }

  await bucket.put(blobKey(sha256), bytes, {
    httpMetadata: {
      contentType: detectedMime,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    },
    customMetadata: {
      sha256,
      mimeType: detectedMime,
      sizeBytes: String(bytes.length),
      uploaderPub: auth.pubkey,
      communityId: auth.communityId,
      uploadedAtMs: String(nowMs),
    },
  });

  const alreadyPinned = await bucket.head(pinKey(sha256));
  if (!alreadyPinned) {
    const pending: PendingRecord = {
      sha256,
      communityId: auth.communityId,
      uploaderPub: auth.pubkey,
      mimeType: detectedMime,
      sizeBytes: bytes.length,
      uploadedAtMs: nowMs,
    };
    await writeJsonToR2(bucket, pendingKey(sha256), pending);
  }

  await appendAudit(bucket, {
    action: 'UPLOAD',
    sha256,
    timestampMs: nowMs,
    communityId: auth.communityId,
    actor: auth.pubkey,
    sizeBytes: bytes.length,
    mimeType: detectedMime,
  });

  return jsonResponse(request, env, 201, {
    sha256,
    mimeType: detectedMime,
    sizeBytes: bytes.length,
    deduplicated: false,
  });
}

async function handlePinPacket(
  request: Request,
  env: MediaWorkerEnv,
  nowMs: number,
): Promise<Response> {
  const authHeader = request.headers.get('Authorization') ?? '';
  const configuredToken = env.ADMIN_TOKEN?.trim();
  const isAdmin =
    Boolean(configuredToken) &&
    authHeader.startsWith('Bearer ') &&
    constantTimeEqual(authHeader.slice(7).trim(), configuredToken!);

  let pinAuth = null;
  if (!isAdmin) {
    try {
      pinAuth = verifyBlossomActionAuth(authHeader, 'pin', nowMs);
    } catch (err) {
      return jsonResponse(request, env, 401, {
        error: err instanceof Error ? err.message : 'Autorização obrigatória para POST /pin.',
      });
    }
    if (!checkPubRate(pinRateByPub, pinAuth.pubkey, MAX_PINS_PER_MIN_PER_PUB, nowMs)) {
      return jsonResponse(request, env, 429, {
        error: 'Limite de requisições de fixação por minuto excedido.',
      });
    }
  }

  const rawBytes = new Uint8Array(await request.arrayBuffer());
  if (
    rawBytes.length < WIRE_CONSTANTS.HEADER_SIZE ||
    rawBytes.length > WIRE_CONSTANTS.MAX_PACKET_SIZE
  ) {
    return jsonResponse(request, env, 400, {
      error: `Pacote TLV fora dos limites [102..${WIRE_CONSTANTS.MAX_PACKET_SIZE}] bytes.`,
    });
  }

  const docIdHex = computeSha256Hex(rawBytes);
  if (pinAuth && pinAuth.expectedHash !== docIdHex) {
    return jsonResponse(request, env, 401, {
      error: "Hash ['x'] da autorização não confere com o docId do pacote TLV.",
    });
  }

  let doc;
  try {
    doc = await unpackAndVerifyDocument(rawBytes);
  } catch (err) {
    return jsonResponse(request, env, 400, {
      error: err instanceof Error ? err.message : 'Pacote TLV inválido.',
    });
  }

  const scopeBlock = doc.blocks.find((b) => b.tag === Tag.SCOPE);
  if (!scopeBlock) {
    return jsonResponse(request, env, 400, { error: 'Pacote sem tag SCOPE.' });
  }
  const scope = readUtf8Block(scopeBlock);
  const communityId = scope.split('/')[0] ?? scope;
  if (pinAuth && pinAuth.communityId !== communityId) {
    return jsonResponse(request, env, 403, {
      error: 'Comunidade da autorização não confere com o SCOPE do pacote TLV.',
    });
  }
  const bucket = env.MEDIA_BUCKET;

  let updatedPolicyDays: number | null = null;
  if (doc.docType === DocType.CONFIG && !scope.includes('/')) {
    const kindBlock = doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
    const kind = kindBlock ? readConfigKindBlock(kindBlock) : ConfigKind.COMMUNITY;
    if (kind === ConfigKind.COMMUNITY) {
      const hasParent = doc.blocks.some((b) => b.tag === Tag.PARENT_HASH);
      const authorPubHex = bytesToHex(doc.authorPub);
      const isAnchoredGenesis =
        !hasParent && matchesCommunityGenesisAuthor(communityId, authorPubHex);
      if (isAdmin || isAnchoredGenesis) {
        const advPatch = extractAdvancedParamsPatch(doc.blocks);
        const orphanBlock = doc.blocks.find((b) => b.tag === Tag.MEDIA_ORPHAN_DAYS);
        const orphanDays =
          advPatch.mediaOrphanDays ?? (orphanBlock ? readMediaOrphanDaysBlock(orphanBlock) : null);
        if (orphanDays !== null) {
          const policy: PolicyRecord = {
            communityId,
            orphanDays,
            docIdHex,
            updatedAtMs: nowMs,
          };
          await writeJsonToR2(bucket, policyKey(communityId), policy);
          updatedPolicyDays = orphanDays;
        }
      }
    }
  }

  const hashesToPin: string[] = [];
  if (doc.docType === DocType.PROPOSAL || doc.docType === DocType.EXECUTION) {
    for (const block of doc.blocks) {
      if (block.tag === Tag.FIELD_MEDIA) {
        hashesToPin.push(readFieldMediaBlock(block).sha256);
      }
    }
  } else if (doc.docType === DocType.MEMB_JOIN || doc.docType === DocType.MEMB_PROFILE) {
    for (const block of doc.blocks) {
      if (block.tag === Tag.AUTHOR_AVATAR) {
        hashesToPin.push(readAuthorAvatarBlock(block));
      }
    }
  }

  const pinnedHashes: string[] = [];
  for (const sha256 of hashesToPin) {
    const blocked = await bucket.head(blocklistKey(sha256));
    if (blocked) {
      continue;
    }
    const existingBlob = await bucket.head(blobKey(sha256));
    if (!existingBlob) {
      continue;
    }
    const blobCommunity = existingBlob.customMetadata?.['communityId'];
    const blobUploader = existingBlob.customMetadata?.['uploaderPub'];
    if (!isAdmin) {
      if (blobCommunity && blobCommunity !== communityId) {
        continue;
      }
      if (pinAuth && blobUploader && blobUploader !== pinAuth.pubkey) {
        continue;
      }
    }

    const existingPin = await readJsonFromR2<PinRecord>(bucket, pinKey(sha256));
    const sources = existingPin ? [...existingPin.sources] : [];
    if (!sources.some((s) => s.docIdHex === docIdHex)) {
      sources.push({ communityId, docIdHex, pinnedAtMs: nowMs });
      await writeJsonToR2(bucket, pinKey(sha256), {
        sha256,
        sources,
      } satisfies PinRecord);
      await appendAudit(bucket, {
        action: 'PIN',
        sha256,
        timestampMs: nowMs,
        communityId,
        sourceDocId: docIdHex,
      });
    }
    await bucket.delete(pendingKey(sha256));
    pinnedHashes.push(sha256);
  }

  return jsonResponse(request, env, 200, {
    docIdHex,
    communityId,
    pinnedHashes,
    updatedPolicyDays,
  });
}

async function handleAdminTakedown(
  request: Request,
  env: MediaWorkerEnv,
  sha256: string,
  nowMs: number,
): Promise<Response> {
  const configuredToken = env.ADMIN_TOKEN?.trim();
  if (!configuredToken) {
    return jsonResponse(request, env, 503, { error: 'ADMIN_TOKEN não configurado neste nó.' });
  }

  const authHeader = request.headers.get('Authorization') ?? '';
  const supplied = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!supplied || !constantTimeEqual(supplied, configuredToken)) {
    return jsonResponse(request, env, 403, { error: 'Credencial administrativa inválida.' });
  }

  let reason = 'MODERATION_TAKEDOWN';
  try {
    const parsed = (await request.json()) as { readonly reason?: unknown };
    if (typeof parsed.reason === 'string' && parsed.reason.trim()) {
      reason = parsed.reason.trim().slice(0, 120);
    }
  } catch {
    // Corpo opcional
  }

  const bucket = env.MEDIA_BUCKET;
  const blockRecord: BlocklistRecord = {
    sha256,
    reason,
    actor: 'admin',
    blockedAtMs: nowMs,
  };

  await writeJsonToR2(bucket, blocklistKey(sha256), blockRecord);
  await bucket.delete([blobKey(sha256), pendingKey(sha256), pinKey(sha256)]);
  await appendAudit(bucket, {
    action: 'DELETE',
    sha256,
    timestampMs: nowMs,
    actor: 'admin',
    reason,
  });

  return jsonResponse(request, env, 200, { removed: true, sha256, reason });
}

/**
 * Executa a varredura de limpeza (GC) sobre uploads temporários em `pending/`.
 * Nunca remove hashes fixados em `pins/` e aplica `min(MEDIA_ORPHAN_DAYS, SERVER_MAX_ORPHAN_DAYS)`.
 */
export async function runOrphanGc(env: MediaWorkerEnv, nowMs = Date.now()): Promise<GcRunSummary> {
  const defaultDays = parsePositiveIntEnv(env.DEFAULT_ORPHAN_DAYS, FALLBACK_DEFAULT_ORPHAN_DAYS);
  const serverMaxDays = parsePositiveIntEnv(
    env.SERVER_MAX_ORPHAN_DAYS,
    FALLBACK_SERVER_MAX_ORPHAN_DAYS,
  );
  const bucket = env.MEDIA_BUCKET;
  const policyCache = new Map<string, number>();

  let scannedPending = 0;
  let reconciledPinned = 0;
  let deletedExpired = 0;
  let cursor: string | undefined;

  do {
    const page = await bucket.list({
      prefix: 'pending/',
      ...(cursor !== undefined ? { cursor } : {}),
    });

    for (const obj of page.objects) {
      scannedPending += 1;
      const pending = await readJsonFromR2<PendingRecord>(bucket, obj.key);
      if (!pending) {
        continue;
      }

      const pinExists = await bucket.head(pinKey(pending.sha256));
      if (pinExists) {
        await bucket.delete(obj.key);
        reconciledPinned += 1;
        continue;
      }

      let communityDays = policyCache.get(pending.communityId);
      if (communityDays === undefined) {
        const policy = await readJsonFromR2<PolicyRecord>(bucket, policyKey(pending.communityId));
        communityDays = policy?.orphanDays ?? defaultDays;
        policyCache.set(pending.communityId, communityDays);
      }

      const effectiveDays = Math.max(1, Math.min(communityDays, serverMaxDays));
      if (nowMs >= pending.uploadedAtMs + effectiveDays * DAY_MS) {
        await bucket.delete([blobKey(pending.sha256), obj.key]);
        await appendAudit(bucket, {
          action: 'DELETE',
          sha256: pending.sha256,
          timestampMs: nowMs,
          communityId: pending.communityId,
          actor: 'GC_CRON',
          reason: 'ORPHAN_EXPIRED',
        });
        deletedExpired += 1;
      }
    }

    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  return { scannedPending, reconciledPinned, deletedExpired };
}

/**
 * Roteador HTTP principal compatível com Cloudflare Workers e Blossom (`HEAD/GET /<sha256>`, `PUT /upload`).
 */
export async function handleMediaRequest(
  request: Request,
  env: MediaWorkerEnv,
  nowMs = Date.now(),
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: getCorsHeaders(request, env) });
  }

  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === 'GET' && path === '/health') {
    return jsonResponse(request, env, 200, {
      ok: true,
      maxBytesByMime: MEDIA_MIME_MAX_BYTES,
      defaultOrphanDays: parsePositiveIntEnv(env.DEFAULT_ORPHAN_DAYS, FALLBACK_DEFAULT_ORPHAN_DAYS),
      serverMaxOrphanDays: parsePositiveIntEnv(
        env.SERVER_MAX_ORPHAN_DAYS,
        FALLBACK_SERVER_MAX_ORPHAN_DAYS,
      ),
    });
  }

  if (request.method === 'PUT' && path === '/upload') {
    return handleUpload(request, env, nowMs);
  }

  if (request.method === 'POST' && path === '/pin') {
    return handlePinPacket(request, env, nowMs);
  }

  if (request.method === 'DELETE' && path.startsWith('/admin/takedown/')) {
    const sha256 = parseSha256PathParam(path.slice('/admin/takedown/'.length));
    if (!sha256) {
      return jsonResponse(request, env, 400, { error: 'SHA-256 inválido.' });
    }
    return handleAdminTakedown(request, env, sha256, nowMs);
  }

  if (path.startsWith('/') && path.slice(1).indexOf('/') === -1) {
    const sha256 = parseSha256PathParam(path.slice(1));
    if (sha256) {
      if (request.method === 'GET' || request.method === 'HEAD') {
        return handleReadBlob(request, env, sha256);
      }
      if (request.method === 'DELETE') {
        return jsonResponse(request, env, 405, {
          error: 'Exclusão direta pelo cliente não é permitida neste servidor CAS.',
        });
      }
    }
  }

  return jsonResponse(request, env, 404, { error: 'Rota não encontrada.' });
}
