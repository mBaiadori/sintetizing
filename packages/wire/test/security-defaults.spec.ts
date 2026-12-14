import * as ed from '@noble/ed25519';
import { describe, expect, it } from 'vitest';
import {
  AdvancedParamId,
  COMMUNITY_ADVANCED_DEFAULTS,
  ConfigKind,
  createAdvancedParamBlock,
  createAdvancedParamBlocks,
  createBodyBlock,
  createConfigKindBlock,
  createQuorumPctBlock,
  createScopeBlock,
  createTimestampBlock,
  createTitleBlock,
  DocType,
  extractAdvancedParamsPatch,
  getDefaultCommunityAdvancedParams,
  packDocument,
  PROTOCOL_INVARIANTS,
  readAdvancedParamBlock,
  RELAY_INFRA_DEFAULTS,
  resolveCommunityAdvancedParams,
  Tag,
  unpackAndVerifyDocument,
} from '../src/index.js';

async function makeKeyPair(): Promise<{ priv: Uint8Array; pub: Uint8Array }> {
  const priv = ed.utils.randomPrivateKey();
  const pub = await ed.getPublicKeyAsync(priv);
  return { priv, pub };
}

describe('Constantes centrais de segurança e Tag.ADVANCED_PARAM (46)', () => {
  it('expõe invariantes, cold start da comunidade e defaults físicos do relay', () => {
    const defaults = getDefaultCommunityAdvancedParams();
    expect(PROTOCOL_INVARIANTS.HEADER_SIZE).toBe(102);
    expect(defaults.maxClockSkewSec).toBe(COMMUNITY_ADVANCED_DEFAULTS.maxClockSkewSec.defaultValue);
    expect(defaults.epochDays).toBe(30);
    expect(defaults.maxSubjectsPerEpoch).toBe(20);
    expect(defaults.bootstrapMaxMembers).toBe(10);
    expect(RELAY_INFRA_DEFAULTS.maxConnectionsPerIp).toBeGreaterThan(0);
    expect(RELAY_INFRA_DEFAULTS.maxBytesPerMinPerIp).toBeGreaterThan(0);
  });

  it('empacota, assina e decodifica ADVANCED_PARAM em .cmnt com 6 bytes por bloco', async () => {
    const founder = await makeKeyPair();
    const nowMs = 1_760_000_500_000;

    const advBlocks = createAdvancedParamBlocks({
      maxClockSkewSec: 600,
      maxSubjectsPerEpoch: 40,
      epochDays: 45,
    });
    expect(advBlocks).toHaveLength(3);
    for (const b of advBlocks) {
      expect(b.tag).toBe(Tag.ADVANCED_PARAM);
      expect(b.value.length).toBe(6);
    }

    const cmntBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: founder.pub,
        seq: 1,
        blocks: [
          createScopeBlock('comunidade-segura'),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createTitleBlock('Comunidade Segura'),
          createBodyBlock('Estatuto com parâmetros avançados customizados.'),
          createQuorumPctBlock(51),
          ...advBlocks,
          createTimestampBlock(nowMs),
        ],
      },
      founder.priv,
    );

    const decoded = await unpackAndVerifyDocument(cmntBytes);
    const patch = extractAdvancedParamsPatch(decoded.blocks);
    expect(patch).toEqual({
      maxClockSkewSec: 600,
      maxSubjectsPerEpoch: 40,
      epochDays: 45,
    });

    // Cold Start -> v1 -> v2 (herança determinística)
    const v1Effective = resolveCommunityAdvancedParams(getDefaultCommunityAdvancedParams(), patch);
    expect(v1Effective.maxClockSkewSec).toBe(600);
    expect(v1Effective.maxSubjectsPerEpoch).toBe(40);
    expect(v1Effective.epochDays).toBe(45);
    expect(v1Effective.maxProposalsPerEpoch).toBe(
      COMMUNITY_ADVANCED_DEFAULTS.maxProposalsPerEpoch.defaultValue,
    );

    const v2Effective = resolveCommunityAdvancedParams(v1Effective, {
      maxProposalsPerEpoch: 120,
    });
    expect(v2Effective.maxSubjectsPerEpoch).toBe(40);
    expect(v2Effective.maxProposalsPerEpoch).toBe(120);
  });

  it('rejeita valores fora dos guardrails [min, max] e tamanho incorreto', () => {
    expect(() => createAdvancedParamBlock('maxSubjectsPerEpoch', 0)).toThrow(/entre 1 e 200/);
    expect(() => createAdvancedParamBlock('maxClockSkewSec', 999_999)).toThrow(/entre 60 e 3600/);

    // Bloco forjado com valor abaixo do mínimo
    const badBytes = new Uint8Array(6);
    const view = new DataView(badBytes.buffer);
    view.setUint16(0, AdvancedParamId.EPOCH_DAYS, false);
    view.setUint32(2, 1, false); // mínimo é 7
    expect(() => readAdvancedParamBlock({ tag: Tag.ADVANCED_PARAM, value: badBytes })).toThrow(
      /fora da faixa/,
    );

    // Tamanho diferente de 6 bytes
    expect(() =>
      readAdvancedParamBlock({ tag: Tag.ADVANCED_PARAM, value: new Uint8Array(4) }),
    ).toThrow(/exatamente 6 bytes/);
  });

  it('preserva forward compatibility ignorando paramId futuro desconhecido', () => {
    const futureBytes = new Uint8Array(6);
    const view = new DataView(futureBytes.buffer);
    view.setUint16(0, 999, false);
    view.setUint32(2, 42, false);

    const parsed = readAdvancedParamBlock({ tag: Tag.ADVANCED_PARAM, value: futureBytes });
    expect(parsed).toEqual({ paramId: 999, key: null, value: 42 });
    expect(extractAdvancedParamsPatch([{ tag: Tag.ADVANCED_PARAM, value: futureBytes }])).toEqual(
      {},
    );
  });

  it('expõe defaults de organização (15% quórum e cota 10/época) e valida ORG_SUGGESTION', async () => {
    const defaults = getDefaultCommunityAdvancedParams();
    expect(defaults.orgQuorumPct).toBe(15);
    expect(defaults.maxOrgActionsPerEpoch).toBe(10);

    const { createOrgActionBlock, createSubjectHashBlock, OrgAction, readOrgActionBlock } =
      await import('../src/index.js');
    const author = await makeKeyPair();
    const subjectId = new Uint8Array(32).fill(0xab);

    const sugBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: author.pub,
        seq: 1,
        blocks: [
          createScopeBlock('comunidade-segura/org/subj/ab'),
          createConfigKindBlock(ConfigKind.ORG_SUGGESTION),
          createOrgActionBlock(OrgAction.MOVE_SUBJECT),
          createSubjectHashBlock(subjectId),
          createTitleBlock('Mover para Infraestrutura'),
          createTimestampBlock(1_760_000_600_000),
        ],
      },
      author.priv,
    );

    const decoded = await unpackAndVerifyDocument(sugBytes);
    const actionBlock = decoded.blocks.find((b) => b.tag === Tag.ORG_ACTION);
    expect(actionBlock).toBeDefined();
    expect(readOrgActionBlock(actionBlock!)).toBe(OrgAction.MOVE_SUBJECT);
  });
});
