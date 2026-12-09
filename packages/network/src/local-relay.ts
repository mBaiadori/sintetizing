import { bytesToHex } from '@noble/hashes/utils';
import { computeProposalContentHashFromDocument } from '@sintetizing/domain';
import {
  type BinaryDocument,
  calculateDocId,
  decodeTLVBlocks,
  DocType,
  RELAY_INFRA_DEFAULTS,
  type RelayInfraLimits,
  unpackAndVerifyDocument,
  WIRE_CONSTANTS,
} from '@sintetizing/wire';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import http, { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { type Event, type Filter, matchFilters, validateEvent, verifyEvent } from 'nostr-tools';
import { WebSocket, WebSocketServer } from 'ws';
import {
  base64ToBytes,
  SINTETIZE_CHAT_NOSTR_KIND,
  SINTETIZE_DRAFT_NOSTR_KIND,
  SINTETIZE_NOSTR_KIND,
} from './nostr-codec.js';
import { SINTETIZE_PREFS_NOSTR_KIND } from './notification-prefs.js';
import { RelayPushService } from './push-service.js';

const SINTETIZE_GUARDED_KINDS = new Set<number>([
  SINTETIZE_NOSTR_KIND,
  SINTETIZE_CHAT_NOSTR_KIND,
  SINTETIZE_DRAFT_NOSTR_KIND,
]);

const RATE_WINDOW_MS = 60_000;

export interface LocalNostrRelayOptions {
  readonly port?: number;
  readonly host?: string;
  readonly dataDir?: string;
  readonly onLog?: (message: string) => void;
  readonly limits?: Partial<RelayInfraLimits>;
  readonly enforceSintetizeGuardian?: boolean;
  readonly allowedCommunities?: readonly string[];
}

interface ClientSubscription {
  readonly ws: WebSocket;
  readonly subId: string;
  readonly filters: Filter[];
}

interface IpRateWindow {
  windowStartMs: number;
  events: number;
  bytes: number;
}

interface PubRateWindow {
  windowStartMs: number;
  events: number;
}

function sendJson(ws: WebSocket, tuple: unknown[]): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(tuple));
  }
}

function isSignedNostrEvent(candidate: unknown): candidate is Event {
  if (!validateEvent(candidate)) {
    return false;
  }
  return (
    'id' in candidate &&
    typeof candidate.id === 'string' &&
    'sig' in candidate &&
    typeof candidate.sig === 'string'
  );
}

function findTagValue(event: Event, name: string): string | null {
  for (const t of event.tags) {
    if (t[0] === name && typeof t[1] === 'string') {
      return t[1];
    }
  }
  return null;
}

function getTag(event: Event, name: string): string {
  return findTagValue(event, name) ?? '-';
}

function extractProposalContentKey(event: Event): string | null {
  if (event.kind !== SINTETIZE_NOSTR_KIND) {
    return null;
  }
  const commTag = findTagValue(event, 't');
  if (!commTag) {
    return null;
  }
  try {
    const rawBytes = base64ToBytes(event.content);
    if (
      rawBytes.length < WIRE_CONSTANTS.HEADER_SIZE ||
      rawBytes.length > WIRE_CONSTANTS.MAX_PACKET_SIZE
    ) {
      return null;
    }
    if (rawBytes[1] !== DocType.PROPOSAL) {
      return null;
    }
    const view = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
    const doc: BinaryDocument = {
      version: rawBytes[0]!,
      docType: rawBytes[1]!,
      authorPub: rawBytes.slice(2, 34),
      seq: view.getUint32(34, false),
      signature: rawBytes.slice(38, 102),
      blocks: decodeTLVBlocks(rawBytes.slice(WIRE_CONSTANTS.HEADER_SIZE)),
    };
    const parsed = computeProposalContentHashFromDocument(doc);
    if (!parsed) {
      return null;
    }
    return `${commTag}:${parsed.scope}:${parsed.contentHashHex}`;
  } catch {
    return null;
  }
}

