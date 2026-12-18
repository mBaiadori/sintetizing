import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import {
  buildAnchoredCommunityId,
  calculateDocId,
  ConfigKind,
  createBodyBlock,
  createCategoryHashBlock,
  createConfigKindBlock,
  createInviteProofBlock,
  createOrgActionBlock,
  createParentHashBlock,
  createPickTargetBlock,
  createQuorumPctBlock,
  createScopeBlock,
  createSignedInvite,
  createSubjectHashBlock,
  createTimestampBlock,
  createTitleBlock,
  DocType,
  OrgAction,
  packDocument,
} from '@sintetizing/wire';
import { projectCommunityState } from '../dist/index.js';

function makeKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });
  const pub = new Uint8Array(Buffer.from(pubJwk.x, 'base64url'));
  const priv = new Uint8Array(Buffer.from(privJwk.d, 'base64url'));
  return { priv, pub, pubHex: bytesToHex(pub) };
}

async function createJoinedCommunity() {
  const baseTs = 1_760_000_000_000;
  const founder = await makeKeyPair();
  const alice = await makeKeyPair();
  const bob = await makeKeyPair();
  const communityId = buildAnchoredCommunityId('univ-demo', founder.pubHex);

  const cmnt = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: founder.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createConfigKindBlock(ConfigKind.COMMUNITY),
        createTitleBlock('Universidade Demo'),
        createBodyBlock('Estatuto'),
        createQuorumPctBlock(51),
        createTimestampBlock(baseTs),
      ],
    },
    founder.priv,
  );

  const inviteAlice = await createSignedInvite({
    communityId,
    inviterPub: founder.pub,
    inviterPrivateKey: founder.priv,
    issuedAtMs: baseTs + 1000,
    expiresAtMs: baseTs + 1_000_000,
    nonce: 1,
  });
  const joinAlice = await packDocument(
    {
      docType: DocType.MEMB_JOIN,
      authorPub: alice.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createInviteProofBlock(inviteAlice),
        createTimestampBlock(baseTs + 2000),
      ],
    },
    alice.priv,
  );

  const inviteBob = await createSignedInvite({
    communityId,
    inviterPub: founder.pub,
    inviterPrivateKey: founder.priv,
    issuedAtMs: baseTs + 3000,
    expiresAtMs: baseTs + 1_000_000,
    nonce: 2,
  });
  const joinBob = await packDocument(
    {
      docType: DocType.MEMB_JOIN,
      authorPub: bob.pub,
      seq: 1,
      blocks: [
        createScopeBlock(communityId),
        createInviteProofBlock(inviteBob),
        createTimestampBlock(baseTs + 4000),
      ],
    },
    bob.priv,
  );

  return { communityId, baseTs, founder, alice, bob, packets: [cmnt, joinAlice, joinBob] };
}

test('suporta categorias aninhadas (parent), sugestão de movimentação com quórum 15% e absorção', async () => {
  const { communityId, baseTs, founder, alice, bob, packets } = await createJoinedCommunity();

  const catBio = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: founder.pub,
      seq: 2,
      blocks: [
        createScopeBlock(`${communityId}/cat-bio`),
        createConfigKindBlock(ConfigKind.CATEGORY),
        createTitleBlock('Ciências Biológicas'),
        createTimestampBlock(baseTs + 10_000),
      ],
    },
    founder.priv,
  );
  const catBioId = bytesToHex(calculateDocId(catBio));

  const catGen = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: alice.pub,
      seq: 2,
      blocks: [
        createScopeBlock(`${communityId}/cat-gen`),
        createConfigKindBlock(ConfigKind.CATEGORY),
        createCategoryHashBlock(hexToBytes(catBioId)),
        createTitleBlock('Genética'),
        createTimestampBlock(baseTs + 11_000),
      ],
    },
    alice.priv,
  );
  const catGenId = bytesToHex(calculateDocId(catGen));

  const subj = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: alice.pub,
      seq: 3,
      blocks: [
        createScopeBlock(`${communityId}/sequenciamento`),
        createConfigKindBlock(ConfigKind.SUBJECT),
        createTitleBlock('Equipamento de Sequenciamento'),
        createTimestampBlock(baseTs + 12_000),
      ],
    },
    alice.priv,
  );
  const subjId = bytesToHex(calculateDocId(subj));

  // Bob (terceiro) sugere mover o assunto de Alice para Genética (exige 2 apoios: floor/ceil 15% de 3 = 1, piso = 2)
  const sugScope = `${communityId}/org/subj/${subjId}`;
  const moveSug = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: bob.pub,
      seq: 2,
      blocks: [
        createScopeBlock(sugScope),
        createConfigKindBlock(ConfigKind.ORG_SUGGESTION),
        createOrgActionBlock(OrgAction.MOVE_SUBJECT),
        createSubjectHashBlock(hexToBytes(subjId)),
        createCategoryHashBlock(hexToBytes(catGenId)),
        createTitleBlock('Mover para Genética'),
        createTimestampBlock(baseTs + 13_000),
      ],
    },
    bob.priv,
  );
  const moveSugId = bytesToHex(calculateDocId(moveSug));

  // Antes do 2º apoio, o assunto continua em Geral (null)
  const beforePick = await projectCommunityState(
    [...packets, catBio, catGen, subj, moveSug],
    communityId,
    baseTs + 20_000,
  );
  assert.equal(beforePick.categories.length, 2);
  const genBefore = beforePick.categories.find((c) => c.docIdHex === catGenId);
  assert.equal(genBefore?.parentCategoryHashHex, catBioId);
  assert.equal(beforePick.subjects[0]?.categoryHashHex, null);
  assert.equal(beforePick.orgSuggestions[0]?.status, 'PENDING');
  assert.equal(beforePick.orgSuggestions[0]?.requiredVotes, 2);

  // Alice dá Pick na sugestão do Bob -> atinge 2 apoios e aplica!
  const alicePick = await packDocument(
    {
      docType: DocType.PICK,
      authorPub: alice.pub,
      seq: 4,
      blocks: [
        createScopeBlock(sugScope),
        createPickTargetBlock(hexToBytes(moveSugId)),
        createTimestampBlock(baseTs + 14_000),
      ],
    },
    alice.priv,
  );

  const afterPick = await projectCommunityState(
    [...packets, catBio, catGen, subj, moveSug, alicePick],
    communityId,
    baseTs + 20_000,
  );
  assert.equal(afterPick.orgSuggestions[0]?.status, 'APPROVED');
  assert.equal(afterPick.subjects[0]?.categoryHashHex, catGenId);
  assert.equal(afterPick.categories.find((c) => c.docIdHex === catGenId)?.subjectCount, 1);

  // Founder renomeia Genética com aprovação da Alice
  const renameScope = `${communityId}/org/cat-rename/${catGenId}`;
  const renameSug = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: founder.pub,
      seq: 3,
      blocks: [
        createScopeBlock(renameScope),
        createConfigKindBlock(ConfigKind.ORG_SUGGESTION),
        createOrgActionBlock(OrgAction.RENAME_CATEGORY),
        createParentHashBlock(hexToBytes(catGenId)),
        createTitleBlock('Genética Molecular'),
        createTimestampBlock(baseTs + 15_000),
      ],
    },
    founder.priv,
  );
  const renameSugId = bytesToHex(calculateDocId(renameSug));
  const aliceRenamePick = await packDocument(
    {
      docType: DocType.PICK,
      authorPub: alice.pub,
      seq: 5,
      blocks: [
        createScopeBlock(renameScope),
        createPickTargetBlock(hexToBytes(renameSugId)),
        createTimestampBlock(baseTs + 16_000),
      ],
    },
    alice.priv,
  );

  const afterRename = await projectCommunityState(
    [...packets, catBio, catGen, subj, moveSug, alicePick, renameSug, aliceRenamePick],
    communityId,
    baseTs + 20_000,
  );
  assert.equal(
    afterRename.categories.find((c) => c.docIdHex === catGenId)?.title,
    'Genética Molecular',
  );
});

