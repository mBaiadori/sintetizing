import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { bytesToHex } from '@noble/hashes/utils';
import {
  buildAnchoredCommunityId,
  calculateDocId,
  ConfigKind,
  createActiveCmntHashBlock,
  createActiveMembersTableBlock,
  createAdvancedParamBlock,
  createBodyBlock,
  createConfigKindBlock,
  createCosignaturesBlock,
  createCutoffHashBlock,
  createDeadlineBlock,
  createDeliberationModeBlock,
  createInviteProofBlock,
  createInvtEnabledBlock,
  createInvtOperationBlock,
  createInvtPickActionBlock,
  createInvtUnitsBlock,
  createPickTargetBlock,
  createQuorumPctBlock,
  createScopeBlock,
  createSignedInvite,
  createTimestampBlock,
  createTitleBlock,
  DeliberationMode,
  DocType,
  InvestmentOperation,
  InvestmentPickAction,
  packDocument,
  WIRE_CONSTANTS,
} from '@sintetizing/wire';
import {
  createDefaultNotificationPreferences,
  projectCommunityState,
  resolveCommunityPushPrefs,
  shouldDeliverAlert,
} from '../dist/index.js';

function makeKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });
  const pub = new Uint8Array(Buffer.from(pubJwk.x, 'base64url'));
  const priv = new Uint8Array(Buffer.from(privJwk.d, 'base64url'));
  return { priv, pub, pubHex: bytesToHex(pub) };
}

test('bloqueia sequestro de gênesis (.cmnt com timestamp anterior por chave externa)', async () => {
  const founder = makeKeyPair();
  const attacker = makeKeyPair();
  const communityId = buildAnchoredCommunityId('Associacao Bairro', founder.pubHex, '1a2b');
  const baseTs = 1_760_000_000_000;

  const realGenesis = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: founder.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createConfigKindBlock(ConfigKind.COMMUNITY),
        createTitleBlock('Associação Real'),
        createBodyBlock('Estatuto legítimo'),
        createQuorumPctBlock(51),
        createTimestampBlock(baseTs),
      ],
    },
    founder.priv,
  );

  const hijackedGenesis = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: attacker.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createConfigKindBlock(ConfigKind.COMMUNITY),
        createTitleBlock('Associação Sequestrada'),
        createBodyBlock('Estatuto falso'),
        createQuorumPctBlock(1),
        createTimestampBlock(1), // timestamp mínimo tentando roubar gênesis
      ],
    },
    attacker.priv,
  );

  const projected = await projectCommunityState(
    [hijackedGenesis, realGenesis],
    communityId,
    baseTs + 10_000,
  );
  assert.equal(projected.activeConfig?.title, 'Associação Real');
  assert.equal(projected.activeConfig?.authorPubHex, founder.pubHex);
  assert.equal(projected.members.length, 1);
  assert.equal(projected.members[0]?.pubHex, founder.pubHex);
});