function extractClientIp(req: IncomingMessage): string {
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
  private readonly port: number;
  private readonly host: string | undefined;
  private readonly eventsFile: string | null;
  private readonly onLog: ((message: string) => void) | undefined;
  private readonly limits: RelayInfraLimits;
  private readonly enforceSintetizeGuardian: boolean;
  private readonly allowedCommunities: ReadonlySet<string> | null;

  private readonly events = new Map<string, Event>();
  private readonly seenPacketHashes = new Set<string>();
  private readonly seenProposalContentKeys = new Set<string>();
  private readonly subscriptions = new Map<WebSocket, Map<string, ClientSubscription>>();
  private readonly clientIpByWs = new Map<WebSocket, string>();
  private readonly connectionsByIp = new Map<string, number>();
  private readonly lastActivityByWs = new Map<WebSocket, number>();
  private readonly ipRateWindows = new Map<string, IpRateWindow>();
  private readonly pubRateWindows = new Map<string, PubRateWindow>();
  private server: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private readonly pushService: RelayPushService;
  private boundPort = 0;
  private rejectedCount = 0;

  constructor(options?: LocalNostrRelayOptions) {
    this.port = options?.port ?? 8080;
    this.host = options?.host;
    this.onLog = options?.onLog;
    this.limits = { ...RELAY_INFRA_DEFAULTS, ...(options?.limits ?? {}) };
    this.enforceSintetizeGuardian = options?.enforceSintetizeGuardian ?? true;
    this.allowedCommunities =
      options?.allowedCommunities && options.allowedCommunities.length > 0
        ? new Set(options.allowedCommunities)
        : null;
    this.pushService = new RelayPushService({
      dataDir: options?.dataDir,
      onLog: options?.onLog,
    });

    if (options?.dataDir) {
      if (!existsSync(options.dataDir)) {
        mkdirSync(options.dataDir, { recursive: true });
      }
      this.eventsFile = join(options.dataDir, 'nostr-events.jsonl');
      this.loadFromDisk();
    } else {
      this.eventsFile = null;
    }
  }

  public async start(): Promise<number> {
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
        this.log(
          `connection rejected (maxConnectionsPerIp=${this.limits.maxConnectionsPerIp}) ip=${clientIp}`,
        );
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

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      const onListen = () => {
        server.off('error', reject);
        resolve();
      };
      if (this.host) {
        server.listen(this.port, this.host, onListen);
      } else {
        server.listen(this.port, onListen);
      }
    });

    const address = server.address();
    this.boundPort = typeof address === 'object' && address ? address.port : this.port;
    this.server = server;
    this.wss = wss;
    return this.boundPort;
  }

  public async stop(): Promise<void> {
    this.pushService.stop();
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.wss) {
      for (const client of this.wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => {
        this.wss?.close(() => resolve());
      });
      this.wss = null;
    }
    if (this.server) {
      await new Promise<void>((resolve) => {
        this.server?.close(() => resolve());
      });
      this.server = null;
    }
    this.subscriptions.clear();
    this.clientIpByWs.clear();
    this.connectionsByIp.clear();
    this.lastActivityByWs.clear();
  }

  private cleanupSocket(ws: WebSocket): void {
    this.subscriptions.delete(ws);
    this.lastActivityByWs.delete(ws);
    const ip = this.clientIpByWs.get(ws);
    this.clientIpByWs.delete(ws);
    if (ip) {
      const next = (this.connectionsByIp.get(ip) ?? 1) - 1;
      if (next <= 0) {
        this.connectionsByIp.delete(ip);
      } else {
        this.connectionsByIp.set(ip, next);
      }
    }
  }

  private sweepIdleConnections(): void {
    if (!this.wss) {
      return;
    }
    const nowMs = Date.now();
    for (const ws of this.wss.clients) {
      const lastMs = this.lastActivityByWs.get(ws) ?? nowMs;
      if (nowMs - lastMs > this.limits.idleTimeoutMs) {
        ws.terminate();
        this.cleanupSocket(ws);
      } else if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }
  }

  private checkIpRateLimit(ip: string, byteLength: number, nowMs: number): string | null {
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

  private checkPubRateLimit(pubkey: string, nowMs: number): string | null {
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

  private async validateSintetizeEvent(candidate: Event, nowMs: number): Promise<string | null> {
    const maxCreatedAt = Math.floor(nowMs / 1000) + this.limits.maxFutureSkewSec;
    if (candidate.created_at > maxCreatedAt) {
      return 'invalid: created_at exceeds future clock skew';
    }

    if (this.allowedCommunities && candidate.kind !== SINTETIZE_PREFS_NOSTR_KIND) {
      const commTag = findTagValue(candidate, 't');
      if (!commTag || !this.allowedCommunities.has(commTag)) {
        return 'blocked: community not allowed on this relay';
      }
    }

    if (this.enforceSintetizeGuardian && SINTETIZE_GUARDED_KINDS.has(candidate.kind)) {
      let rawBytes: Uint8Array;
      try {
        rawBytes = base64ToBytes(candidate.content);
      } catch {
        return 'invalid: malformed base64 TLV payload';
      }
      if (rawBytes.length === 0 || rawBytes.length > WIRE_CONSTANTS.MAX_PACKET_SIZE) {
        return 'invalid: TLV payload out of size bounds';
      }
      let doc: BinaryDocument;
      try {
        doc = await unpackAndVerifyDocument(rawBytes);
      } catch (err) {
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
      if (doc.docType === DocType.PROPOSAL) {
        const commTag = findTagValue(candidate, 't');
        const parsed = computeProposalContentHashFromDocument(doc);
        if (commTag && parsed) {
          const contentKey = `${commTag}:${parsed.scope}:${parsed.contentHashHex}`;
          if (this.seenProposalContentKeys.has(contentKey)) {
            return 'duplicate: identical proposal content already exists in this subject';
          }
        }
      }
    }

    return null;
  }

  private log(msg: string): void {
    this.onLog?.(`[nostr-relay] ${msg}`);
  }

  private insertVerifiedEvent(candidate: Event): boolean {
    const packetHash = getTag(candidate, 'h');
    if (packetHash !== '-' && this.seenPacketHashes.has(packetHash)) {
      return false;
    }

    if (candidate.kind >= 30000 && candidate.kind < 40000) {
      const dTag = findTagValue(candidate, 'd');
      if (dTag !== null) {
        for (const [existingId, existing] of this.events.entries()) {
          if (
            existing.pubkey === candidate.pubkey &&
            existing.kind === candidate.kind &&
            findTagValue(existing, 'd') === dTag
          ) {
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
    const proposalKey = extractProposalContentKey(candidate);
    if (proposalKey !== null) {
      this.seenProposalContentKeys.add(proposalKey);
    }
    return true;
  }

  private loadFromDisk(): void {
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
        const parsed: unknown = JSON.parse(trimmed);
        if (isSignedNostrEvent(parsed) && verifyEvent(parsed)) {
          this.insertVerifiedEvent(parsed);
        }
      } catch {
        // ignora linha inválida em disco
      }
    }
  }

  private persistEvent(event: Event): void {
    if (!this.eventsFile) {
      return;
    }
    appendFileSync(this.eventsFile, `${JSON.stringify(event)}\n`, 'utf8');
  }

  private handleHttp(req: IncomingMessage, res: ServerResponse): void {
    if (req.url === '/health') {
      res.writeHead(200, {
        'content-type': 'application/json',
        'access-control-allow-origin': '*',
      });
      res.end(
        JSON.stringify({
          status: 'ok',
          protocol: 'nostr-nip01',
          guardianEnabled: this.enforceSintetizeGuardian,
          events: this.events.size,
          rejectedCount: this.rejectedCount,
          activeConnections: this.wss?.clients.size ?? 0,
        }),
      );
      return;
    }
    void this.pushService.handleHttpRequest(req, res).then((handled) => {
      if (!handled && !res.headersSent) {
        res.writeHead(404);
        res.end();
      }
    });
  }

  private async handleWsMessage(ws: WebSocket, rawText: string): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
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
      const fallbackId =
        typeof candidate === 'object' && candidate !== null && 'id' in candidate
          ? String((candidate as { id: unknown }).id)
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
        this.log(
          `REJECT kind=${candidate.kind} id=${candidate.id.slice(0, 12)} reason=${guardianErr}`,
        );
        sendJson(ws, ['OK', candidate.id, false, guardianErr]);
        return;
      }

      const packetHash = getTag(candidate, 'h');
      const isNew = this.insertVerifiedEvent(candidate);
      if (isNew) {
        this.persistEvent(candidate);
        void this.pushService.handleAcceptedRelayEvent(candidate);
        this.log(
          `EVENT kind=${candidate.kind} t=${getTag(candidate, 't')} u=${getTag(candidate, 'u')} h=${packetHash.slice(0, 12)}`,
        );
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
        .filter((f): f is Filter => typeof f === 'object' && f !== null);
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
