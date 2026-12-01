import { bytesToHex } from '@noble/hashes/utils';
import { calculateDocId, RELAY_INFRA_DEFAULTS, unpackAndVerifyDocument, WIRE_CONSTANTS, } from '@sintetizing/wire';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { matchFilters, validateEvent, verifyEvent } from 'nostr-tools';
import { WebSocket, WebSocketServer } from 'ws';
import { base64ToBytes, SINTETIZE_CHAT_NOSTR_KIND, SINTETIZE_DRAFT_NOSTR_KIND, SINTETIZE_NOSTR_KIND, } from './nostr-codec.js';
const SINTETIZE_GUARDED_KINDS = new Set([
    SINTETIZE_NOSTR_KIND,
    SINTETIZE_CHAT_NOSTR_KIND,
    SINTETIZE_DRAFT_NOSTR_KIND,
]);
const RATE_WINDOW_MS = 60_000;
function sendJson(ws, tuple) {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(tuple));
    }
}
function isSignedNostrEvent(candidate) {
    if (!validateEvent(candidate)) {
        return false;
    }
    return ('id' in candidate &&
        typeof candidate.id === 'string' &&
        'sig' in candidate &&
        typeof candidate.sig === 'string');
}
function findTagValue(event, name) {
    for (const t of event.tags) {
        if (t[0] === name && typeof t[1] === 'string') {
            return t[1];
        }
    }
    return null;
}
function getTag(event, name) {
    return findTagValue(event, name) ?? '-';
}
function extractClientIp(req) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
        return cfIp.trim();
    }
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
        const first = forwarded.split(',')[0]?.trim();
        if (first) {
            return first;
        }
    }
    return req.socket.remoteAddress ?? 'unknown';
}
/**
 * Mini-Relay Nostr NIP-01 com Guardião stateless `@sintetizing/wire` e limites
 * operacionais (`RELAY_INFRA_DEFAULTS`): conexões/IP, eventos/min, bytes/min,
 * janela de relógio futuro e heartbeat contra conexões ociosas.
 */