test('bloqueia criação de conteúdo por não-membros, sobrescrita de assunto e bypass de COSIGNATURES em snapshot', async () => {
  const founder = makeKeyPair();
  const outsider = makeKeyPair();
  const communityId = buildAnchoredCommunityId('Coop Segura', founder.pubHex, 'c001');
  const baseTs = 1_760_000_000_000;

  const genesis = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: founder.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createConfigKindBlock(ConfigKind.COMMUNITY),
        createTitleBlock('Cooperativa Segura'),
        createBodyBlock('Regras'),
        createQuorumPctBlock(51),
        createTimestampBlock(baseTs),
      ],
    },
    founder.priv,
  );
  const genesisId = calculateDocId(genesis);

  const subjectScope = `${communityId}/orcamento-anual`;
  const realSubject = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: founder.pub,
      seq: 2,
      blocks: [
        createScopeBlock(subjectScope),
        createConfigKindBlock(ConfigKind.SUBJECT),
        createTitleBlock('Orçamento Anual'),
        createDeliberationModeBlock(DeliberationMode.QUORUM),
        createDeadlineBlock(Math.floor((baseTs + 86_400_000 * 7) / 1000)),
        createTimestampBlock(baseTs + 1000),
      ],
    },
    founder.priv,
  );

  // Tentativa de sobrescrita do mesmo assunto (inclusive pelo fundador ou membro posterior)
  const hijackSubject = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: founder.pub,
      seq: 3,
      blocks: [
        createScopeBlock(subjectScope),
        createConfigKindBlock(ConfigKind.SUBJECT),
        createTitleBlock('Orçamento Alterado'),
        createDeliberationModeBlock(DeliberationMode.OPEN),
        createDeadlineBlock(Math.floor((baseTs + 2000) / 1000)),
        createTimestampBlock(baseTs + 2000),
      ],
    },
    founder.priv,
  );

  // Não-membro tenta injetar assunto, proposta e snapshot com COSIGNATURES falsas
  const spamSubject = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: outsider.pub,
      seq: 1,
      blocks: [
        createScopeBlock(`${communityId}/spam-externo`),
        createConfigKindBlock(ConfigKind.SUBJECT),
        createTitleBlock('Spam de Externo'),
        createTimestampBlock(baseTs + 3000),
      ],
    },
    outsider.priv,
  );

  const spamProposal = await packDocument(
    {
      docType: DocType.PROPOSAL,
      authorPub: outsider.pub,
      seq: 1,
      blocks: [
        createScopeBlock(subjectScope),
        createTitleBlock('Proposta de Invasor'),
        createBodyBlock('Spam'),
        createTimestampBlock(baseTs + 4000),
      ],
    },
    outsider.priv,
  );

  // Mesmo um membro com COSIGNATURES falsas (bytes aleatórios sem COMMUNITY_PICK) não pode aprovar snapshot
  const fakeCosigs = Array.from({ length: 5 }, (_, idx) => ({
    pubKey: new Uint8Array(32).fill(idx + 1),
    signature: new Uint8Array(64).fill(idx + 2),
  }));
  const forgedSnap = await packDocument(
    {
      docType: DocType.SNAPSHOT,
      authorPub: founder.pub,
      seq: 4,
      blocks: [
        createScopeBlock(communityId),
        createCutoffHashBlock(genesisId),
        createActiveCmntHashBlock(genesisId),
        createActiveMembersTableBlock([{ pubKey: founder.pub, lastActivityMs: baseTs }]),
        createCosignaturesBlock(fakeCosigs),
        createTimestampBlock(baseTs + 86_400_000 * 35),
      ],
    },
    founder.priv,
  );

  // Proposta futura fora do clock skew (ano 2099) deve ser ignorada
  const futureProp = await packDocument(
    {
      docType: DocType.PROPOSAL,
      authorPub: founder.pub,
      seq: 1,
      blocks: [
        createScopeBlock(subjectScope),
        createTitleBlock('Proposta do Futuro 2099'),
        createBodyBlock('Data forjada'),
        createTimestampBlock(4_070_908_800_000),
      ],
    },
    founder.priv,
  );

  const oversizedJunk = new Uint8Array(WIRE_CONSTANTS.MAX_PACKET_SIZE + 10);

  const projected = await projectCommunityState(
    [
      genesis,
      realSubject,
      hijackSubject,
      spamSubject,
      spamProposal,
      forgedSnap,
      futureProp,
      oversizedJunk,
    ],
    communityId,
    baseTs + 86_400_000 * 36,
  );

  assert.equal(projected.subjects.length, 1);
  assert.equal(projected.subjects[0]?.title, 'Orçamento Anual');
  assert.equal(projected.subjects[0]?.deliberationMode, 'QUORUM');
  assert.equal(projected.proposals.length, 0);
  assert.equal(projected.snapshots.length, 1);
  assert.equal(projected.snapshots[0]?.status, 'PENDING');
  assert.equal(projected.rejectedPacketCount, 1);
});

