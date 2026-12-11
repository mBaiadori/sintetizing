import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import {
  analyzeProposalDraftSimilarity,
  buildLexicalCorpus,
  computeProposalContentHash,
  extractProposalSearchSignature,
  searchLexicalCorpus,
} from '../dist/index.js';

function makeProposal(overrides) {
  const fields = overrides.fields ?? [
    { kind: 'TEXT', fieldId: 'f1', label: 'Descrição', text: 'Instalar motor rápido no portão.' },
  ];
  const scope = overrides.scope ?? 'subj-1';
  const title = overrides.title ?? 'Troca do motor do portão';
  const deadlineUnixSeconds = overrides.deadlineUnixSeconds ?? null;
  return {
    docIdHex: overrides.docIdHex ?? 'a'.repeat(64),
    scope,
    title,
    body: overrides.body ?? '',
    fields,
    authorPubHex: 'b'.repeat(64),
    authorName: 'Ana',
    parentHashHex: null,
    timestampMs: 1_700_000_000_000,
    deadlineUnixSeconds,
    deliberationMode: 'QUORUM',
    quorumPct: 50,
    requiredVotes: 5,
    status: overrides.isVotingOpen === false ? 'EXPIRED' : 'OPEN',
    isVotingOpen: overrides.isVotingOpen ?? true,
    supersededByDocIdHex: null,
    contentHashHex: computeProposalContentHash({
      scope,
      title,
      fields,
      deadlineUnixSeconds,
    }),
    duplicateOfDocIdHex: null,
    pickCount: 3,
    supporterPubs: [],
  };
}

test('normaliza acentos, plurais e erros leves de digitação em assuntos', () => {
  const corpus = buildLexicalCorpus([
    {
      id: '1',
      item: { id: '1' },
      title: 'Iluminação das praças centrais',
      body: 'Troca de lâmpadas',
    },
    { id: '2', item: { id: '2' }, title: 'Reforma da piscina infantil', body: 'Azulejos e filtro' },
    {
      id: '3',
      item: { id: '3' },
      title: 'Manutenção do portão da garagem',
      body: 'Troca do motor',
    },
  ]);

  const iluminacao = searchLexicalCorpus(corpus, {
    title: 'Iluminacao da praca central',
    minScore: 0.45,
  });
  assert.equal(iluminacao[0]?.id, '1');
  assert.ok((iluminacao[0]?.percent ?? 0) >= 65);

  const typoPortao = searchLexicalCorpus(corpus, {
    title: 'Manutensao portao garagem',
    minScore: 0.45,
  });
  assert.equal(typoPortao[0]?.id, '3');

  const singleWordTypo = searchLexicalCorpus(corpus, {
    title: 'Iluminasao',
    minScore: 0.45,
  });
  assert.equal(singleWordTypo[0]?.id, '1');
});

test('IDF reduz peso de termos genéricos repetidos na comunidade', () => {
  const entries = [
    { id: '1', item: '1', title: 'Condomínio moradores limpeza da piscina' },
    { id: '2', item: '2', title: 'Condomínio moradores pintura da fachada' },
    { id: '3', item: '3', title: 'Condomínio moradores troca de elevador' },
    { id: '4', item: '4', title: 'Condomínio moradores reserva do salão' },
    { id: '5', item: '5', title: 'Condomínio moradores horário da academia' },
  ];
  const corpus = buildLexicalCorpus(entries);
  const matches = searchLexicalCorpus(corpus, {
    title: 'Condomínio moradores jardim da entrada',
    minScore: 0.55,
  });
  assert.equal(matches.length, 0);
});