export class LocalNostrRelay {
    port;
    host;
    eventsFile;
    onLog;
    limits;
    enforceSintetizeGuardian;
    allowedCommunities;
    events = new Map();
    seenPacketHashes = new Set();
    subscriptions = new Map();
    clientIpByWs = new Map();
    connectionsByIp = new Map();
    lastActivityByWs = new Map();
    ipRateWindows = new Map();
    pubRateWindows = new Map();
    server = null;
    wss = null;
    heartbeatTimer = null;
    boundPort = 0;
    rejectedCount = 0;
    constructor(options) {
        this.port = options?.port ?? 8080;
        this.host = options?.host;
        this.onLog = options?.onLog;
        this.limits = { ...RELAY_INFRA_DEFAULTS, ...(options?.limits ?? {}) };
        this.enforceSintetizeGuardian = options?.enforceSintetizeGuardian ?? true;
        this.allowedCommunities =
            options?.allowedCommunities && options.allowedCommunities.length > 0
                ? new Set(options.allowedCommunities)
                : null;
        if (options?.dataDir) {
            if (!existsSync(options.dataDir)) {
                mkdirSync(options.dataDir, { recursive: true });
            }
            this.eventsFile = join(options.dataDir, 'nostr-events.jsonl');
            this.loadFromDisk();
        }
        else {
            this.eventsFile = null;
        }
    }
    async start() {
        if (this.server) {
            return this.boundPort;
        }
        const server = http.createServer((req, res) => {
            this.handleHttp(req, res);
        });
        const wss = new WebSocketServer({
            server,
            maxPayload: WIRE_CONSTANTS.MAX_PACKET_SIZE * 2,
        });
        wss.on('connection', (ws, req) => {
            const clientIp = extractClientIp(req);
            const currentCount = this.connectionsByIp.get(clientIp) ?? 0;
            if (currentCount >= this.limits.maxConnectionsPerIp) {
                this.rejectedCount += 1;
                this.log(`connection rejected (maxConnectionsPerIp=${this.limits.maxConnectionsPerIp}) ip=${clientIp}`);
                ws.close(1008, 'too many connections from IP');
                return;
            }
            this.connectionsByIp.set(clientIp, currentCount + 1);
            this.clientIpByWs.set(ws, clientIp);
            this.lastActivityByWs.set(ws, Date.now());
            this.subscriptions.set(ws, new Map());
            this.log(`connection ${clientIp} (ativos=${wss.clients.size})`);
            ws.on('pong', () => {
                this.lastActivityByWs.set(ws, Date.now());
            });
            ws.on('message', (data) => {
                this.lastActivityByWs.set(ws, Date.now());
                const rawText = typeof data === 'string' ? data : data.toString('utf8');
                void this.handleWsMessage(ws, rawText);
            });
            ws.on('close', () => {
                this.cleanupSocket(ws);
                this.log(`close ${clientIp} (ativos=${wss.clients.size})`);
            });
        });
        const intervalMs = Math.max(1_000, Math.floor(this.limits.idleTimeoutMs / 2));
        this.heartbeatTimer = setInterval(() => {
            this.sweepIdleConnections();
        }, intervalMs);
        this.heartbeatTimer.unref?.();
        await new Promise((resolve, reject) => {
            server.once('error', reject);
            const onListen = () => {
                server.off('error', reject);
                resolve();
            };
            if (this.host) {
                server.listen(this.port, this.host, onListen);
            }
            else {
                server.listen(this.port, onListen);
            }
        });
        const address = server.address();
        this.boundPort = typeof address === 'object' && address ? address.port : this.port;
        this.server = server;
        this.wss = wss;
        return this.boundPort;
    }
    async stop() {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
        if (this.wss) {
            for (const client of this.wss.clients) {
                client.terminate();
            }
            await new Promise((resolve) => {
                this.wss?.close(() => resolve());
            });
            this.wss = null;
        }
        if (this.server) {
            await new Promise((resolve) => {
                this.server?.close(() => resolve());
            });
            this.server = null;
        }
        this.subscriptions.clear();
        this.clientIpByWs.clear();
        this.connectionsByIp.clear();
        this.lastActivityByWs.clear();
    }
    cleanupSocket(ws) {
        this.subscriptions.delete(ws);
        this.lastActivityByWs.delete(ws);
        const ip = this.clientIpByWs.get(ws);
        this.clientIpByWs.delete(ws);
        if (ip) {
            const next = (this.connectionsByIp.get(ip) ?? 1) - 1;
            if (next <= 0) {
                this.connectionsByIp.delete(ip);
            }
            else {
                this.connectionsByIp.set(ip, next);
            }
        }
    }
    sweepIdleConnections() {
        if (!this.wss) {
            return;
        }
        const nowMs = Date.now();
        for (const ws of this.wss.clients) {
            const lastMs = this.lastActivityByWs.get(ws) ?? nowMs;
            if (nowMs - lastMs > this.limits.idleTimeoutMs) {
                ws.terminate();
                this.cleanupSocket(ws);
            }
            else if (ws.readyState === WebSocket.OPEN) {
                ws.ping();
            }
        }
    }
    checkIpRateLimit(ip, byteLength, nowMs) {
        const existing = this.ipRateWindows.get(ip);
        if (!existing || nowMs - existing.windowStartMs >= RATE_WINDOW_MS) {
            if (byteLength > this.limits.maxBytesPerMinPerIp) {
                return 'rate-limited: ip byte quota exceeded';
            }
            this.ipRateWindows.set(ip, { windowStartMs: nowMs, events: 1, bytes: byteLength });
            return null;
        }
        if (existing.events + 1 > this.limits.maxEventsPerMinPerIp) {
            return 'rate-limited: ip event quota exceeded';
        }
        if (existing.bytes + byteLength > this.limits.maxBytesPerMinPerIp) {
            return 'rate-limited: ip byte quota exceeded';
        }
        existing.events += 1;
        existing.bytes += byteLength;
        return null;
    }
    checkPubRateLimit(pubkey, nowMs) {
        const existing = this.pubRateWindows.get(pubkey);
        if (!existing || nowMs - existing.windowStartMs >= RATE_WINDOW_MS) {
            this.pubRateWindows.set(pubkey, { windowStartMs: nowMs, events: 1 });
            return null;
        }
        if (existing.events + 1 > this.limits.maxEventsPerMinPerPub) {
            return 'rate-limited: pubkey event quota exceeded';
        }
        existing.events += 1;
        return null;
    }
    async validateSintetizeEvent(candidate, nowMs) {
        const maxCreatedAt = Math.floor(nowMs / 1000) + this.limits.maxFutureSkewSec;
        if (candidate.created_at > maxCreatedAt) {
            return 'invalid: created_at exceeds future clock skew';
        }
        if (this.allowedCommunities) {
            const commTag = findTagValue(candidate, 't');
            if (!commTag || !this.allowedCommunities.has(commTag)) {
                return 'blocked: community not allowed on this relay';
            }
        }
        if (this.enforceSintetizeGuardian && SINTETIZE_GUARDED_KINDS.has(candidate.kind)) {
            let rawBytes;
            try {
                rawBytes = base64ToBytes(candidate.content);
            }
            catch {
                return 'invalid: malformed base64 TLV payload';
            }
            if (rawBytes.length === 0 || rawBytes.length > WIRE_CONSTANTS.MAX_PACKET_SIZE) {
                return 'invalid: TLV payload out of size bounds';
            }
            try {
                await unpackAndVerifyDocument(rawBytes);
            }
            catch (err) {
                const msg = err instanceof Error ? err.message : 'TLV verification failed';
                return `invalid: ${msg}`;
            }
            const declaredHash = findTagValue(candidate, 'h');
            if (declaredHash !== null) {
                const actualDocId = bytesToHex(calculateDocId(rawBytes));
                if (declaredHash.toLowerCase() !== actualDocId) {
                    return 'invalid: h tag mismatch with TLV docId';
                }
            }
        }
        return null;
    }
    log(msg) {
        this.onLog?.(`[nostr-relay] ${msg}`);
    }
    insertVerifiedEvent(candidate) {
        const packetHash = getTag(candidate, 'h');
        if (packetHash !== '-' && this.seenPacketHashes.has(packetHash)) {
            return false;
        }
        if (candidate.kind >= 30000 && candidate.kind < 40000) {
            const dTag = findTagValue(candidate, 'd');
            if (dTag !== null) {
                for (const [existingId, existing] of this.events.entries()) {
                    if (existing.pubkey === candidate.pubkey &&
                        existing.kind === candidate.kind &&
                        findTagValue(existing, 'd') === dTag) {
                        if (existing.created_at > candidate.created_at) {
                            return false;
                        }
                        this.events.delete(existingId);
                        const oldHash = findTagValue(existing, 'h');
                        if (oldHash !== null) {
                            this.seenPacketHashes.delete(oldHash);
                        }
                    }
                }
            }
        }
        if (this.events.has(candidate.id)) {
            return false;
        }
        this.events.set(candidate.id, candidate);
        if (packetHash !== '-') {
            this.seenPacketHashes.add(packetHash);
        }
        return true;
    }
    loadFromDisk() {
        if (!this.eventsFile || !existsSync(this.eventsFile)) {
            return;
        }
        const raw = readFileSync(this.eventsFile, 'utf8');
        for (const line of raw.split('\n')) {
            const trimmed = line.trim();
            if (!trimmed) {
                continue;
            }
            try {
                const parsed = JSON.parse(trimmed);
                if (isSignedNostrEvent(parsed) && verifyEvent(parsed)) {
                    this.insertVerifiedEvent(parsed);
                }
            }
            catch {
                // ignora linha inválida em disco
            }
        }
    }
    persistEvent(event) {
        if (!this.eventsFile) {
            return;
        }
        appendFileSync(this.eventsFile, `${JSON.stringify(event)}\n`, 'utf8');
    }
    handleHttp(req, res) {
        if (req.url === '/health') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({
                status: 'ok',
                protocol: 'nostr-nip01',
                guardianEnabled: this.enforceSintetizeGuardian,
                events: this.events.size,
                rejectedCount: this.rejectedCount,
                activeConnections: this.wss?.clients.size ?? 0,
            }));
            return;
        }
        res.writeHead(404);
        res.end();
    }
    async handleWsMessage(ws, rawText) {
        let parsed;
        try {
            parsed = JSON.parse(rawText);
        }
        catch {
            sendJson(ws, ['NOTICE', 'invalid JSON']);
            return;
        }
        if (!Array.isArray(parsed) || typeof parsed[0] !== 'string') {
            sendJson(ws, ['NOTICE', 'invalid NIP-01 frame']);
            return;
        }
        const verb = parsed[0];
        if (verb === 'EVENT') {
            const candidate = parsed[1];
            const fallbackId = typeof candidate === 'object' && candidate !== null && 'id' in candidate
                ? String(candidate.id)
                : '';
            const nowMs = Date.now();
            const clientIp = this.clientIpByWs.get(ws) ?? 'unknown';
            const ipErr = this.checkIpRateLimit(clientIp, Buffer.byteLength(rawText, 'utf8'), nowMs);
            if (ipErr) {
                this.rejectedCount += 1;
                sendJson(ws, ['OK', fallbackId, false, ipErr]);
                return;
            }
            if (!isSignedNostrEvent(candidate) || !verifyEvent(candidate)) {
                this.rejectedCount += 1;
                sendJson(ws, ['OK', fallbackId, false, 'invalid signature or schema']);
                return;
            }
            const pubErr = this.checkPubRateLimit(candidate.pubkey, nowMs);
            if (pubErr) {
                this.rejectedCount += 1;
                sendJson(ws, ['OK', candidate.id, false, pubErr]);
                return;
            }
            const guardianErr = await this.validateSintetizeEvent(candidate, nowMs);
            if (guardianErr) {
                this.rejectedCount += 1;
                this.log(`REJECT kind=${candidate.kind} id=${candidate.id.slice(0, 12)} reason=${guardianErr}`);
                sendJson(ws, ['OK', candidate.id, false, guardianErr]);
                return;
            }
            const packetHash = getTag(candidate, 'h');
            const isNew = this.insertVerifiedEvent(candidate);
            if (isNew) {
                this.persistEvent(candidate);
                this.log(`EVENT kind=${candidate.kind} t=${getTag(candidate, 't')} u=${getTag(candidate, 'u')} h=${packetHash.slice(0, 12)}`);
                for (const subMap of this.subscriptions.values()) {
                    for (const sub of subMap.values()) {
                        if (matchFilters(sub.filters, candidate)) {
                            sendJson(sub.ws, ['EVENT', sub.subId, candidate]);
                        }
                    }
                }
            }
            sendJson(ws, ['OK', candidate.id, true, isNew ? '' : 'duplicate or superseded']);
            return;
        }
        if (verb === 'REQ' && typeof parsed[1] === 'string') {
            const subId = parsed[1];
            const filters = parsed
                .slice(2)
                .filter((f) => typeof f === 'object' && f !== null);
            const subMap = this.subscriptions.get(ws);
            if (!subMap) {
                return;
            }
            if (!subMap.has(subId) && subMap.size >= this.limits.maxSubscriptionsPerConn) {
                this.rejectedCount += 1;
                sendJson(ws, ['NOTICE', 'rate-limited: too many subscriptions']);
                return;
            }
            subMap.set(subId, { ws, subId, filters });
            const ordered = Array.from(this.events.values()).sort((a, b) => a.created_at - b.created_at);
            let delivered = 0;
            for (const evt of ordered) {
                if (matchFilters(filters, evt)) {
                    sendJson(ws, ['EVENT', subId, evt]);
                    delivered += 1;
                }
            }
            sendJson(ws, ['EOSE', subId]);
            this.log(`REQ sub=${subId} filters=${filters.length} replay=${delivered}`);
            return;
        }
        if (verb === 'CLOSE' && typeof parsed[1] === 'string') {
            this.subscriptions.get(ws)?.delete(parsed[1]);
        }
    }
}
//# sourceMappingURL=local-relay.js.map