test('aplica cota maxInvtPerEpoch, preserva voto válido em .invt expirado e bloqueia replay de MEMB_LEAVE', async () => {
  const founder = makeKeyPair();
  const alice = makeKeyPair();
  const communityId = buildAnchoredCommunityId('Fundo Comunitario', founder.pubHex, 'f001');
  const baseTs = 1_760_000_000_000;

  const genesis = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: founder.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createConfigKindBlock(ConfigKind.COMMUNITY),
        createTitleBlock('Fundo Comunitário'),
        createBodyBlock('Regras'),
        createQuorumPctBlock(60),
        createInvtEnabledBlock(true),
        createAdvancedParamBlock('maxInvtPerEpoch', 1),
        createTimestampBlock(baseTs),
      ],
    },
    founder.priv,
  );

  // Alice entra, sai (seq 2) e reentra (seq 3). Um replay antigo não deve tirá-la depois de seq 3.
  const inv1 = await createSignedInvite({
    communityId,
    inviterPub: founder.pub,
    inviterPrivateKey: founder.priv,
    issuedAtMs: baseTs + 1000,
    expiresAtMs: baseTs + 100_000,
    nonce: 1,
  });
  const aliceJoin1 = await packDocument(
    {
      docType: DocType.MEMB_JOIN,
      authorPub: alice.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createInviteProofBlock(inv1),
        createTimestampBlock(baseTs + 2000),
      ],
    },
    alice.priv,
  );
  const aliceLeave1 = await packDocument(
    {
      docType: DocType.MEMB_LEAVE,
      authorPub: alice.pub,
      seq: 2,
      blocks: [createScopeBlock(communityId), createTimestampBlock(baseTs + 3000)],
    },
    alice.priv,
  );
  const aliceLeaveReplay = await packDocument(
    {
      docType: DocType.MEMB_LEAVE,
      authorPub: alice.pub,
      seq: 2,
      blocks: [createScopeBlock(communityId), createTimestampBlock(baseTs + 10_000)],
    },
    alice.priv,
  );
  const inv2 = await createSignedInvite({
    communityId,
    inviterPub: founder.pub,
    inviterPrivateKey: founder.priv,
    issuedAtMs: baseTs + 4000,
    expiresAtMs: baseTs + 100_000,
    nonce: 2,
  });
  const aliceRejoin = await packDocument(
    {
      docType: DocType.MEMB_JOIN,
      authorPub: alice.pub,
      seq: 3,
      blocks: [
        createScopeBlock(communityId),
        createInviteProofBlock(inv2),
        createTimestampBlock(baseTs + 5000),
      ],
    },
    alice.priv,
  );

  // Fundador tenta criar 2 pedidos .invt na mesma época com maxInvtPerEpoch=1 (apenas 1º entra)
  const deadlineSec = Math.floor((baseTs + 20_000) / 1000);
  const invt1 = await packDocument(
    {
      docType: DocType.INVESTMENT,
      authorPub: founder.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createTitleBlock('Aporte Solar 1'),
        createInvtOperationBlock(InvestmentOperation.CONTRIBUTION),
        createInvtUnitsBlock(100),
        createDeadlineBlock(deadlineSec),
        createTimestampBlock(baseTs + 6000),
      ],
    },
    founder.priv,
  );
  const invt1Id = calculateDocId(invt1);

  const invt2OverQuota = await packDocument(
    {
      docType: DocType.INVESTMENT,
      authorPub: founder.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createTitleBlock('Aporte Solar 2 Excedente'),
        createInvtOperationBlock(InvestmentOperation.CONTRIBUTION),
        createInvtUnitsBlock(50),
        createTimestampBlock(baseTs + 7000),
      ],
    },
    founder.priv,
  );

  // Fundador apoia invt1 antes do prazo, mas envia WITHDRAW após o prazo (não deve apagar voto no prazo)
  const pickSupport = await packDocument(
    {
      docType: DocType.INVESTMENT_PICK,
      authorPub: founder.pub,
      seq: 2,
      blocks: [
        createScopeBlock(communityId),
        createPickTargetBlock(invt1Id),
        createInvtPickActionBlock(InvestmentPickAction.SUPPORT),
        createTimestampBlock(baseTs + 8000),
      ],
    },
    founder.priv,
  );
  const pickWithdrawAfterDeadline = await packDocument(
    {
      docType: DocType.INVESTMENT_PICK,
      authorPub: founder.pub,
      seq: 3,
      blocks: [
        createScopeBlock(communityId),
        createPickTargetBlock(invt1Id),
        createInvtPickActionBlock(InvestmentPickAction.WITHDRAW),
        createTimestampBlock(baseTs + 25_000),
      ],
    },
    founder.priv,
  );

  const projected = await projectCommunityState(
    [
      genesis,
      aliceJoin1,
      aliceLeave1,
      aliceLeaveReplay,
      aliceRejoin,
      invt1,
      invt2OverQuota,
      pickSupport,
      pickWithdrawAfterDeadline,
    ],
    communityId,
    baseTs + 30_000,
  );

  const aliceMember = projected.members.find((m) => m.pubHex === alice.pubHex);
  assert.equal(aliceMember?.status, 'ACTIVE');
  assert.equal(projected.investmentLedger.investments.length, 1);
  assert.equal(projected.investmentLedger.investments[0]?.status, 'EXPIRED');
  assert.equal(projected.investmentLedger.investments[0]?.pickCount, 1);
});

test('shouldDeliverAlert entrega alertas urgentes mesmo em modo diário ou quietHours', () => {
  const nowMs = Date.now();
  const prefs = resolveCommunityPushPrefs(
    {
      ...createDefaultNotificationPreferences(nowMs),
      frequency: 'daily',
      quietHours: { enabled: true, startHour: 0, endHour: 23, timezoneOffsetMin: 0 },
    },
    'comm-test',
  );
  assert.equal(shouldDeliverAlert(prefs, 'deadlines', true, true, nowMs), 'send_now');
  assert.equal(shouldDeliverAlert(prefs, 'newSubjects', false, true, nowMs), 'queue_digest');
});
