import { describe, expect, it } from 'vitest';
import { bytesToHex } from '@noble/hashes/utils';
import {
  buildAnchoredCommunityId,
  calculateDocId,
  calculateMerkleRoot,
  ConfigKind,
  createBodyBlock,
  createConfigKindBlock,
  createDraftIdBlock,
  createDraftStatusBlock,
  createPickTargetBlock,
  createScopeBlock,
  createTimestampBlock,
  createTitleBlock,
  decodeChatFile,
  DocType,
  DraftStatus,
  extractCommunityFounderPrefix,
  generateEd25519Keypair,
  generateMerkleProof,
  matchesCommunityGenesisAuthor,
  packDocument,
  Tag,
  unpackAndVerifyDocument,
  verifyMerkleProof,
  WIRE_CONSTANTS,
} from '../src/index.js';

describe('Wire Adversarial & Boundary Security Suite', () => {
  it('ancora communityId criptograficamente ao prefixo Ed25519 do fundador', async () => {
    const founder = await generateEd25519Keypair();
    const attacker = await generateEd25519Keypair();
    const founderHex = bytesToHex(founder.publicKey);
    const attackerHex = bytesToHex(attacker.publicKey);

    const communityId = buildAnchoredCommunityId('Condomínio Solar', founderHex, 'a1b2');
    expect(extractCommunityFounderPrefix(communityId)).toBe(founderHex.slice(0, 16));
    expect(matchesCommunityGenesisAuthor(communityId, founderHex)).toBe(true);
    expect(matchesCommunityGenesisAuthor(communityId, attackerHex)).toBe(false);
    expect(matchesCommunityGenesisAuthor('condominio-sem-ancora', founderHex)).toBe(false);
  });

  it('rejeita pacotes acima do teto de 100 KB (102400 bytes) antes da criptografia', async () => {
    const oversized = new Uint8Array(WIRE_CONSTANTS.MAX_PACKET_SIZE + 1);
    await expect(unpackAndVerifyDocument(oversized)).rejects.toThrow(/102400/);

    const kp = await generateEd25519Keypair();
    const hugeBlocks = [
      createScopeBlock('comm-a--0123456789abcdef/subj'),
      createTitleBlock('Proposta gigante para testar teto de 100 KB'),
      createTimestampBlock(1_760_000_000_000),
    ];
    for (let i = 0; i < 30; i += 1) {
      hugeBlocks.push({
        tag: 200, // tag desconhecida repetível
        value: new Uint8Array(3500).fill(0x41),
      });
    }
    await expect(
      packDocument(
        {
          docType: DocType.PROPOSAL,
          authorPub: kp.publicKey,
          seq: 1,
          blocks: hugeBlocks,
        },
        kp.privateKey,
      ),
    ).rejects.toThrow(/102400/);
  });

  it('bloqueia tags singleton duplicadas (ex.: DRAFT_STATUS [DELETED, ACTIVE] burlando TITLE)', async () => {
    const kp = await generateEd25519Keypair();
    await expect(
      packDocument(
        {
          docType: DocType.CHAT_DRAFT,
          authorPub: kp.publicKey,
          seq: 1,
          blocks: [
            createScopeBlock('comm-a--0123456789abcdef/subj'),
            createDraftIdBlock('draft-1'),
            createDraftStatusBlock(DraftStatus.DELETED),
            createDraftStatusBlock(DraftStatus.ACTIVE),
            createTimestampBlock(1_760_000_000_000),
          ],
        },
        kp.privateKey,
      ),
    ).rejects.toThrow(/singleton/i);
  });

  it('rejeita TIMESTAMP 64-bit fora do limite seguro de Date e PICK sem SCOPE', async () => {
    const kp = await generateEd25519Keypair();
    const badTs = new Uint8Array(8);
    new DataView(badTs.buffer).setBigUint64(0, BigInt('18000000000000000000'), false);

    await expect(
      packDocument(
        {
          docType: DocType.CONFIG,
          authorPub: kp.publicKey,
          seq: 1,
          blocks: [
            createScopeBlock('comm-a--0123456789abcdef'),
            createConfigKindBlock(ConfigKind.COMMUNITY),
            createTitleBlock('Comunidade Teste'),
            { tag: Tag.TIMESTAMP, value: badTs },
          ],
        },
        kp.privateKey,
      ),
    ).rejects.toThrow(/TIMESTAMP/i);

    await expect(
      packDocument(
        {
          docType: DocType.PICK,
          authorPub: kp.publicKey,
          seq: 1,
          blocks: [
            createPickTargetBlock(new Uint8Array(32).fill(7)),
            createTimestampBlock(1_760_000_000_000),
          ],
        },
        kp.privateKey,
      ),
    ).rejects.toThrow(/SCOPE/i);
  });

  it('rejeita authorPub incompatível com privateKey em packDocument', async () => {
    const alice = await generateEd25519Keypair();
    const bob = await generateEd25519Keypair();
    await expect(
      packDocument(
        {
          docType: DocType.PROPOSAL,
          authorPub: alice.publicKey,
          seq: 1,
          blocks: [
            createScopeBlock('comm-a--0123456789abcdef/subj'),
            createTitleBlock('Proposta adulterada'),
            createBodyBlock('Texto'),
            createTimestampBlock(1_760_000_000_000),
          ],
        },
        bob.privateKey,
      ),
    ).rejects.toThrow(/authorPub/);
  });

  it('verifica MerkleProof estritamente contra índice negativo e índice fora do alcance (index + 2^depth)', () => {
    const items = [
      calculateDocId(new Uint8Array([1])),
      calculateDocId(new Uint8Array([2])),
      calculateDocId(new Uint8Array([3])),
      calculateDocId(new Uint8Array([4])),
    ];
    const root = calculateMerkleRoot(items);
    const proof = generateMerkleProof(items, 1);

    expect(verifyMerkleProof(items[1]!, proof, 1, root)).toBe(true);
    expect(verifyMerkleProof(items[1]!, proof, -1, root)).toBe(false);
    expect(verifyMerkleProof(items[1]!, proof, 1 + (1 << proof.length), root)).toBe(false);
  });

  it('rejeita arquivo .chat malformado com pacote de tamanho zero (DoS de alocação)', () => {
    const malicious = new Uint8Array(13 + 4);
    malicious.set([0x53, 0x54, 0x5a, 0x45, 0x43, 0x48, 0x41, 0x54], 0); // STZECHAT
    malicious[8] = 1;
    const view = new DataView(malicious.buffer);
    view.setUint32(9, 1, false); // count = 1
    view.setUint32(13, 0, false); // pktLen = 0 (< HEADER_SIZE)
    expect(() => decodeChatFile(malicious)).toThrow(/fora dos limites/);
  });
});
