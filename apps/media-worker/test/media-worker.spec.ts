import * as ed25519 from '@noble/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { webcrypto } from 'node:crypto';
import { finalizeEvent, generateSecretKey } from 'nostr-tools';
import { describe, expect, it } from 'vitest';
import {
  buildAnchoredCommunityId,
  ConfigKind,
  createConfigKindBlock,
  createFieldMediaBlock,
  createMediaOrphanDaysBlock,
  createQuorumPctBlock,
  createScopeBlock,
  createTimestampBlock,
  createTitleBlock,
  DocType,
  packDocument,
} from '@sintetizing/wire';
import {
  BLOSSOM_AUTH_KIND,
  computeSha256Hex,
  handleMediaRequest,
  type MediaWorkerEnv,
  type R2Bucket,
  type R2ListOptions,
  type R2Object,
  type R2ObjectBody,
  type R2Objects,
  type R2PutOptions,
  runOrphanGc,
} from '../src/index.js';

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
}

interface StoredEntry {
  readonly bytes: Uint8Array;
  readonly options?: R2PutOptions | undefined;
}

class MemoryR2Bucket implements R2Bucket {
  readonly store = new Map<string, StoredEntry>();

  async head(key: string): Promise<R2Object | null> {
    const entry = this.store.get(key);
    if (!entry) {
      return null;
    }
    return {
      key,
      size: entry.bytes.length,
      etag: `"${key}"`,
      ...(entry.options?.httpMetadata ? { httpMetadata: entry.options.httpMetadata } : {}),
      ...(entry.options?.customMetadata ? { customMetadata: entry.options.customMetadata } : {}),
    };
  }

  async get(key: string): Promise<R2ObjectBody | null> {
    const entry = this.store.get(key);
    if (!entry) {
      return null;
    }
    const copy = new Uint8Array(entry.bytes);
    return {
      key,
      size: copy.length,
      etag: `"${key}"`,
      ...(entry.options?.httpMetadata ? { httpMetadata: entry.options.httpMetadata } : {}),
      ...(entry.options?.customMetadata ? { customMetadata: entry.options.customMetadata } : {}),
      body: null,
      async arrayBuffer(): Promise<ArrayBuffer> {
        return copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength);
      },
      async text(): Promise<string> {
        return new TextDecoder().decode(copy);
      },
    };
  }

  async put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: R2PutOptions,
  ): Promise<R2Object> {
    const bytes =
      typeof value === 'string'
        ? new TextEncoder().encode(value)
        : value instanceof Uint8Array
          ? new Uint8Array(value)
          : new Uint8Array(value);
    this.store.set(key, { bytes, options });
    return {
      key,
      size: bytes.length,
      etag: `"${key}"`,
      ...(options?.httpMetadata ? { httpMetadata: options.httpMetadata } : {}),
      ...(options?.customMetadata ? { customMetadata: options.customMetadata } : {}),
    };
  }

  async delete(keys: string | readonly string[]): Promise<void> {
    const list = typeof keys === 'string' ? [keys] : keys;
    for (const k of list) {
      this.store.delete(k);
    }
  }

  async list(options?: R2ListOptions): Promise<R2Objects> {
    const prefix = options?.prefix ?? '';
    const objects: R2Object[] = [];
    for (const [key, entry] of this.store.entries()) {
      if (key.startsWith(prefix)) {
        objects.push({
          key,
          size: entry.bytes.length,
          etag: `"${key}"`,
          ...(entry.options?.httpMetadata ? { httpMetadata: entry.options.httpMetadata } : {}),
          ...(entry.options?.customMetadata
            ? { customMetadata: entry.options.customMetadata }
            : {}),
        });
      }
    }
    return { objects, truncated: false };
  }
}

function makeFakeWebp(payloadBytes = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, payloadBytes));
  // "RIFF" .... "WEBP"
  bytes[0] = 0x52;
  bytes[1] = 0x49;
  bytes[2] = 0x46;
  bytes[3] = 0x46;
  bytes[8] = 0x57;
  bytes[9] = 0x45;
  bytes[10] = 0x42;
  bytes[11] = 0x50;
  bytes[12] = 0x56;
  return bytes;
}

function makeFakePdf(text = '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n'): Uint8Array {
  return new TextEncoder().encode(text);
}

