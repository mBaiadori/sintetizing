import assert from 'node:assert/strict';
import test from 'node:test';
import { CitationRelation } from '@sintetizing/wire';
import { buildProposalToc, findProposalBacklinks } from '../dist/index.js';

function makeProposal(docIdHex, title, fields) {
  return {
    docIdHex,
    scope: 'subj-1',
    title,
    body: '',
    fields,
    authorPubHex: 'b'.repeat(64),
    authorName: 'Alice',
    parentHashHex: null,
    timestampMs: 1_700_000_000_000,
    deadlineUnixSeconds: null,
    deliberationMode: 0,
    quorumPct: 50,
    requiredVotes: 2,
    status: 'OPEN',
    isVotingOpen: true,
    supersededByDocIdHex: null,
    contentHashHex: docIdHex,
    duplicateOfDocIdHex: null,
    pickCount: 1,
    supporterPubs: ['b'.repeat(64)],
  };
}

test('buildProposalToc gera níveis hierárquicos a partir de SUBTITLE, ARTICLE, TEXT e TABLE', () => {
  const toc = buildProposalToc(
    [
      { kind: 'SUMMARY', fieldId: 'sum1', label: 'Resumo', text: 'Resumo executivo' },
      { kind: 'SUBTITLE', fieldId: 'sub1', label: '1. Escopo' },
      { kind: 'TEXT', fieldId: 'txt1', label: 'Descrição', text: 'Texto genérico' },
      { kind: 'TEXT', fieldId: 'txt2', label: 'Justificativa Técnica', text: 'Detalhes...' },
      {
        kind: 'ARTICLE',
        fieldId: 'art1',
        label: 'Art. 1',
        articleNum: 1,
        text: 'Fica aprovado...',
      },
      {
        kind: 'TABLE',
        fieldId: 'tbl1',
        label: 'Cronograma',
        columns: ['Etapa', 'Prazo'],
        rows: [['Fase 1', '10 dias']],
      },
      { kind: 'VALUE', fieldId: 'val1', label: 'Total', amountCents: 1000, unit: 'BRL' },
    ],
    { hasBacklinks: true },
  );

  assert.deepEqual(
    toc.map((entry) => ({
      anchorId: entry.anchorId,
      level: entry.level,
      label: entry.label,
    })),
    [
      { anchorId: 'proposal-field-sub1', level: 1, label: '1. Escopo' },
      { anchorId: 'proposal-field-txt2', level: 2, label: 'Justificativa Técnica' },
      { anchorId: 'proposal-field-art1', level: 2, label: 'Artigo 1' },
      { anchorId: 'proposal-field-tbl1', level: 2, label: 'Cronograma' },
      { anchorId: 'proposal-backlinks', level: 1, label: 'Referenciada por' },
    ],
  );
});

test('buildProposalToc promove itens para nível 1 quando não há SUBTITLE', () => {
  const toc = buildProposalToc([
    { kind: 'ARTICLE', fieldId: 'art1', label: 'Art. 1', articleNum: 1, text: 'Regra 1' },
    { kind: 'ARTICLE', fieldId: 'art2', label: 'Art. 2', articleNum: 2, text: 'Regra 2' },
  ]);

  assert.equal(toc.length, 2);
  assert.equal(toc[0]?.level, 1);
  assert.equal(toc[1]?.level, 1);
});

test('findProposalBacklinks localiza propostas citantes e deduplica por origem e relação', () => {
  const targetId = 'a'.repeat(64);
  const pTarget = makeProposal(targetId, 'Proposta Base', []);
  const pCiting = makeProposal('c'.repeat(64), 'Emenda 1', [
    {
      kind: 'CITATION',
      fieldId: 'cit1',
      label: 'Estende base',
      relation: CitationRelation.EXTENDS,
      reference: '',
      targetDocIdHex: targetId.toUpperCase(),
    },
    {
      kind: 'CITATION',
      fieldId: 'cit2',
      label: 'Duplicada mesma relação',
      relation: CitationRelation.EXTENDS,
      reference: '',
      targetDocIdHex: targetId,
    },
    {
      kind: 'CITATION',
      fieldId: 'cit3',
      label: 'Contesta item 2',
      relation: CitationRelation.REFUTES,
      reference: '',
      targetDocIdHex: targetId,
    },
  ]);

  const backlinks = findProposalBacklinks(targetId, [pTarget, pCiting]);
  assert.equal(backlinks.length, 2);
  assert.equal(backlinks[0]?.sourceProposal.docIdHex, 'c'.repeat(64));
  assert.equal(backlinks[0]?.relation, CitationRelation.EXTENDS);
  assert.equal(backlinks[1]?.relation, CitationRelation.REFUTES);
});
