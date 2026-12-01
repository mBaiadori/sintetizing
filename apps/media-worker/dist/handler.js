import { COMMUNITY_ADVANCED_DEFAULTS, ConfigKind, DocType, extractAdvancedParamsPatch, MEDIA_MIME_MAX_BYTES, readConfigKindBlock, readFieldMediaBlock, readMediaOrphanDaysBlock, readUtf8Block, Tag, unpackAndVerifyDocument, WIRE_CONSTANTS, } from "@sintetizing/wire";
import { computeSha256Hex, constantTimeEqual, getMaxAllowedUploadBytes, inspectMagicBytes, parseSha256PathParam, verifyBlossomUploadAuth, } from "./security.js";
const DAY_MS = 86_400_000;
const FALLBACK_DEFAULT_ORPHAN_DAYS = COMMUNITY_ADVANCED_DEFAULTS.mediaOrphanDays.defaultValue;
const FALLBACK_SERVER_MAX_ORPHAN_DAYS = COMMUNITY_ADVANCED_DEFAULTS.mediaOrphanDays.max;
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
function blobKey(sha256) {
    return `blobs/${sha256}`;
}
function pendingKey(sha256) {
    return `pending/${sha256}.json`;
}
function pinKey(sha256) {
    return `pins/${sha256}.json`;
}
function blocklistKey(sha256) {
    return `blocklist/${sha256}.json`;
}
function policyKey(communityId) {
    return `policies/${encodeURIComponent(communityId)}.json`;
}
function auditKey(timestampMs, action, sha256) {
    const day = new Date(timestampMs).toISOString().slice(0, 10);
    return `audit/${day}/${timestampMs}-${action.toLowerCase()}-${sha256.slice(0, 12)}.json`;
}
function parsePositiveIntEnv(raw, fallback) {
    if (!raw) {
        return fallback;
    }
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}
function getCorsHeaders(env) {
    return {
        "Access-Control-Allow-Origin": env.ALLOWED_ORIGINS?.trim() || "*",
        "Access-Control-Allow-Methods": "GET, HEAD, PUT, POST, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Max-Age": "86400",
    };
}
function jsonResponse(env, status, body, extraHeaders) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "X-Content-Type-Options": "nosniff",
            ...getCorsHeaders(env),
            ...extraHeaders,
        },
    });
}
async function readJsonFromR2(bucket, key) {
    const obj = await bucket.get(key);
    if (!obj) {
        return null;
    }
    try {
        return JSON.parse(await obj.text());
    }
    catch {
        return null;
    }
}
async function writeJsonToR2(bucket, key, data) {
    await bucket.put(key, JSON.stringify(data), {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
}
async function appendAudit(bucket, entry) {
    await writeJsonToR2(bucket, auditKey(entry.timestampMs, entry.action, entry.sha256), entry);
}
async function handleReadBlob(request, env, sha256) {
    const bucket = env.MEDIA_BUCKET;
    const blocked = await bucket.head(blocklistKey(sha256));
    if (blocked) {
        return jsonResponse(env, 410, {
            error: "Mídia removida por moderação.",
            sha256,
        });
    }
    if (request.method === "HEAD") {
        const head = await bucket.head(blobKey(sha256));
        if (!head) {
            return jsonResponse(env, 404, { error: "Arquivo não encontrado.", sha256 });
        }
        return new Response(null, {
            status: 200,
            headers: {
                "Content-Type": head.httpMetadata?.contentType || "application/octet-stream",
                "Content-Length": String(head.size),
                "Cache-Control": IMMUTABLE_CACHE_CONTROL,
                ETag: `"${sha256}"`,
                "X-Content-Type-Options": "nosniff",
                ...getCorsHeaders(env),
            },
        });
    }
    const obj = await bucket.get(blobKey(sha256));
    if (!obj) {
        return jsonResponse(env, 404, { error: "Arquivo não encontrado.", sha256 });
    }
    const bytes = await obj.arrayBuffer();
    const contentType = obj.httpMetadata?.contentType || "application/octet-stream";
    const isInlineSafe = contentType === "image/webp" || contentType === "application/pdf";
    return new Response(bytes, {
        status: 200,
        headers: {
            "Content-Type": contentType,
            "Content-Length": String(obj.size),
            "Cache-Control": IMMUTABLE_CACHE_CONTROL,
            ETag: `"${sha256}"`,
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            ...(isInlineSafe ? {} : { "Content-Disposition": "attachment" }),
            ...getCorsHeaders(env),
        },
    });
}
async function handleUpload(request, env, nowMs) {
    const maxAnyBytes = getMaxAllowedUploadBytes();
    const contentLengthHeader = request.headers.get("Content-Length");
    if (contentLengthHeader !== null) {
        const declared = Number(contentLengthHeader);
        if (!Number.isFinite(declared) || declared < 1 || declared > maxAnyBytes) {
            return jsonResponse(env, 413, {
                error: `Tamanho declarado (${contentLengthHeader}) excede o limite máximo de ${maxAnyBytes} bytes.`,
            });
        }
    }
    const rawBuffer = await request.arrayBuffer();
    const bytes = new Uint8Array(rawBuffer);
    if (bytes.length < 1 || bytes.length > maxAnyBytes) {
        return jsonResponse(env, 413, {
            error: `Arquivo com ${bytes.length} bytes fora do intervalo [1..${maxAnyBytes}].`,
        });
    }
    const detectedMime = inspectMagicBytes(bytes, request.headers.get("Content-Type"));
    if (!detectedMime) {
        return jsonResponse(env, 415, {
            error: "Formato não suportado pelos magic bytes. Permitido: WebP, PDF, MD, TXT, CSV, DOCX, XLSX, ODT e ODS.",
        });
    }
    const mimeLimit = MEDIA_MIME_MAX_BYTES[detectedMime];
    if (bytes.length > mimeLimit) {
        return jsonResponse(env, 413, {
            error: `Arquivo ${detectedMime} com ${bytes.length} bytes excede o teto de ${mimeLimit} bytes.`,
        });
    }
    const sha256 = computeSha256Hex(bytes);
    let auth;
    try {
        auth = verifyBlossomUploadAuth(request.headers.get("Authorization"), sha256, nowMs);
    }
    catch (err) {
        return jsonResponse(env, 401, {
            error: err instanceof Error ? err.message : "Falha na autorização.",
        });
    }
    const bucket = env.MEDIA_BUCKET;
    const blocked = await bucket.head(blocklistKey(sha256));
    if (blocked) {
        return jsonResponse(env, 403, {
            error: "Upload recusado: hash bloqueado por moderação.",
            sha256,
        });
    }
    // Anti-sobrescrita: se o blob já existe, retorna sucesso idempotente sem reescrever
    const existingBlob = await bucket.head(blobKey(sha256));
    if (existingBlob) {
        return jsonResponse(env, 200, {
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
        const pending = {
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
        action: "UPLOAD",
        sha256,
        timestampMs: nowMs,
        communityId: auth.communityId,
        actor: auth.pubkey,
        sizeBytes: bytes.length,
        mimeType: detectedMime,
    });
    return jsonResponse(env, 201, {
        sha256,
        mimeType: detectedMime,
        sizeBytes: bytes.length,
        deduplicated: false,
    });
}
async function handlePinPacket(request, env, nowMs) {
    const rawBytes = new Uint8Array(await request.arrayBuffer());
    if (rawBytes.length < WIRE_CONSTANTS.HEADER_SIZE ||
        rawBytes.length > WIRE_CONSTANTS.MAX_PACKET_SIZE) {
        return jsonResponse(env, 400, {
            error: `Pacote TLV fora dos limites [102..${WIRE_CONSTANTS.MAX_PACKET_SIZE}] bytes.`,
        });
    }
    let doc;
    try {
        doc = await unpackAndVerifyDocument(rawBytes);
    }
    catch (err) {
        return jsonResponse(env, 400, {
            error: err instanceof Error ? err.message : "Pacote TLV inválido.",
        });
    }
    const scopeBlock = doc.blocks.find((b) => b.tag === Tag.SCOPE);
    if (!scopeBlock) {
        return jsonResponse(env, 400, { error: "Pacote sem tag SCOPE." });
    }
    const scope = readUtf8Block(scopeBlock);
    const communityId = scope.split("/")[0] ?? scope;
    const docIdHex = computeSha256Hex(rawBytes);
    const bucket = env.MEDIA_BUCKET;
    let updatedPolicyDays = null;
    if (doc.docType === DocType.CONFIG && !scope.includes("/")) {
        const kindBlock = doc.blocks.find((b) => b.tag === Tag.CONFIG_KIND);
        const kind = kindBlock ? readConfigKindBlock(kindBlock) : ConfigKind.COMMUNITY;
        if (kind === ConfigKind.COMMUNITY) {
            const advPatch = extractAdvancedParamsPatch(doc.blocks);
            const orphanBlock = doc.blocks.find((b) => b.tag === Tag.MEDIA_ORPHAN_DAYS);
            const orphanDays = advPatch.mediaOrphanDays ??
                (orphanBlock ? readMediaOrphanDaysBlock(orphanBlock) : null);
            if (orphanDays !== null) {
                const policy = {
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
    const pinnedHashes = [];
    if (doc.docType === DocType.PROPOSAL || doc.docType === DocType.EXECUTION) {
        const mediaBlocks = doc.blocks.filter((b) => b.tag === Tag.FIELD_MEDIA);
        for (const block of mediaBlocks) {
            const field = readFieldMediaBlock(block);
            const blocked = await bucket.head(blocklistKey(field.sha256));
            if (blocked) {
                continue;
            }
            const existingBlob = await bucket.head(blobKey(field.sha256));
            if (!existingBlob) {
                continue;
            }
            const existingPin = await readJsonFromR2(bucket, pinKey(field.sha256));
            const sources = existingPin ? [...existingPin.sources] : [];
            if (!sources.some((s) => s.docIdHex === docIdHex)) {
                sources.push({ communityId, docIdHex, pinnedAtMs: nowMs });
                await writeJsonToR2(bucket, pinKey(field.sha256), {
                    sha256: field.sha256,
                    sources,
                });
                await appendAudit(bucket, {
                    action: "PIN",
                    sha256: field.sha256,
                    timestampMs: nowMs,
                    communityId,
                    sourceDocId: docIdHex,
                });
            }
            await bucket.delete(pendingKey(field.sha256));
            pinnedHashes.push(field.sha256);
        }
    }
    return jsonResponse(env, 200, {
        docIdHex,
        communityId,
        pinnedHashes,
        updatedPolicyDays,
    });
}
async function handleAdminTakedown(request, env, sha256, nowMs) {
    const configuredToken = env.ADMIN_TOKEN?.trim();
    if (!configuredToken) {
        return jsonResponse(env, 503, { error: "ADMIN_TOKEN não configurado neste nó." });
    }
    const authHeader = request.headers.get("Authorization") ?? "";
    const supplied = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!supplied || !constantTimeEqual(supplied, configuredToken)) {
        return jsonResponse(env, 403, { error: "Credencial administrativa inválida." });
    }
    let reason = "MODERATION_TAKEDOWN";
    try {
        const parsed = (await request.json());
        if (typeof parsed.reason === "string" && parsed.reason.trim()) {
            reason = parsed.reason.trim().slice(0, 120);
        }
    }
    catch {
        // Corpo opcional
    }
    const bucket = env.MEDIA_BUCKET;
    const blockRecord = {
        sha256,
        reason,
        actor: "admin",
        blockedAtMs: nowMs,
    };
    await writeJsonToR2(bucket, blocklistKey(sha256), blockRecord);
    await bucket.delete([blobKey(sha256), pendingKey(sha256), pinKey(sha256)]);
    await appendAudit(bucket, {
        action: "DELETE",
        sha256,
        timestampMs: nowMs,
        actor: "admin",
        reason,
    });
    return jsonResponse(env, 200, { removed: true, sha256, reason });
}
/**
 * Executa a varredura de limpeza (GC) sobre uploads temporários em `pending/`.
 * Nunca remove hashes fixados em `pins/` e aplica `min(MEDIA_ORPHAN_DAYS, SERVER_MAX_ORPHAN_DAYS)`.
 */
export async function runOrphanGc(env, nowMs = Date.now()) {
    const defaultDays = parsePositiveIntEnv(env.DEFAULT_ORPHAN_DAYS, FALLBACK_DEFAULT_ORPHAN_DAYS);
    const serverMaxDays = parsePositiveIntEnv(env.SERVER_MAX_ORPHAN_DAYS, FALLBACK_SERVER_MAX_ORPHAN_DAYS);
    const bucket = env.MEDIA_BUCKET;
    const policyCache = new Map();
    let scannedPending = 0;
    let reconciledPinned = 0;
    let deletedExpired = 0;
    let cursor;
    do {
        const page = await bucket.list({
            prefix: "pending/",
            ...(cursor !== undefined ? { cursor } : {}),
        });
        for (const obj of page.objects) {
            scannedPending += 1;
            const pending = await readJsonFromR2(bucket, obj.key);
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
                const policy = await readJsonFromR2(bucket, policyKey(pending.communityId));
                communityDays = policy?.orphanDays ?? defaultDays;
                policyCache.set(pending.communityId, communityDays);
            }
            const effectiveDays = Math.max(1, Math.min(communityDays, serverMaxDays));
            if (nowMs >= pending.uploadedAtMs + effectiveDays * DAY_MS) {
                await bucket.delete([blobKey(pending.sha256), obj.key]);
                await appendAudit(bucket, {
                    action: "DELETE",
                    sha256: pending.sha256,
                    timestampMs: nowMs,
                    communityId: pending.communityId,
                    actor: "GC_CRON",
                    reason: "ORPHAN_EXPIRED",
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
export async function handleMediaRequest(request, env, nowMs = Date.now()) {
    if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: getCorsHeaders(env) });
    }
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && path === "/health") {
        return jsonResponse(env, 200, {
            ok: true,
            maxBytesByMime: MEDIA_MIME_MAX_BYTES,
            defaultOrphanDays: parsePositiveIntEnv(env.DEFAULT_ORPHAN_DAYS, FALLBACK_DEFAULT_ORPHAN_DAYS),
            serverMaxOrphanDays: parsePositiveIntEnv(env.SERVER_MAX_ORPHAN_DAYS, FALLBACK_SERVER_MAX_ORPHAN_DAYS),
        });
    }
    if (request.method === "PUT" && path === "/upload") {
        return handleUpload(request, env, nowMs);
    }
    if (request.method === "POST" && path === "/pin") {
        return handlePinPacket(request, env, nowMs);
    }
    if (request.method === "DELETE" && path.startsWith("/admin/takedown/")) {
        const sha256 = parseSha256PathParam(path.slice("/admin/takedown/".length));
        if (!sha256) {
            return jsonResponse(env, 400, { error: "SHA-256 inválido." });
        }
        return handleAdminTakedown(request, env, sha256, nowMs);
    }
    if (path.startsWith("/") && path.slice(1).indexOf("/") === -1) {
        const sha256 = parseSha256PathParam(path.slice(1));
        if (sha256) {
            if (request.method === "GET" || request.method === "HEAD") {
                return handleReadBlob(request, env, sha256);
            }
            if (request.method === "DELETE") {
                return jsonResponse(env, 405, {
                    error: "Exclusão direta pelo cliente não é permitida neste servidor CAS.",
                });
            }
        }
    }
    return jsonResponse(env, 404, { error: "Rota não encontrada." });
}
//# sourceMappingURL=handler.js.map