function makeFakeZipWithEntries(names: readonly string[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (const name of names) {
    const nameBytes = enc.encode(name);
    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    header[0] = 0x50;
    header[1] = 0x4b;
    header[2] = 0x03;
    header[3] = 0x04;
    view.setUint16(26, nameBytes.length, true);
    header.set(nameBytes, 30);
    chunks.push(header);
    total += header.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function makePinAuthHeader(
  sk: Uint8Array,
  docIdHex: string,
  communityId: string,
  nowMs: number,
  expiresInSec = 120,
): string {
  const nowSec = Math.floor(nowMs / 1000);
  const event = finalizeEvent(
    {
      kind: BLOSSOM_AUTH_KIND,
      created_at: nowSec,
      tags: [
        ['t', 'pin'],
        ['x', docIdHex],
        ['c', communityId],
        ['expiration', String(nowSec + expiresInSec)],
      ],
      content: 'pin',
    },
    sk,
  );
  return `Nostr ${Buffer.from(JSON.stringify(event), 'utf8').toString('base64')}`;
}

function makeUploadAuthHeader(
  sk: Uint8Array,
  sha256: string,
  communityId: string,
  nowMs: number,
  expiresInSec = 120,
): string {
  const nowSec = Math.floor(nowMs / 1000);
  const event = finalizeEvent(
    {
      kind: BLOSSOM_AUTH_KIND,
      created_at: nowSec,
      tags: [
        ['t', 'upload'],
        ['x', sha256],
        ['c', communityId],
        ['expiration', String(nowSec + expiresInSec)],
      ],
      content: 'Sintetize media upload',
    },
    sk,
  );
  return `Nostr ${btoa(JSON.stringify(event))}`;
}

describe('Sintetize Media Worker (R2 + Blossom + Pinning + GC)', () => {
  it('aceita WebP/PDF válidos, deduplica upload repetido e serve com cache imutável', async () => {
    const bucket = new MemoryR2Bucket();
    const env: MediaWorkerEnv = {
      MEDIA_BUCKET: bucket,
      ADMIN_TOKEN: 'secret-admin-token',
    };
    const sk = generateSecretKey();
    const nowMs = 1_760_000_000_000;
    const webp = makeFakeWebp(128);
    const sha = computeSha256Hex(webp);

    const res1 = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, sha, 'bairro-sul', nowMs),
        },
        body: new Uint8Array(webp),
      }),
      env,
      nowMs,
    );
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as {
      sha256: string;
      deduplicated: boolean;
      mimeType: string;
    };
    expect(body1.sha256).toBe(sha);
    expect(body1.deduplicated).toBe(false);
    expect(body1.mimeType).toBe('image/webp');

    // Reupload do mesmo hash retorna 200 idempotente sem sobrescrever
    const res2 = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, sha, 'bairro-sul', nowMs),
        },
        body: new Uint8Array(webp),
      }),
      env,
      nowMs,
    );
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as { deduplicated: boolean };
    expect(body2.deduplicated).toBe(true);

    // HEAD e GET funcionam com Cache-Control imutável
    const headRes = await handleMediaRequest(
      new Request(`https://media.sintetize.local/${sha}.webp`, { method: 'HEAD' }),
      env,
      nowMs,
    );
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get('Cache-Control')).toContain('immutable');

    const getRes = await handleMediaRequest(
      new Request(`https://media.sintetize.local/${sha}`, { method: 'GET' }),
      env,
      nowMs,
    );
    expect(getRes.status).toBe(200);
    expect(new Uint8Array(await getRes.arrayBuffer())).toEqual(webp);
  });

  it('rejeita magic bytes inválidos, payload acima do teto, token expirado e DELETE de cliente', async () => {
    const bucket = new MemoryR2Bucket();
    const env: MediaWorkerEnv = { MEDIA_BUCKET: bucket };
    const sk = generateSecretKey();
    const nowMs = 1_760_000_000_000;

    // 1. Magic bytes inválidos (ex: script disfarçado)
    const evilBytes = new TextEncoder().encode('<script>alert(1)</script>');
    const evilSha = computeSha256Hex(evilBytes);
    const badMimeRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, evilSha, 'comm-1', nowMs),
          'Content-Type': 'image/webp',
        },
        body: new Uint8Array(evilBytes),
      }),
      env,
      nowMs,
    );
    expect(badMimeRes.status).toBe(415);

    // 2. WebP acima de 500 KB (512_000)
    const oversizedWebp = makeFakeWebp(512_001);
    const oversizedSha = computeSha256Hex(oversizedWebp);
    const oversizedRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, oversizedSha, 'comm-1', nowMs),
        },
        body: new Uint8Array(oversizedWebp),
      }),
      env,
      nowMs,
    );
    expect(oversizedRes.status).toBe(413);

    // 3. Token expirado
    const pdf = makeFakePdf();
    const pdfSha = computeSha256Hex(pdf);
    const expiredRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, pdfSha, 'comm-1', nowMs, -10),
        },
        body: new Uint8Array(pdf),
      }),
      env,
      nowMs,
    );
    expect(expiredRes.status).toBe(401);

    // 4. DELETE direto de cliente sempre bloqueado (405)
    const delRes = await handleMediaRequest(
      new Request(`https://media.sintetize.local/${pdfSha}`, { method: 'DELETE' }),
      env,
      nowMs,
    );
    expect(delRes.status).toBe(405);

    // 5. Aceita .md e .xlsx, mas rejeita ZIP genérico e text/html
    const mdBytes = new TextEncoder().encode('# Ata de Reunião\n- Item 1\n');
    const mdSha = computeSha256Hex(mdBytes);
    const mdRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, mdSha, 'comm-1', nowMs),
          'Content-Type': 'text/markdown',
        },
        body: new Uint8Array(mdBytes),
      }),
      env,
      nowMs,
    );
    expect(mdRes.status).toBe(201);

    const xlsxBytes = makeFakeZipWithEntries(['[Content_Types].xml', 'xl/workbook.xml']);
    const xlsxSha = computeSha256Hex(xlsxBytes);
    const xlsxRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, xlsxSha, 'comm-1', nowMs),
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
        body: new Uint8Array(xlsxBytes),
      }),
      env,
      nowMs,
    );
    expect(xlsxRes.status).toBe(201);

    // ZIP malicioso (ex: .jar disfarçado de .xlsx) deve ser rejeitado com 415
    const disguisedJarBytes = makeFakeZipWithEntries(['META-INF/MANIFEST.MF', 'Evil.class']);
    const disguisedJarSha = computeSha256Hex(disguisedJarBytes);
    const disguisedJarRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, disguisedJarSha, 'comm-1', nowMs),
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
        body: new Uint8Array(disguisedJarBytes),
      }),
      env,
      nowMs,
    );
    expect(disguisedJarRes.status).toBe(415);

    const zipRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, xlsxSha, 'comm-1', nowMs),
          'Content-Type': 'application/zip',
        },
        body: new Uint8Array(xlsxBytes),
      }),
      env,
      nowMs,
    );
    expect(zipRes.status).toBe(415);

    const htmlBytes = new TextEncoder().encode('<html><body>xss</body></html>');
    const htmlSha = computeSha256Hex(htmlBytes);
    const htmlRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, htmlSha, 'comm-1', nowMs),
          'Content-Type': 'text/html',
        },
        body: new Uint8Array(htmlBytes),
      }),
      env,
      nowMs,
    );
    expect(htmlRes.status).toBe(415);

    // 6. Aceita PNG até 2 MB, JSON válido, .bib, .ris e CSV > 1 MB, rejeitando JSON malformado
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const pngSha = computeSha256Hex(pngBytes);
    const pngRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: { Authorization: makeUploadAuthHeader(sk, pngSha, 'comm-1', nowMs) },
        body: new Uint8Array(pngBytes),
      }),
      env,
      nowMs,
    );
    expect(pngRes.status).toBe(201);

    const jsonBytes = new TextEncoder().encode('{"experiment":"alpha","accuracy":0.9437}');
    const jsonSha = computeSha256Hex(jsonBytes);
    const jsonRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, jsonSha, 'comm-1', nowMs),
          'Content-Type': 'application/json',
        },
        body: new Uint8Array(jsonBytes),
      }),
      env,
      nowMs,
    );
    expect(jsonRes.status).toBe(201);

    const badJsonBytes = new TextEncoder().encode('{invalid json');
    const badJsonSha = computeSha256Hex(badJsonBytes);
    const badJsonRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, badJsonSha, 'comm-1', nowMs),
          'Content-Type': 'application/json',
        },
        body: new Uint8Array(badJsonBytes),
      }),
      env,
      nowMs,
    );
    expect(badJsonRes.status).toBe(415);

    const bibBytes = new TextEncoder().encode('@article{silva2026, title={Estudo}}');
    const bibSha = computeSha256Hex(bibBytes);
    const bibRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, bibSha, 'comm-1', nowMs),
          'Content-Type': 'application/x-bibtex',
        },
        body: new Uint8Array(bibBytes),
      }),
      env,
      nowMs,
    );
    expect(bibRes.status).toBe(201);

    const largeCsvBytes = new Uint8Array(1_500_000).fill(0x61); // 1.5 MB de texto ASCII válido
    const largeCsvSha = computeSha256Hex(largeCsvBytes);
    const largeCsvRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: {
          Authorization: makeUploadAuthHeader(sk, largeCsvSha, 'comm-1', nowMs),
          'Content-Type': 'text/csv',
        },
        body: new Uint8Array(largeCsvBytes),
      }),
      env,
      nowMs,
    );
    expect(largeCsvRes.status).toBe(201);
  });

  it('fixa arquivos citados em .stze (.pin), expira órfãos respeitando min(.cmnt, teto) e suporta takedown', async () => {
    const bucket = new MemoryR2Bucket();
    const env: MediaWorkerEnv = {
      MEDIA_BUCKET: bucket,
      DEFAULT_ORPHAN_DAYS: '15',
      SERVER_MAX_ORPHAN_DAYS: '30',
      ADMIN_TOKEN: 'top-secret-token',
    };
    const sk = generateSecretKey();
    const attackerSk = generateSecretKey();
    const nowMs = 1_760_000_000_000;
    const priv = ed25519.utils.randomPrivateKey();
    const pub = await ed25519.getPublicKeyAsync(priv);
    const attackerPriv = ed25519.utils.randomPrivateKey();
    const attackerPub = await ed25519.getPublicKeyAsync(attackerPriv);
    const commGc = buildAnchoredCommunityId('comm-gc', bytesToHex(pub));

    // Sobe 2 arquivos: um será fixado por proposta .stze e o outro ficará órfão
    const pinnedWebp = makeFakeWebp(200);
    const pinnedSha = computeSha256Hex(pinnedWebp);
    const orphanPdf = makeFakePdf('%PDF-1.7\norphan\n');
    const orphanSha = computeSha256Hex(orphanPdf);

    await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: { Authorization: makeUploadAuthHeader(sk, pinnedSha, commGc, nowMs) },
        body: new Uint8Array(pinnedWebp),
      }),
      env,
      nowMs,
    );
    await handleMediaRequest(
      new Request('https://media.sintetize.local/upload', {
        method: 'PUT',
        headers: { Authorization: makeUploadAuthHeader(sk, orphanSha, commGc, nowMs) },
        body: new Uint8Array(orphanPdf),
      }),
      env,
      nowMs,
    );

    // PDF deve ser servido sempre como attachment (isolamento de execução)
    const pdfGetRes = await handleMediaRequest(
      new Request(`https://media.sintetize.local/${orphanSha}`, { method: 'GET' }),
      env,
      nowMs,
    );
    expect(pdfGetRes.status).toBe(200);
    expect(pdfGetRes.headers.get('Content-Disposition')).toBe('attachment');

    // Publica .cmnt ancorado configurando MEDIA_ORPHAN_DAYS = 5 dias
    const cmntBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: pub,
        seq: 1,
        blocks: [
          createScopeBlock(commGc),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createTitleBlock('Comunidade GC'),
          createQuorumPctBlock(51),
          createMediaOrphanDaysBlock(5),
          createTimestampBlock(nowMs),
        ],
      },
      priv,
    );
    const cmntDocId = computeSha256Hex(cmntBytes);

    // POST /pin sem Authorization deve ser rejeitado com 401
    const anonPinRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/pin', {
        method: 'POST',
        body: new Uint8Array(cmntBytes),
      }),
      env,
      nowMs + 1000,
    );
    expect(anonPinRes.status).toBe(401);

    // Atacante não-fundador não pode alterar política de retenção da comunidade
    const forgedCmnt = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: attackerPub,
        seq: 1,
        blocks: [
          createScopeBlock(commGc),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createTitleBlock('Política Falsa'),
          createQuorumPctBlock(51),
          createMediaOrphanDaysBlock(1),
          createTimestampBlock(nowMs + 500),
        ],
      },
      attackerPriv,
    );
    const forgedCmntRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/pin', {
        method: 'POST',
        headers: {
          Authorization: makePinAuthHeader(
            attackerSk,
            computeSha256Hex(forgedCmnt),
            commGc,
            nowMs + 500,
          ),
        },
        body: new Uint8Array(forgedCmnt),
      }),
      env,
      nowMs + 500,
    );
    expect(forgedCmntRes.status).toBe(200);
    expect(
      ((await forgedCmntRes.json()) as { updatedPolicyDays: number | null }).updatedPolicyDays,
    ).toBeNull();

    const cmntPinRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/pin', {
        method: 'POST',
        headers: {
          Authorization: makePinAuthHeader(sk, cmntDocId, commGc, nowMs + 1000),
        },
        body: new Uint8Array(cmntBytes),
      }),
      env,
      nowMs + 1000,
    );
    expect(cmntPinRes.status).toBe(200);
    expect(
      ((await cmntPinRes.json()) as { updatedPolicyDays: number | null }).updatedPolicyDays,
    ).toBe(5);

    // Publica proposta .stze citando apenas pinnedSha
    const propBytes = await packDocument(
      {
        docType: DocType.PROPOSAL,
        authorPub: pub,
        seq: 1,
        blocks: [
          createScopeBlock(`${commGc}/reforma`),
          createTitleBlock('Reforma com foto'),
          createFieldMediaBlock({
            fieldId: 'foto-1',
            label: 'Fachada',
            sha256: pinnedSha,
            mimeType: 'image/webp',
            sizeBytes: pinnedWebp.length,
          }),
          createTimestampBlock(nowMs + 2000),
        ],
      },
      priv,
    );
    const propDocId = computeSha256Hex(propBytes);
    const pinRes = await handleMediaRequest(
      new Request('https://media.sintetize.local/pin', {
        method: 'POST',
        headers: {
          Authorization: makePinAuthHeader(sk, propDocId, commGc, nowMs + 2000),
        },
        body: new Uint8Array(propBytes),
      }),
      env,
      nowMs + 2000,
    );
    expect(pinRes.status).toBe(200);
    expect(((await pinRes.json()) as { pinnedHashes: string[] }).pinnedHashes).toEqual([pinnedSha]);

    // Em +3 dias: nada expira ainda
    const gcDay3 = await runOrphanGc(env, nowMs + 3 * 86_400_000);
    expect(gcDay3.deletedExpired).toBe(0);

    // Em +6 dias: orphanPdf expira (5 dias no .cmnt), pinnedWebp permanece intacto
    const gcDay6 = await runOrphanGc(env, nowMs + 6 * 86_400_000);
    expect(gcDay6.deletedExpired).toBe(1);
    expect(await bucket.head(`blobs/${orphanSha}`)).toBeNull();
    expect(await bucket.head(`blobs/${pinnedSha}`)).not.toBeNull();

    // Takedown administrativo remove e bloqueia reupload
    const badTokenRes = await handleMediaRequest(
      new Request(`https://media.sintetize.local/admin/takedown/${pinnedSha}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer wrong' },
      }),
      env,
      nowMs + 7 * 86_400_000,
    );
    expect(badTokenRes.status).toBe(403);

    const takedownRes = await handleMediaRequest(
      new Request(`https://media.sintetize.local/admin/takedown/${pinnedSha}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer top-secret-token' },
      }),
      env,
      nowMs + 7 * 86_400_000,
    );
    expect(takedownRes.status).toBe(200);

    const goneRes = await handleMediaRequest(
      new Request(`https://media.sintetize.local/${pinnedSha}`, { method: 'GET' }),
      env,
      nowMs + 7 * 86_400_000,
    );
    expect(goneRes.status).toBe(410);
  });
});
