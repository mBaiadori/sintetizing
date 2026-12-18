import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import { clearTimeout, setTimeout } from 'node:timers';
import { bytesToHex } from '@noble/hashes/utils';
import {
  buildAnchoredCommunityId,
  ConfigKind,
  createBodyBlock,
  createConfigKindBlock,
  createQuorumPctBlock,
  createScopeBlock,
  createTimestampBlock,
  createTitleBlock,
  DocType,
  generateEd25519Keypair,
  packDocument,
} from '@sintetizing/wire';
import { finalizeEvent, generateSecretKey } from 'nostr-tools';
import { WebSocket } from 'ws';
import {
  bytesToBase64,
  createPushAuthEvent,
  decodeAndVerifyNostrEvent,
  encodePacketToNostrEvent,
  SINTETIZE_DRAFT_NOSTR_KIND,
  SINTETIZE_NOSTR_KIND,
} from '../dist/index.js';
import { LocalNostrRelay } from '../dist/local-relay.js';

function sendAndAwaitOk(ws, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout awaiting OK')), 3000);
    const onMessage = (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (Array.isArray(msg) && msg[0] === 'OK' && msg[1] === event.id) {
        clearTimeout(timer);
        ws.off('message', onMessage);
        resolve({ accepted: msg[2], reason: msg[3] });
      }
    };
    ws.on('message', onMessage);
    ws.send(JSON.stringify(['EVENT', event]));
  });
}

function connectWs(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

test('Guardião do relay bloqueia kinds arbitrários, injeção cross-community, tag h ausente e spoofing de CF-Connecting-IP', async () => {
  const relay = new LocalNostrRelay({
    port: 0,
    host: '127.0.0.1',
    limits: { maxConnectionsPerIp: 2 },
  });
  const port = await relay.start();
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const kp = await generateEd25519Keypair();
    const commA = buildAnchoredCommunityId('Comunidade Alpha', bytesToHex(kp.publicKey), 'aa11');
    const commB = buildAnchoredCommunityId('Comunidade Beta', bytesToHex(kp.publicKey), 'bb22');
    const nowMs = Date.now();

    const genesisA = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: kp.publicKey,
        seq: 1,
        blocks: [
          createScopeBlock(commA),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createTitleBlock('Comunidade Alpha'),
          createBodyBlock('Estatuto'),
          createQuorumPctBlock(51),
          createTimestampBlock(nowMs),
        ],
      },
      kp.privateKey,
    );

    const ws1 = await connectWs(wsUrl, { 'CF-Connecting-IP': '203.0.113.1' });
    const ws2 = await connectWs(wsUrl, { 'CF-Connecting-IP': '203.0.113.2' });

    // 3ª conexão com CF-Connecting-IP forjado diferente ainda é bloqueada pelo IP real (127.0.0.1)
    const ws3CloseCode = await new Promise((resolve) => {
      const ws3 = new WebSocket(wsUrl, { headers: { 'CF-Connecting-IP': '203.0.113.3' } });
      ws3.once('close', (code) => resolve(code));
    });
    assert.equal(ws3CloseCode, 1008);

    const sk = generateSecretKey();
    const nowSec = Math.floor(nowMs / 1000);

    // 1. Kind Nostr arbitrário (kind 1) deve ser bloqueado
    const arbitraryEvt = finalizeEvent(
      { kind: 1, created_at: nowSec, tags: [['t', commA]], content: 'spam' },
      sk,
    );
    const resArbitrary = await sendAndAwaitOk(ws1, arbitraryEvt);
    assert.equal(resArbitrary.accepted, false);
    assert.match(resArbitrary.reason, /unsupported event kind/i);

    // 2. Pacote da comunidade A embrulhado com tag t = commB (cross-community) deve ser bloqueado
    const validEncoded = await encodePacketToNostrEvent(genesisA, commA, kp.privateKey);
    const crossCommEvt = finalizeEvent(
      {
        kind: SINTETIZE_NOSTR_KIND,
        created_at: nowSec,
        tags: [
          ['t', commB],
          ['h', validEncoded.docIdHex],
        ],
        content: bytesToBase64(genesisA),
      },
      sk,
    );
    const resCross = await sendAndAwaitOk(ws1, crossCommEvt);
    assert.equal(resCross.accepted, false);
    assert.match(resCross.reason, /SCOPE/i);
    assert.equal(await decodeAndVerifyNostrEvent(crossCommEvt), null);

    // 3. Tag h ausente deve ser bloqueada
    const missingHashEvt = finalizeEvent(
      {
        kind: SINTETIZE_NOSTR_KIND,
        created_at: nowSec,
        tags: [['t', commA]],
        content: bytesToBase64(genesisA),
      },
      sk,
    );
    const resMissingH = await sendAndAwaitOk(ws1, missingHashEvt);
    assert.equal(resMissingH.accepted, false);
    assert.match(resMissingH.reason, /h tag/i);

    // 4. Inconsistência kind <-> docType (CONFIG enviado como kind 30545 de CHAT_DRAFT) deve ser bloqueada
    const wrongKindEvt = finalizeEvent(
      {
        kind: SINTETIZE_DRAFT_NOSTR_KIND,
        created_at: nowSec,
        tags: [
          ['t', commA],
          ['h', validEncoded.docIdHex],
        ],
        content: bytesToBase64(genesisA),
      },
      sk,
    );
    const resWrongKind = await sendAndAwaitOk(ws1, wrongKindEvt);
    assert.equal(resWrongKind.accepted, false);
    assert.match(resWrongKind.reason, /docType/i);

    // 5. Evento legítimo é aceito
    const resValid = await sendAndAwaitOk(ws1, validEncoded.event);
    assert.equal(resValid.accepted, true);

    // 6. Push /subscriptions bloqueia não-participante com 403 e bloqueia replay do mesmo token com 401
    const outsider = await generateEd25519Keypair();
    const outsiderAuth = `Nostr ${Buffer.from(
      JSON.stringify(createPushAuthEvent(outsider.privateKey, commA, 'subscribe', nowMs)),
      'utf8',
    ).toString('base64')}`;
    const outsiderPushRes = await globalThis.fetch(`http://127.0.0.1:${port}/push/subscriptions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: outsiderAuth,
      },
      body: JSON.stringify({
        communityId: commA,
        deviceIdHash: 'dev-outsider',
        subscription: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/fake-token',
          keys: { p256dh: 'a'.repeat(32), auth: 'b'.repeat(20) },
        },
        preferences: {},
      }),
    });
    assert.equal(outsiderPushRes.status, 403);

    const memberAuth = `Nostr ${Buffer.from(
      JSON.stringify(createPushAuthEvent(kp.privateKey, commA, 'subscribe', nowMs)),
      'utf8',
    ).toString('base64')}`;
    const memberPushPayload = JSON.stringify({
      communityId: commA,
      deviceIdHash: 'dev-member',
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/real-token',
        keys: { p256dh: 'a'.repeat(32), auth: 'b'.repeat(20) },
      },
      preferences: {},
    });
    const memberPushRes = await globalThis.fetch(`http://127.0.0.1:${port}/push/subscriptions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: memberAuth },
      body: memberPushPayload,
    });
    assert.equal(memberPushRes.status, 200);

    // Replay imediato do mesmo header Authorization deve retornar 401
    const replayPushRes = await globalThis.fetch(`http://127.0.0.1:${port}/push/subscriptions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: memberAuth },
      body: memberPushPayload,
    });
    assert.equal(replayPushRes.status, 401);

    ws1.close();
    ws2.close();
  } finally {
    await relay.stop();
  }
});