test('quebra ciclos de categorias e poda categorias vazias de épocas anteriores', async () => {
  const { communityId, baseTs, founder, alice, packets } = await createJoinedCommunity();

  const catA = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: founder.pub,
      seq: 2,
      blocks: [
        createScopeBlock(`${communityId}/cat-a`),
        createConfigKindBlock(ConfigKind.CATEGORY),
        createTitleBlock('Pasta A'),
        createTimestampBlock(baseTs + 10_000),
      ],
    },
    founder.priv,
  );
  const catAId = bytesToHex(calculateDocId(catA));

  const catB = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: alice.pub,
      seq: 2,
      blocks: [
        createScopeBlock(`${communityId}/cat-b`),
        createConfigKindBlock(ConfigKind.CATEGORY),
        createCategoryHashBlock(hexToBytes(catAId)),
        createTitleBlock('Pasta B'),
        createTimestampBlock(baseTs + 11_000),
      ],
    },
    alice.priv,
  );
  const catBId = bytesToHex(calculateDocId(catB));

  // Cria ciclo forçado: sugere mover Pasta A para dentro de Pasta B (aprovado por ambos)
  const reparentScope = `${communityId}/org/cat/${catAId}`;
  const sugCycle = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: alice.pub,
      seq: 3,
      blocks: [
        createScopeBlock(reparentScope),
        createConfigKindBlock(ConfigKind.ORG_SUGGESTION),
        createOrgActionBlock(OrgAction.REPARENT_CATEGORY),
        createParentHashBlock(hexToBytes(catAId)),
        createCategoryHashBlock(hexToBytes(catBId)),
        createTitleBlock('Mover A para B'),
        createTimestampBlock(baseTs + 12_000),
      ],
    },
    alice.priv,
  );
  const sugCycleId = bytesToHex(calculateDocId(sugCycle));
  const founderPick = await packDocument(
    {
      docType: DocType.PICK,
      authorPub: founder.pub,
      seq: 3,
      blocks: [
        createScopeBlock(reparentScope),
        createPickTargetBlock(hexToBytes(sugCycleId)),
        createTimestampBlock(baseTs + 13_000),
      ],
    },
    founder.priv,
  );

  // Avança 40 dias (> época de 30 dias) para verificar poda da Pasta A e Pasta B vazias
  const laterMs = baseTs + 40 * 86_400_000;
  const projected = await projectCommunityState(
    [...packets, catA, catB, sugCycle, founderPick],
    communityId,
    laterMs,
  );

  const viewA = projected.categories.find((c) => c.docIdHex === catAId);
  const viewB = projected.categories.find((c) => c.docIdHex === catBId);
  // Ciclo quebrado: pelo menos uma tem parent null
  assert.ok(viewA?.parentCategoryHashHex === null || viewB?.parentCategoryHashHex === null);

  // Ambas vazias em época passada devem estar marcadas como PRUNED (EMPTY_CATEGORY)
  const prunedIds = new Set(projected.epochCuration?.prunedItems.map((i) => i.docIdHex) ?? []);
  assert.ok(prunedIds.has(catAId));
  assert.ok(prunedIds.has(catBId));
});