test('detecta convergência por referência exata em CITATION e LINK mesmo com títulos diferentes', () => {
  const p1 = makeProposal({
    docIdHex: '1'.repeat(64),
    title: 'Compra de equipamento solar',
    fields: [
      { kind: 'TEXT', fieldId: 'f1', label: 'Detalhes', text: 'Proposta de orçamento A.' },
      {
        kind: 'LINK',
        fieldId: 'f2',
        label: 'Orçamento',
        url: 'https://www.exemplo.org/proposta/solar/?utm_source=chat',
      },
      {
        kind: 'CITATION',
        fieldId: 'f3',
        label: 'Norma',
        relation: 1,
        reference: 'ABNT NBR 16274',
      },
    ],
  });

  const sig1 = extractProposalSearchSignature(p1.fields);
  const corpus = buildLexicalCorpus([
    { id: p1.docIdHex, item: p1, title: p1.title, body: sig1.bodyText, exactKeys: sig1.exactKeys },
  ]);

  const querySig = extractProposalSearchSignature([
    { kind: 'LINK', fieldId: 'q1', label: 'Ref', url: 'http://exemplo.org/proposta/solar' },
  ]);
  const hits = searchLexicalCorpus(corpus, {
    title: 'Instalação fotovoltaica na cobertura',
    body: querySig.bodyText,
    exactKeys: querySig.exactKeys,
    minScore: 0.52,
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.reason, 'SHARED_REFERENCE');
  assert.equal(hits[0]?.sharedReferenceCount, 1);
});

test('analisa ramificações sem alteração, alteração só de título e alteração substantiva', () => {
  const base = makeProposal({
    docIdHex: '1'.repeat(64),
    title: 'Motor Turbo 3s para o portão',
    fields: [
      { kind: 'TEXT', fieldId: 'f1', label: 'Escopo', text: 'Abertura rápida em 3 segundos.' },
      { kind: 'VALUE', fieldId: 'f2', label: 'Custo', amountCents: 145_000, unit: 'BRL' },
    ],
  });
  const sibling = makeProposal({
    docIdHex: '2'.repeat(64),
    title: 'Motor Turbo 3s para o portão com bateria',
    fields: [
      {
        kind: 'TEXT',
        fieldId: 's1',
        label: 'Escopo',
        text: 'Abertura rápida em 3 segundos com nobreak.',
      },
      { kind: 'VALUE', fieldId: 's2', label: 'Custo', amountCents: 165_000, unit: 'BRL' },
    ],
  });

  const unchanged = analyzeProposalDraftSimilarity({
    scope: base.scope,
    title: base.title,
    fields: base.fields,
    deadlineUnixSeconds: base.deadlineUnixSeconds,
    baseProposal: base,
    existingProposals: [base, sibling],
  });
  assert.equal(unchanged.branchChangeKind, 'UNCHANGED_FROM_BASE');
  assert.equal(unchanged.exactOpenDuplicate?.docIdHex, base.docIdHex);

  const titleOnly = analyzeProposalDraftSimilarity({
    scope: base.scope,
    title: 'Motor Turbo 3s para o portão (revisado)',
    fields: base.fields,
    deadlineUnixSeconds: base.deadlineUnixSeconds,
    baseProposal: base,
    existingProposals: [base, sibling],
  });
  assert.equal(titleOnly.branchChangeKind, 'TITLE_ONLY_CHANGE');
  assert.equal(titleOnly.exactOpenDuplicate, null);

  const substantive = analyzeProposalDraftSimilarity({
    scope: base.scope,
    title: base.title,
    fields: [
      base.fields[0],
      { kind: 'VALUE', fieldId: 'f2', label: 'Custo', amountCents: 130_000, unit: 'BRL' },
    ],
    deadlineUnixSeconds: base.deadlineUnixSeconds,
    baseProposal: base,
    existingProposals: [base, sibling],
  });
  assert.equal(substantive.branchChangeKind, 'SUBSTANTIVE_CHANGE');
  assert.ok(substantive.similarProposals.some((m) => m.proposal.docIdHex === sibling.docIdHex));
  assert.ok(!substantive.similarProposals.some((m) => m.proposal.docIdHex === base.docIdHex));
});

test('busca em 5.000 assuntos mantém latência baixa', () => {
  const entries = Array.from({ length: 5000 }, (_, i) => ({
    id: `s-${i}`,
    item: i,
    title: `Assunto comunitário número ${i} sobre infraestrutura ${i % 25 === 0 ? 'portão garagem' : 'rotina'}`,
    body: `Detalhes técnicos da pauta ${i} na região ${i % 10}`,
  }));

  const corpus = buildLexicalCorpus(entries);
  const start = performance.now();
  const hits = searchLexicalCorpus(corpus, {
    title: 'Manutenção do portão da garagem',
    minScore: 0.45,
    limit: 3,
  });
  const elapsedMs = performance.now() - start;

  assert.ok(hits.length > 0);
  assert.ok(elapsedMs < 100, `Busca demorou ${elapsedMs.toFixed(2)} ms`);
});
