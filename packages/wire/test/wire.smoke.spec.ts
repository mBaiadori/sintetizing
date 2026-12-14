import * as ed25519 from '@noble/ed25519';
import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  calculateDocId,
  calculateMerkleRoot,
  CitationRelation,
  compactChatPackets,
  ConfigKind,
  createActiveCmntHashBlock,
  createActiveMembersTableBlock,
  createAuthorAvatarBlock,
  createAuthorNameBlock,
  createBodyBlock,
  createCategoryHashBlock,
  createConfigKindBlock,
  createContactEmailBlock,
  createContactPhoneBlock,
  createCosignaturesBlock,
  createCutoffHashBlock,
  createDeadlineBlock,
  createDeliberationModeBlock,
  createDraftIdBlock,
  createDraftStatusBlock,
  createFieldCitationBlock,
  createFieldLinkBlock,
  createFieldMediaBlock,
  createFieldMetricBlock,
  createFieldSubtitleBlock,
  createFieldSummaryBlock,
  createFieldTableBlock,
  createFieldTextBlock,
  createFieldValueBlock,
  createInactivityDaysBlock,
  createInviteEndorsementBlock,
  createInviteEndorsementsBlock,
  createInvitePolicyBlock,
  createInviteProofBlock,
  createInvtEnabledBlock,
  createInvtInvestorPubBlock,
  createInvtOperationBlock,
  createInvtPickActionBlock,
  createInvtQuorumPctBlock,
  createInvtUnitsBlock,
  createKeptMerkleRootBlock,
  createLawArticleBlock,
  createMediaOrphanDaysBlock,
  createMediaServerUrlBlock,
  createParentHashBlock,
  createPickTargetBlock,
  createPrunedMerkleRootBlock,
  createQuorumPctBlock,
  createScopeBlock,
  createSignedInvite,
  createSubjectHashBlock,
  createTemplateHashBlock,
  createTimestampBlock,
  createTitleBlock,
  decodeChatFile,
  DeliberationMode,
  DocType,
  DraftStatus,
  encodeChatFile,
  endorseSignedInvite,
  getDocumentUniverse,
  InvestmentOperation,
  InvestmentPickAction,
  InvitePolicy,
  packDocument,
  readActiveMembersTableBlock,
  readDeadlineBlock,
  readDeliberationModeBlock,
  readDraftIdBlock,
  readDraftStatusBlock,
  readFieldCitationBlock,
  readFieldLinkBlock,
  readFieldMediaBlock,
  readFieldMetricBlock,
  readFieldSubtitleBlock,
  readFieldSummaryBlock,
  readFieldTableBlock,
  readFieldTextBlock,
  readFieldValueBlock,
  readInactivityDaysBlock,
  readInviteEndorsementBlock,
  readInviteEndorsementsBlock,
  readInvitePolicyBlock,
  readInvtEnabledBlock,
  readInvtInvestorPubBlock,
  readInvtOperationBlock,
  readInvtPickActionBlock,
  readInvtQuorumPctBlock,
  readInvtUnitsBlock,
  readKeptMerkleRootBlock,
  readMediaOrphanDaysBlock,
  readMediaServerUrlBlock,
  readPrunedMerkleRootBlock,
  readSubjectHashBlock,
  readTemplateHashBlock,
  readTimestampBlock,
  Tag,
  unpackAndVerifyDocument,
  verifyInviteEndorsement,
  verifyInviteProof,
} from '../src/index.js';

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
}

async function makeKeyPair(): Promise<{ priv: Uint8Array; pub: Uint8Array }> {
  const priv = ed25519.utils.randomPrivateKey();
  const pub = await ed25519.getPublicKeyAsync(priv);
  return { priv, pub };
}

describe('Wire binary TLV smoke suite (.cmnt / .memb / .stze / .snap)', () => {
  it('empacota, verifica Ed25519 e classifica .cmnt, .memb, .stze e .snap', async () => {
    const founder = await makeKeyPair();
    const alice = await makeKeyPair();
    const communityId = 'bairro-centro-a1b2';
    const nowMs = 1_760_000_000_000;

    // 1. .cmnt v1 + v2
    const cmntV1Bytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createTitleBlock('Bairro Centro'),
          createBodyBlock('Estatuto inicial da comunidade'),
          createQuorumPctBlock(51),
          createInactivityDaysBlock(30),
          createInvitePolicyBlock(InvitePolicy.ANY_ACTIVE_MEMBER),
          createTimestampBlock(nowMs),
        ],
      },
      founder.priv,
    );
    const cmntV1Doc = await unpackAndVerifyDocument(cmntV1Bytes);
    expect(getDocumentUniverse(cmntV1Doc)).toBe('cmnt');
    expect(
      readInactivityDaysBlock(cmntV1Doc.blocks.find((b) => b.tag === Tag.INACTIVITY_DAYS)!),
    ).toBe(30);
    expect(readInvitePolicyBlock(cmntV1Doc.blocks.find((b) => b.tag === Tag.INVITE_POLICY)!)).toBe(
      InvitePolicy.ANY_ACTIVE_MEMBER,
    );
    expect(readTimestampBlock(cmntV1Doc.blocks.find((b) => b.tag === Tag.TIMESTAMP)!)).toBe(nowMs);

    const cmntV1Id = calculateDocId(cmntV1Bytes);
    const cmntV2Bytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 2,
        blocks: [
          createScopeBlock(communityId),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createParentHashBlock(cmntV1Id),
          createTitleBlock('Bairro Centro'),
          createQuorumPctBlock(60),
          createInactivityDaysBlock(45),
          createTimestampBlock(nowMs + 1000),
        ],
      },
      founder.priv,
    );
    const cmntV2Doc = await unpackAndVerifyDocument(cmntV2Bytes);
    expect(getDocumentUniverse(cmntV2Doc)).toBe('cmnt');
    const cmntV2Id = calculateDocId(cmntV2Bytes);

    // 2. .memb (MEMB_JOIN com INVITE_PROOF + COMMUNITY_PICK + PICK + MEMB_LEAVE)
    const inviteProof = await createSignedInvite({
      communityId,
      inviterPub: founder.pub,
      inviterPrivateKey: founder.priv,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + 86_400_000,
      nonce: 42,
    });
    const verifiedInvite = await verifyInviteProof(communityId, inviteProof);
    expect(verifiedInvite?.nonce).toBe(42);
    expect(await verifyInviteProof('outra-comunidade', inviteProof)).toBeNull();

    const joinBytes = await packDocument(
      {
        docType: DocType.MEMB_JOIN,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createInviteProofBlock(inviteProof),
          createAuthorNameBlock('Alice'),
          createTimestampBlock(nowMs + 2000),
        ],
      },
      alice.priv,
    );
    expect(getDocumentUniverse(await unpackAndVerifyDocument(joinBytes))).toBe('memb');

    const commPickBytes = await packDocument(
      {
        docType: DocType.COMMUNITY_PICK,
        authorPub: alice.pub,
        seq: 2,
        blocks: [
          createScopeBlock(communityId),
          createPickTargetBlock(cmntV2Id),
          createTimestampBlock(nowMs + 3000),
        ],
      },
      alice.priv,
    );
    expect(getDocumentUniverse(await unpackAndVerifyDocument(commPickBytes))).toBe('memb');

    // 3. .stze (CATEGORY CONFIG + SUBJECT CONFIG + PROPOSAL) + PICK
    const categoryScope = `${communityId}/cat-infra`;
    const categoryBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 1,
        blocks: [
          createScopeBlock(categoryScope),
          createConfigKindBlock(ConfigKind.CATEGORY),
          createTitleBlock('Infraestrutura'),
          createBodyBlock('Obras e iluminação do bairro'),
          createTimestampBlock(nowMs + 3500),
        ],
      },
      founder.priv,
    );
    expect(getDocumentUniverse(await unpackAndVerifyDocument(categoryBytes))).toBe('stze');
    const categoryId = calculateDocId(categoryBytes);

    const subjectScope = `${communityId}/iluminacao`;
    const deadlineSec = Math.floor(nowMs / 1000) + 86_400 * 7;
    const subjBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 1,
        blocks: [
          createScopeBlock(subjectScope),
          createConfigKindBlock(ConfigKind.SUBJECT),
          createCategoryHashBlock(categoryId),
          createTitleBlock('Iluminação da Praça'),
          createBodyBlock('Definir lâmpadas LED'),
          createDeliberationModeBlock(DeliberationMode.QUORUM),
          createDeadlineBlock(deadlineSec),
          createTimestampBlock(nowMs + 4000),
        ],
      },
      founder.priv,
    );
    const subjDoc = await unpackAndVerifyDocument(subjBytes);
    expect(getDocumentUniverse(subjDoc)).toBe('stze');
    expect(subjDoc.blocks.find((b) => b.tag === Tag.CATEGORY_HASH)?.value).toEqual(categoryId);
    expect(
      readDeliberationModeBlock(subjDoc.blocks.find((b) => b.tag === Tag.DELIBERATION_MODE)!),
    ).toBe(DeliberationMode.QUORUM);
    expect(readDeadlineBlock(subjDoc.blocks.find((b) => b.tag === Tag.DEADLINE)!)).toBe(
      deadlineSec,
    );

    const propBytes = await packDocument(
      {
        docType: DocType.PROPOSAL,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock(subjectScope),
          createTitleBlock('Instalar 12 postes solares'),
          createBodyBlock('Custo menor na manutenção mensal.'),
          createFieldSubtitleBlock({ fieldId: 'sub-1', label: 'Escopo Técnico' }),
          createFieldTextBlock({
            fieldId: 'txt-1',
            label: 'Justificativa',
            text: 'Substituir postes antigos por LED solar autônomo.',
          }),
          createFieldValueBlock({
            fieldId: 'val-1',
            label: 'Orçamento de Materiais',
            amountCents: 1250000,
            unit: 'BRL',
          }),
          createFieldLinkBlock({
            fieldId: 'lnk-1',
            label: 'Cotação Oficial',
            url: 'https://exemplo.org/cotacao.pdf',
          }),
          createFieldTableBlock({
            fieldId: 'tbl-1',
            label: 'Cronograma',
            columns: ['Etapa', 'Prazo'],
            rows: [
              ['Compra', 'Semana 1'],
              ['Instalação', 'Semana 2'],
            ],
          }),
          createLawArticleBlock(1, 'Garantia mínima de 24 meses pelo fornecedor.'),
          createDeadlineBlock(deadlineSec),
          createTimestampBlock(nowMs + 5000),
        ],
      },
      alice.priv,
    );
    const propDoc = await unpackAndVerifyDocument(propBytes);
    expect(getDocumentUniverse(propDoc)).toBe('stze');
    expect(
      readFieldSubtitleBlock(propDoc.blocks.find((b) => b.tag === Tag.FIELD_SUBTITLE)!),
    ).toEqual({
      fieldId: 'sub-1',
      label: 'Escopo Técnico',
    });
    expect(readFieldTextBlock(propDoc.blocks.find((b) => b.tag === Tag.FIELD_TEXT)!)).toEqual({
      fieldId: 'txt-1',
      label: 'Justificativa',
      text: 'Substituir postes antigos por LED solar autônomo.',
    });
    expect(readFieldValueBlock(propDoc.blocks.find((b) => b.tag === Tag.FIELD_VALUE)!)).toEqual({
      fieldId: 'val-1',
      label: 'Orçamento de Materiais',
      amountCents: 1250000,
      unit: 'BRL',
    });
    expect(readFieldLinkBlock(propDoc.blocks.find((b) => b.tag === Tag.FIELD_LINK)!)).toEqual({
      fieldId: 'lnk-1',
      label: 'Cotação Oficial',
      url: 'https://exemplo.org/cotacao.pdf',
    });
    expect(readFieldTableBlock(propDoc.blocks.find((b) => b.tag === Tag.FIELD_TABLE)!)).toEqual({
      fieldId: 'tbl-1',
      label: 'Cronograma',
      columns: ['Etapa', 'Prazo'],
      rows: [
        ['Compra', 'Semana 1'],
        ['Instalação', 'Semana 2'],
      ],
    });

    const pickBytes = await packDocument(
      {
        docType: DocType.PICK,
        authorPub: alice.pub,
        seq: 3,
        blocks: [
          createScopeBlock(subjectScope),
          createPickTargetBlock(calculateDocId(propBytes)),
          createTimestampBlock(nowMs + 6000),
        ],
      },
      alice.priv,
    );
    expect(getDocumentUniverse(await unpackAndVerifyDocument(pickBytes))).toBe('memb');

    const leaveBytes = await packDocument(
      {
        docType: DocType.MEMB_LEAVE,
        authorPub: alice.pub,
        seq: 4,
        blocks: [
          createScopeBlock(communityId),
          createParentHashBlock(calculateDocId(pickBytes)),
          createTimestampBlock(nowMs + 7000),
        ],
      },
      alice.priv,
    );
    expect(getDocumentUniverse(await unpackAndVerifyDocument(leaveBytes))).toBe('memb');

    // 4. .snap (SNAPSHOT) com KEPT_MERKLE_ROOT (48) e PRUNED_MERKLE_ROOT (49)
    const keptRoot = calculateMerkleRoot([cmntV2Id, calculateDocId(pickBytes)]);
    const prunedRoot = calculateMerkleRoot([calculateDocId(leaveBytes)]);
    const snapBytes = await packDocument(
      {
        docType: DocType.SNAPSHOT,
        authorPub: founder.pub,
        seq: 3,
        blocks: [
          createScopeBlock(communityId),
          createCutoffHashBlock(calculateDocId(leaveBytes)),
          createActiveCmntHashBlock(cmntV2Id),
          createActiveMembersTableBlock([{ pubKey: founder.pub, lastActivityMs: nowMs + 4000 }]),
          createCosignaturesBlock([{ pubKey: founder.pub, signature: new Uint8Array(64).fill(7) }]),
          createKeptMerkleRootBlock(keptRoot),
          createPrunedMerkleRootBlock(prunedRoot),
          createTimestampBlock(nowMs + 8000),
        ],
      },
      founder.priv,
    );
    const snapDoc = await unpackAndVerifyDocument(snapBytes);
    expect(getDocumentUniverse(snapDoc)).toBe('snap');
    const rows = readActiveMembersTableBlock(
      snapDoc.blocks.find((b) => b.tag === Tag.ACTIVE_MEMBERS_TABLE)!,
    );
    expect(rows[0]?.lastActivityMs).toBe(nowMs + 4000);
    expect(
      readKeptMerkleRootBlock(snapDoc.blocks.find((b) => b.tag === Tag.KEPT_MERKLE_ROOT)!),
    ).toEqual(keptRoot);
    expect(
      readPrunedMerkleRootBlock(snapDoc.blocks.find((b) => b.tag === Tag.PRUNED_MERKLE_ROOT)!),
    ).toEqual(prunedRoot);
    expect(() => createKeptMerkleRootBlock(new Uint8Array(16))).toThrow(/32 bytes/);
    expect(() => createPrunedMerkleRootBlock(new Uint8Array(16))).toThrow(/32 bytes/);
  });

  it('rejeita assinatura adulterada e convite adulterado', async () => {
    const founder = await makeKeyPair();
    const cmntBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 1,
        blocks: [createScopeBlock('comunidade-x'), createTitleBlock('Comunidade X')],
      },
      founder.priv,
    );
    const corrupted = new Uint8Array(cmntBytes);
    corrupted[corrupted.length - 1] = corrupted[corrupted.length - 1]! ^ 0xff;
    await expect(unpackAndVerifyDocument(corrupted)).rejects.toThrow();

    const proof = await createSignedInvite({
      communityId: 'comunidade-x',
      inviterPub: founder.pub,
      inviterPrivateKey: founder.priv,
      issuedAtMs: 1_760_000_000_000,
      expiresAtMs: 1_760_086_400_000,
      nonce: 1,
    });
    const badProof = new Uint8Array(proof);
    badProof[10] = badProof[10]! ^ 0x01;
    expect(await verifyInviteProof('comunidade-x', badProof)).toBeNull();

    expect(() =>
      createFieldLinkBlock({
        fieldId: 'lnk-bad',
        label: 'Inválido',
        url: 'javascript:alert(1)',
      }),
    ).toThrow();
  });

  it('gera, verifica e empacota co-assinatura de convite (INVITE_ENDORSEMENT)', async () => {
    const inviter = await makeKeyPair();
    const endorser = await makeKeyPair();
    const candidate = await makeKeyPair();
    const communityId = 'coletivo-antisybil-123';
    const nowMs = 1_760_000_000_000;

    const proof = await createSignedInvite({
      communityId,
      inviterPub: inviter.pub,
      inviterPrivateKey: inviter.priv,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + 86_400_000,
      nonce: 77,
    });

    await expect(
      endorseSignedInvite({
        communityId,
        proofBytes: proof,
        endorserPub: inviter.pub,
        endorserPrivateKey: inviter.priv,
      }),
    ).rejects.toThrow();

    const endorsement = await endorseSignedInvite({
      communityId,
      proofBytes: proof,
      endorserPub: endorser.pub,
      endorserPrivateKey: endorser.priv,
    });
    expect(endorsement).toHaveLength(96);

    const verified = await verifyInviteEndorsement(communityId, proof, endorsement);
    expect(verified).not.toBeNull();
    expect(verified?.endorserPub).toEqual(endorser.pub);

    expect(await verifyInviteEndorsement('outra-comunidade', proof, endorsement)).toBeNull();

    const tampered = new Uint8Array(endorsement);
    tampered[40] = tampered[40]! ^ 0xff;
    expect(await verifyInviteEndorsement(communityId, proof, tampered)).toBeNull();

    const joinPacket = await packDocument(
      {
        docType: DocType.MEMB_JOIN,
        authorPub: candidate.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createInviteProofBlock(proof),
          createInviteEndorsementBlock(endorsement),
          createAuthorNameBlock('Candidato'),
          createTimestampBlock(nowMs + 1000),
        ],
      },
      candidate.priv,
    );

    const unpacked = await unpackAndVerifyDocument(joinPacket);
    expect(getDocumentUniverse(unpacked)).toBe('memb');
    const endorsementBlock = unpacked.blocks.find((b) => b.tag === Tag.INVITE_ENDORSEMENT);
    expect(endorsementBlock).toBeDefined();
    expect(readInviteEndorsementBlock(endorsementBlock!)).toEqual(endorsement);
  });

  it('empacota .chat (CHAT_MESSAGE e CHAT_DRAFT), compacta edições e preserva tombstone DELETED', async () => {
    const alice = await makeKeyPair();
    const bob = await makeKeyPair();
    const subjectScope = 'bairro-centro/portao-a1b2';
    const draftId = 'draft-portao-1';
    const nowMs = 1_760_000_100_000;

    const msgBytes = await packDocument(
      {
        docType: DocType.CHAT_MESSAGE,
        authorPub: bob.pub,
        seq: 1,
        blocks: [
          createScopeBlock(subjectScope),
          createBodyBlock('Precisamos incluir bateria no motor do portão.'),
          createAuthorNameBlock('Bob'),
          createTimestampBlock(nowMs),
        ],
      },
      bob.priv,
    );
    const msgDoc = await unpackAndVerifyDocument(msgBytes);
    expect(getDocumentUniverse(msgDoc)).toBe('chat');

    const draftV1 = await packDocument(
      {
        docType: DocType.CHAT_DRAFT,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock(subjectScope),
          createDraftIdBlock(draftId),
          createDraftStatusBlock(DraftStatus.ACTIVE),
          createTitleBlock('Motor do portão v1'),
          createFieldTextBlock({
            fieldId: 'txt-1',
            label: 'Resumo',
            text: 'Versão inicial sem bateria.',
          }),
          createAuthorNameBlock('Alice'),
          createTimestampBlock(nowMs + 1000),
        ],
      },
      alice.priv,
    );

    const draftV2 = await packDocument(
      {
        docType: DocType.CHAT_DRAFT,
        authorPub: alice.pub,
        seq: 2,
        blocks: [
          createScopeBlock(subjectScope),
          createDraftIdBlock(draftId),
          createDraftStatusBlock(DraftStatus.ACTIVE),
          createTitleBlock('Motor do portão com bateria'),
          createFieldValueBlock({
            fieldId: 'val-1',
            label: 'Orçamento',
            amountCents: 145000,
            unit: 'BRL',
          }),
          createAuthorNameBlock('Alice'),
          createTimestampBlock(nowMs + 2000),
        ],
      },
      alice.priv,
    );
    const draftV2Doc = await unpackAndVerifyDocument(draftV2);
    expect(getDocumentUniverse(draftV2Doc)).toBe('chat');
    expect(readDraftIdBlock(draftV2Doc.blocks.find((b) => b.tag === Tag.DRAFT_ID)!)).toBe(draftId);
    expect(readDraftStatusBlock(draftV2Doc.blocks.find((b) => b.tag === Tag.DRAFT_STATUS)!)).toBe(
      DraftStatus.ACTIVE,
    );

    const compactedActive = await compactChatPackets([msgBytes, draftV1, draftV2]);
    expect(compactedActive.messageCount).toBe(1);
    expect(compactedActive.activeDraftCount).toBe(1);
    expect(compactedActive.packets).toHaveLength(2);

    const archiveBytes = encodeChatFile(compactedActive.packets);
    const decodedPackets = decodeChatFile(archiveBytes);
    expect(decodedPackets).toHaveLength(2);

    const draftDeletedV3 = await packDocument(
      {
        docType: DocType.CHAT_DRAFT,
        authorPub: alice.pub,
        seq: 3,
        blocks: [
          createScopeBlock(subjectScope),
          createDraftIdBlock(draftId),
          createDraftStatusBlock(DraftStatus.DELETED),
          createTimestampBlock(nowMs + 3000),
        ],
      },
      alice.priv,
    );
    const compactedDeleted = await compactChatPackets([...decodedPackets, draftV1, draftDeletedV3]);
    expect(compactedDeleted.messageCount).toBe(1);
    expect(compactedDeleted.activeDraftCount).toBe(0);
    expect(compactedDeleted.packets).toHaveLength(2);
    const deletedArchive = decodeChatFile(encodeChatFile(compactedDeleted.packets));
    expect(deletedArchive).toHaveLength(2);
  });

  it('empacota e valida ConfigKind.TEMPLATE_CATEGORY e DocType.PROPOSAL_TEMPLATE no universo stze', async () => {
    const founder = await makeKeyPair();
    const alice = await makeKeyPair();
    const communityId = 'bairro-centro-a1b2';
    const nowMs = 1_760_000_200_000;

    const tplCatBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 10,
        blocks: [
          createScopeBlock(communityId),
          createConfigKindBlock(ConfigKind.TEMPLATE_CATEGORY),
          createTitleBlock('Compras e Obras'),
          createBodyBlock('Formulários padrão para contratações e obras.'),
          createTimestampBlock(nowMs),
        ],
      },
      founder.priv,
    );
    const tplCatDoc = await unpackAndVerifyDocument(tplCatBytes);
    expect(getDocumentUniverse(tplCatDoc)).toBe('stze');
    const tplCatId = calculateDocId(tplCatBytes);
    const tplCatHex = Buffer.from(tplCatId).toString('hex');
    const tplScope = `${communityId}/tpl/${tplCatHex}`;

    const tplV1Bytes = await packDocument(
      {
        docType: DocType.PROPOSAL_TEMPLATE,
        authorPub: founder.pub,
        seq: 1,
        blocks: [
          createScopeBlock(tplScope),
          createCategoryHashBlock(tplCatId),
          createTitleBlock('Modelo de Obra Predial'),
          createBodyBlock('Use este modelo para qualquer reforma ou manutenção.'),
          createFieldSubtitleBlock({ fieldId: 'tpl-sub-1', label: 'Escopo e Cotações' }),
          createFieldTextBlock({
            fieldId: 'tpl-txt-1',
            label: 'Problema',
            text: 'Ex.: Descreva o local e o problema encontrado.',
          }),
          createFieldValueBlock({
            fieldId: 'tpl-val-1',
            label: 'Orçamento',
            amountCents: 0,
            unit: 'BRL',
          }),
          createFieldTableBlock({
            fieldId: 'tpl-tbl-1',
            label: 'Fornecedores',
            columns: ['Fornecedor', 'Valor'],
            rows: [['Ex.: Empresa A', 'R$ 1.000,00']],
          }),
          createAuthorNameBlock('Fundador'),
          createTimestampBlock(nowMs + 1000),
        ],
      },
      founder.priv,
    );

    const tplV1Doc = await unpackAndVerifyDocument(tplV1Bytes);
    expect(getDocumentUniverse(tplV1Doc)).toBe('stze');
    expect(tplV1Doc.docType).toBe(DocType.PROPOSAL_TEMPLATE);

    const tplV1Id = calculateDocId(tplV1Bytes);
    const tplV2Bytes = await packDocument(
      {
        docType: DocType.PROPOSAL_TEMPLATE,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock(tplScope),
          createCategoryHashBlock(tplCatId),
          createParentHashBlock(tplV1Id),
          createTitleBlock('Modelo de Obra Predial com Garantia'),
          createBodyBlock('Inclui campo obrigatório de garantia e laudo.'),
          createFieldTextBlock({
            fieldId: 'tpl-txt-1',
            label: 'Problema',
            text: 'Ex.: Descreva o local e o problema encontrado.',
          }),
          createFieldLinkBlock({
            fieldId: 'tpl-lnk-1',
            label: 'Laudo Técnico',
            url: 'https://exemplo.com/laudo.pdf',
          }),
          createAuthorNameBlock('Alice'),
          createTimestampBlock(nowMs + 2000),
        ],
      },
      alice.priv,
    );

    const tplV2Doc = await unpackAndVerifyDocument(tplV2Bytes);
    expect(getDocumentUniverse(tplV2Doc)).toBe('stze');
    expect(readFieldLinkBlock(tplV2Doc.blocks.find((b) => b.tag === Tag.FIELD_LINK)!).url).toBe(
      'https://exemplo.com/laudo.pdf',
    );

    const tplV2Id = calculateDocId(tplV2Bytes);
    const pickTplBytes = await packDocument(
      {
        docType: DocType.PICK,
        authorPub: alice.pub,
        seq: 2,
        blocks: [
          createScopeBlock(tplScope),
          createPickTargetBlock(tplV2Id),
          createTimestampBlock(nowMs + 3000),
        ],
      },
      alice.priv,
    );
    const pickTplDoc = await unpackAndVerifyDocument(pickTplBytes);
    expect(getDocumentUniverse(pickTplDoc)).toBe('memb');

    const subjWithTplBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 11,
        blocks: [
          createScopeBlock(`${communityId}/reforma-fachada`),
          createConfigKindBlock(ConfigKind.SUBJECT),
          createTitleBlock('Reforma da Fachada'),
          createBodyBlock('Abertura de assunto com modelo sugerido.'),
          createDeliberationModeBlock(DeliberationMode.QUORUM),
          createTemplateHashBlock(tplV2Id),
          createTimestampBlock(nowMs + 4000),
        ],
      },
      founder.priv,
    );
    const subjWithTplDoc = await unpackAndVerifyDocument(subjWithTplBytes);
    const readTplHash = readTemplateHashBlock(
      subjWithTplDoc.blocks.find((b) => b.tag === Tag.TEMPLATE_HASH)!,
    );
    expect(Buffer.from(readTplHash).toString('hex')).toBe(Buffer.from(tplV2Id).toString('hex'));

    const subjId = calculateDocId(subjWithTplBytes);
    const tplFromSubjBytes = await packDocument(
      {
        docType: DocType.PROPOSAL_TEMPLATE,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock(tplScope),
          createCategoryHashBlock(tplCatId),
          createSubjectHashBlock(subjId),
          createTitleBlock('Modelo Reforma Fachada'),
          createFieldTextBlock({
            fieldId: 'tpl-fachada-1',
            label: 'Escopo',
            text: 'Ex.: Descreva a etapa.',
          }),
          createTimestampBlock(nowMs + 5000),
        ],
      },
      alice.priv,
    );
    const tplFromSubjDoc = await unpackAndVerifyDocument(tplFromSubjBytes);
    const readSubjHash = readSubjectHashBlock(
      tplFromSubjDoc.blocks.find((b) => b.tag === Tag.SUBJECT_HASH)!,
    );
    expect(Buffer.from(readSubjHash).toString('hex')).toBe(Buffer.from(subjId).toString('hex'));

    expect(() => createTemplateHashBlock(new Uint8Array(16))).toThrow();
    expect(() => createSubjectHashBlock(new Uint8Array(16))).toThrow();
  });

  it('empacota e valida sociedade com investimentos .invt aprovados, revisão e resgate', async () => {
    const founder = await makeKeyPair();
    const alice = await makeKeyPair();
    const bob = await makeKeyPair();
    const communityId = 'coop-oficina-01';
    const nowMs = 1_760_000_300_000;

    // 1. .cmnt habilitando .invt com quórum específico opcional
    const cmntBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createTitleBlock('Cooperativa Oficina'),
          createBodyBlock('1 unidade = 100 reais. Saída mediante resgate aprovado.'),
          createQuorumPctBlock(51),
          createInactivityDaysBlock(30),
          createInvitePolicyBlock(InvitePolicy.ANY_ACTIVE_MEMBER),
          createInvtEnabledBlock(true),
          createInvtQuorumPctBlock(60),
          createTimestampBlock(nowMs),
        ],
      },
      founder.priv,
    );
    const cmntDoc = await unpackAndVerifyDocument(cmntBytes);
    expect(getDocumentUniverse(cmntDoc)).toBe('cmnt');
    expect(readInvtEnabledBlock(cmntDoc.blocks.find((b) => b.tag === Tag.INVT_ENABLED)!)).toBe(
      true,
    );
    expect(readInvtQuorumPctBlock(cmntDoc.blocks.find((b) => b.tag === Tag.INVT_QUORUM_PCT)!)).toBe(
      60,
    );

    // 2. Aporte .invt (CONTRIBUTION) + revisão pré-aprovação com PARENT_HASH
    const invtV1Bytes = await packDocument(
      {
        docType: DocType.INVESTMENT,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createTitleBlock('Tornearia CNC usada'),
          createBodyBlock('Rascunho inicial de 55 unidades.'),
          createInvtOperationBlock(InvestmentOperation.CONTRIBUTION),
          createInvtUnitsBlock(55),
          createAuthorNameBlock('Alice'),
          createTimestampBlock(nowMs + 1000),
        ],
      },
      alice.priv,
    );
    const invtV1Id = calculateDocId(invtV1Bytes);

    const invtBytes = await packDocument(
      {
        docType: DocType.INVESTMENT,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createParentHashBlock(invtV1Id),
          createTitleBlock('Tornearia CNC usada (corrigida)'),
          createBodyBlock('Compra combinada por R$ 5.000 = 50 unidades.'),
          createInvtOperationBlock(InvestmentOperation.CONTRIBUTION),
          createInvtUnitsBlock(50),
          createAuthorNameBlock('Alice'),
          createTimestampBlock(nowMs + 1500),
        ],
      },
      alice.priv,
    );
    const invtDoc = await unpackAndVerifyDocument(invtBytes);
    expect(getDocumentUniverse(invtDoc)).toBe('invt');
    expect(readInvtOperationBlock(invtDoc.blocks.find((b) => b.tag === Tag.INVT_OPERATION)!)).toBe(
      InvestmentOperation.CONTRIBUTION,
    );
    expect(readInvtUnitsBlock(invtDoc.blocks.find((b) => b.tag === Tag.INVT_UNITS)!)).toBe(50);

    const invtId = calculateDocId(invtBytes);

    // 3. Resgate .invt em nome de terceiro (REDEMPTION + INVT_INVESTOR_PUB)
    const redemptionBytes = await packDocument(
      {
        docType: DocType.INVESTMENT,
        authorPub: founder.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createTitleBlock('Resgate parcial de Alice'),
          createBodyBlock('Devolução de 20 unidades acordada na assembleia.'),
          createInvtOperationBlock(InvestmentOperation.REDEMPTION),
          createInvtUnitsBlock(20),
          createInvtInvestorPubBlock(alice.pub),
          createTimestampBlock(nowMs + 2000),
        ],
      },
      founder.priv,
    );
    const redemptionDoc = await unpackAndVerifyDocument(redemptionBytes);
    expect(getDocumentUniverse(redemptionDoc)).toBe('invt');
    expect(
      readInvtInvestorPubBlock(redemptionDoc.blocks.find((b) => b.tag === Tag.INVT_INVESTOR_PUB)!),
    ).toEqual(alice.pub);
    const redemptionId = calculateDocId(redemptionBytes);

    // 4. Apoios atingindo quórum de 60% (2 de 3 membros: founder + bob) e retirada explícita
    const supportFounderBytes = await packDocument(
      {
        docType: DocType.INVESTMENT_PICK,
        authorPub: founder.pub,
        seq: 2,
        blocks: [
          createScopeBlock(communityId),
          createPickTargetBlock(invtId),
          createInvtPickActionBlock(InvestmentPickAction.SUPPORT),
          createTimestampBlock(nowMs + 3000),
        ],
      },
      founder.priv,
    );
    const supportBobBytes = await packDocument(
      {
        docType: DocType.INVESTMENT_PICK,
        authorPub: bob.pub,
        seq: 2,
        blocks: [
          createScopeBlock(communityId),
          createPickTargetBlock(invtId),
          createInvtPickActionBlock(InvestmentPickAction.SUPPORT),
          createTimestampBlock(nowMs + 3500),
        ],
      },
      bob.priv,
    );
    const supportRedemptionBobBytes = await packDocument(
      {
        docType: DocType.INVESTMENT_PICK,
        authorPub: bob.pub,
        seq: 3,
        blocks: [
          createScopeBlock(communityId),
          createPickTargetBlock(redemptionId),
          createInvtPickActionBlock(InvestmentPickAction.SUPPORT),
          createTimestampBlock(nowMs + 3700),
        ],
      },
      bob.priv,
    );
    const supportDoc = await unpackAndVerifyDocument(supportFounderBytes);
    expect(getDocumentUniverse(supportDoc)).toBe('memb');
    expect(
      readInvtPickActionBlock(supportDoc.blocks.find((b) => b.tag === Tag.INVT_PICK_ACTION)!),
    ).toBe(InvestmentPickAction.SUPPORT);
    expect(getDocumentUniverse(await unpackAndVerifyDocument(supportBobBytes))).toBe('memb');
    expect(getDocumentUniverse(await unpackAndVerifyDocument(supportRedemptionBobBytes))).toBe(
      'memb',
    );

    const withdrawBytes = await packDocument(
      {
        docType: DocType.INVESTMENT_PICK,
        authorPub: founder.pub,
        seq: 3,
        blocks: [
          createScopeBlock(communityId),
          createPickTargetBlock(invtId),
          createInvtPickActionBlock(InvestmentPickAction.WITHDRAW),
          createTimestampBlock(nowMs + 4000),
        ],
      },
      founder.priv,
    );
    const withdrawDoc = await unpackAndVerifyDocument(withdrawBytes);
    expect(
      readInvtPickActionBlock(withdrawDoc.blocks.find((b) => b.tag === Tag.INVT_PICK_ACTION)!),
    ).toBe(InvestmentPickAction.WITHDRAW);

    // 5. Rejeições esperadas para blocos inválidos
    expect(() => createInvtUnitsBlock(0)).toThrow();
    expect(() => createInvtUnitsBlock(1.5)).toThrow();
    await expect(
      packDocument(
        {
          docType: DocType.INVESTMENT,
          authorPub: alice.pub,
          seq: 2,
          blocks: [
            createScopeBlock(communityId),
            createTitleBlock('Sequência inválida'),
            createInvtOperationBlock(InvestmentOperation.CONTRIBUTION),
            createInvtUnitsBlock(10),
            createTimestampBlock(nowMs + 5000),
          ],
        },
        alice.priv,
      ),
    ).rejects.toThrow(/seq = 1/);
  });

  it('empacota e valida FIELD_MEDIA, MEDIA_SERVER_URL e MEDIA_ORPHAN_DAYS', async () => {
    const founder = await makeKeyPair();
    const alice = await makeKeyPair();
    const communityId = 'bairro-sul-media';
    const nowMs = 1_760_000_400_000;
    const sampleSha = 'a'.repeat(64);
    const samplePdfSha = '0123456789abcdef'.repeat(4);

    // 1. .cmnt com configuração opcional de mídia e dias para limpeza de órfãos
    const cmntBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createTitleBlock('Bairro Sul'),
          createBodyBlock('Comunidade com servidor próprio de mídia.'),
          createQuorumPctBlock(51),
          createMediaServerUrlBlock('https://media.bairrosul.org'),
          createMediaOrphanDaysBlock(30),
          createTimestampBlock(nowMs),
        ],
      },
      founder.priv,
    );
    const cmntDoc = await unpackAndVerifyDocument(cmntBytes);
    expect(
      readMediaServerUrlBlock(cmntDoc.blocks.find((b) => b.tag === Tag.MEDIA_SERVER_URL)!),
    ).toBe('https://media.bairrosul.org');
    expect(
      readMediaOrphanDaysBlock(cmntDoc.blocks.find((b) => b.tag === Tag.MEDIA_ORPHAN_DAYS)!),
    ).toBe(30);

    // 2. Proposta .stze referenciando imagem WebP e documento PDF via FIELD_MEDIA
    const propBytes = await packDocument(
      {
        docType: DocType.PROPOSAL,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock(`${communityId}/portao`),
          createTitleBlock('Troca do motor do portão'),
          createFieldMediaBlock({
            fieldId: 'med-foto-1',
            label: 'Foto do portão atual',
            sha256: sampleSha.toUpperCase(),
            mimeType: 'image/webp',
            sizeBytes: 145_000,
          }),
          createFieldMediaBlock({
            fieldId: 'med-orc-1',
            label: 'Orçamento assinado.pdf',
            sha256: samplePdfSha,
            mimeType: 'application/pdf',
            sizeBytes: 1_850_000,
          }),
          createFieldMediaBlock({
            fieldId: 'med-csv-1',
            label: 'Dataset experimental.csv',
            sha256: samplePdfSha,
            mimeType: 'text/csv',
            sizeBytes: 2_097_152,
          }),
          createFieldMediaBlock({
            fieldId: 'med-png-1',
            label: 'Gráfico em alta resolução.png',
            sha256: sampleSha,
            mimeType: 'image/png',
            sizeBytes: 1_900_000,
          }),
          createFieldMediaBlock({
            fieldId: 'med-bib-1',
            label: 'Referências.bib',
            sha256: samplePdfSha,
            mimeType: 'application/x-bibtex',
            sizeBytes: 120_000,
          }),
          createTimestampBlock(nowMs + 1000),
        ],
      },
      alice.priv,
    );
    const propDoc = await unpackAndVerifyDocument(propBytes);
    const mediaBlocks = propDoc.blocks
      .filter((b) => b.tag === Tag.FIELD_MEDIA)
      .map(readFieldMediaBlock);
    expect(mediaBlocks).toEqual([
      {
        fieldId: 'med-foto-1',
        label: 'Foto do portão atual',
        sha256: sampleSha,
        mimeType: 'image/webp',
        sizeBytes: 145_000,
      },
      {
        fieldId: 'med-orc-1',
        label: 'Orçamento assinado.pdf',
        sha256: samplePdfSha,
        mimeType: 'application/pdf',
        sizeBytes: 1_850_000,
      },
      {
        fieldId: 'med-csv-1',
        label: 'Dataset experimental.csv',
        sha256: samplePdfSha,
        mimeType: 'text/csv',
        sizeBytes: 2_097_152,
      },
      {
        fieldId: 'med-png-1',
        label: 'Gráfico em alta resolução.png',
        sha256: sampleSha,
        mimeType: 'image/png',
        sizeBytes: 1_900_000,
      },
      {
        fieldId: 'med-bib-1',
        label: 'Referências.bib',
        sha256: samplePdfSha,
        mimeType: 'application/x-bibtex',
        sizeBytes: 120_000,
      },
    ]);

    // 3. Rejeições de limites estritos
    expect(() =>
      createFieldMediaBlock({
        fieldId: 'm1',
        label: 'Foto',
        sha256: 'xyz',
        mimeType: 'image/webp',
        sizeBytes: 1000,
      }),
    ).toThrow();
    expect(() =>
      createFieldMediaBlock({
        fieldId: 'm2',
        label: 'Foto pesada',
        sha256: sampleSha,
        mimeType: 'image/webp',
        sizeBytes: 512_001,
      }),
    ).toThrow();
    expect(() =>
      createFieldMediaBlock({
        fieldId: 'm3',
        label: 'PDF pesado',
        sha256: samplePdfSha,
        mimeType: 'application/pdf',
        sizeBytes: 2_097_153,
      }),
    ).toThrow();
    expect(() => createMediaOrphanDaysBlock(0)).toThrow();
    expect(() => createMediaOrphanDaysBlock(366)).toThrow();
    expect(() => createMediaServerUrlBlock('ftp://invalido.com')).toThrow();
  });

  it('empacota e valida métricas decimais (FIELD_METRIC) e citações (FIELD_CITATION)', async () => {
    const alice = await makeKeyPair();
    const nowMs = 1_760_000_500_000;
    const originHash = 'b'.repeat(64);

    const propBytes = await packDocument(
      {
        docType: DocType.PROPOSAL,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock('pesquisa-clinica/ensaio-alpha'),
          createTitleBlock('Replicação com métrica decimal e citação'),
          createFieldMetricBlock({
            fieldId: 'met-pval',
            label: 'p-valor do desfecho primário',
            value: 0.00042,
            uncertainty: 0.00005,
            unit: 'p',
          }),
          createFieldMetricBlock({
            fieldId: 'met-temp',
            label: 'Temperatura média',
            value: -12.375,
            unit: '°C',
          }),
          createFieldCitationBlock({
            fieldId: 'cit-1',
            label: 'Estudo original',
            relation: CitationRelation.REPLICATES,
            targetDocIdHex: originHash.toUpperCase(),
            reference: 'DOI: 10.1038/s41586-026-00001-x',
            url: 'https://doi.org/10.1038/s41586-026-00001-x',
          }),
          createFieldCitationBlock({
            fieldId: 'cit-2',
            label: 'Preprint de apoio',
            relation: CitationRelation.EXTENDS,
            reference: 'arXiv:2601.01234',
          }),
          createTimestampBlock(nowMs),
        ],
      },
      alice.priv,
    );

    const doc = await unpackAndVerifyDocument(propBytes);
    const metrics = doc.blocks.filter((b) => b.tag === Tag.FIELD_METRIC).map(readFieldMetricBlock);
    expect(metrics).toEqual([
      {
        fieldId: 'met-pval',
        label: 'p-valor do desfecho primário',
        value: 0.00042,
        uncertainty: 0.00005,
        unit: 'p',
      },
      {
        fieldId: 'met-temp',
        label: 'Temperatura média',
        value: -12.375,
        unit: '°C',
      },
    ]);

    const citations = doc.blocks
      .filter((b) => b.tag === Tag.FIELD_CITATION)
      .map(readFieldCitationBlock);
    expect(citations).toEqual([
      {
        fieldId: 'cit-1',
        label: 'Estudo original',
        relation: CitationRelation.REPLICATES,
        targetDocIdHex: originHash,
        reference: 'DOI: 10.1038/s41586-026-00001-x',
        url: 'https://doi.org/10.1038/s41586-026-00001-x',
      },
      {
        fieldId: 'cit-2',
        label: 'Preprint de apoio',
        relation: CitationRelation.EXTENDS,
        reference: 'arXiv:2601.01234',
      },
    ]);

    expect(() =>
      createFieldMetricBlock({
        fieldId: 'm-nan',
        label: 'Inválido',
        value: Number.NaN,
        unit: 'mg',
      }),
    ).toThrow();
    expect(() =>
      createFieldMetricBlock({
        fieldId: 'm-neg-unc',
        label: 'Incerteza negativa',
        value: 1.5,
        uncertainty: -0.1,
        unit: 'mg',
      }),
    ).toThrow();
    expect(() =>
      createFieldCitationBlock({
        fieldId: 'c-empty',
        label: 'Sem destino',
        relation: CitationRelation.CITES,
        reference: '',
      }),
    ).toThrow();
  });

  it('empacota INVITE_ENDORSEMENTS (56) sem teto artificial e múltiplos INVITE_ENDORSEMENT no MEMB_JOIN', async () => {
    const founder = await makeKeyPair();
    const endorserA = await makeKeyPair();
    const endorserB = await makeKeyPair();
    const guest = await makeKeyPair();
    const communityId = 'comunidade-endossos';
    const nowMs = 1_760_000_600_000;

    const cmntBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createTitleBlock('Comunidade Endossos Livres'),
          createBodyBlock('Estatuto de teste com 25 endossos.'),
          createQuorumPctBlock(51),
          createInvitePolicyBlock(InvitePolicy.ANY_ACTIVE_MEMBER),
          createInviteEndorsementsBlock(25),
          createTimestampBlock(nowMs),
        ],
      },
      founder.priv,
    );
    const cmntDoc = await unpackAndVerifyDocument(cmntBytes);
    expect(
      readInviteEndorsementsBlock(cmntDoc.blocks.find((b) => b.tag === Tag.INVITE_ENDORSEMENTS)!),
    ).toBe(25);
    expect(() => createInviteEndorsementsBlock(0)).not.toThrow();
    expect(() => createInviteEndorsementsBlock(-1)).toThrow();

    const proof = await createSignedInvite({
      communityId,
      inviterPub: founder.pub,
      inviterPrivateKey: founder.priv,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + 3_600_000,
      nonce: 77,
    });
    const endA = await endorseSignedInvite({
      communityId,
      proofBytes: proof,
      endorserPub: endorserA.pub,
      endorserPrivateKey: endorserA.priv,
    });
    const endB = await endorseSignedInvite({
      communityId,
      proofBytes: proof,
      endorserPub: endorserB.pub,
      endorserPrivateKey: endorserB.priv,
    });

    const joinBytes = await packDocument(
      {
        docType: DocType.MEMB_JOIN,
        authorPub: guest.pub,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createInviteProofBlock(proof),
          createInviteEndorsementBlock(endA),
          createInviteEndorsementBlock(endB),
          createTimestampBlock(nowMs + 1000),
        ],
      },
      guest.priv,
    );
    const joinDoc = await unpackAndVerifyDocument(joinBytes);
    const endorsements = joinDoc.blocks
      .filter((b) => b.tag === Tag.INVITE_ENDORSEMENT)
      .map(readInviteEndorsementBlock);
    expect(endorsements).toHaveLength(2);
  });

  it('empacota e valida bloco de resumo (FIELD_SUMMARY) em texto puro até 512 bytes', async () => {
    const alice = await makeKeyPair();
    const summaryText =
      'Reduz o custo em 28% usando fornecedor local e mantém garantia de 24 meses.';

    const propBytes = await packDocument(
      {
        docType: DocType.PROPOSAL,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock('cmnt-1/subj-1'),
          createTitleBlock('Proposta com resumo executivo'),
          createFieldSummaryBlock({ fieldId: 'sum-1', text: summaryText }),
          createTimestampBlock(Date.now()),
        ],
      },
      alice.priv,
    );

    const doc = await unpackAndVerifyDocument(propBytes);
    const summaries = doc.blocks
      .filter((b) => b.tag === Tag.FIELD_SUMMARY)
      .map(readFieldSummaryBlock);
    expect(summaries).toEqual([{ fieldId: 'sum-1', text: summaryText }]);

    expect(() => createFieldSummaryBlock({ fieldId: 'sum-empty', text: '' })).toThrow();
    expect(() => createFieldSummaryBlock({ fieldId: 'sum-big', text: 'a'.repeat(513) })).toThrow();
  });

  it('empacota e valida MEMB_PROFILE com AUTHOR_AVATAR, CONTACT_EMAIL e CONTACT_PHONE', async () => {
    const alice = await makeKeyPair();
    const avatarSha = 'a'.repeat(64);
    const email = 'alice@comunidade.org';
    const phone = '+55 11 99999-0000';

    const profileBytes = await packDocument(
      {
        docType: DocType.MEMB_PROFILE,
        authorPub: alice.pub,
        seq: 1,
        blocks: [
          createScopeBlock('cmnt-1'),
          createAuthorNameBlock('Alice'),
          createAuthorAvatarBlock(avatarSha),
          createContactEmailBlock(email),
          createContactPhoneBlock(phone),
          createTimestampBlock(Date.now()),
        ],
      },
      alice.priv,
    );

    const doc = await unpackAndVerifyDocument(profileBytes);
    expect(doc.docType).toBe(DocType.MEMB_PROFILE);
    const avatarBlock = doc.blocks.find((b) => b.tag === Tag.AUTHOR_AVATAR)!;
    const emailBlock = doc.blocks.find((b) => b.tag === Tag.CONTACT_EMAIL)!;
    const phoneBlock = doc.blocks.find((b) => b.tag === Tag.CONTACT_PHONE)!;
    expect(Buffer.from(avatarBlock.value).toString('hex')).toBe(avatarSha);
    expect(new TextDecoder().decode(emailBlock.value)).toBe(email);
    expect(new TextDecoder().decode(phoneBlock.value)).toBe(phone);

    expect(() => createAuthorAvatarBlock('xyz')).toThrow();
    expect(() => createContactEmailBlock('sem-arroba')).toThrow();
    expect(() => createContactEmailBlock('a<script>@b.com')).toThrow();
    expect(() => createContactPhoneBlock('abc')).toThrow();
  });
});
