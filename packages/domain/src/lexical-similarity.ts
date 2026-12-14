import { computeProposalContentHash } from './proposal-content-hash.js';
import { diffProposals } from './proposal-diff.js';
import type { ProposalFieldView, ProposalSummaryView } from './types.js';

const STOPWORDS = new Set([
  'a',
  'ao',
  'aos',
  'as',
  'ate',
  'com',
  'como',
  'da',
  'das',
  'de',
  'do',
  'dos',
  'e',
  'em',
  'entre',
  'essa',
  'esse',
  'esta',
  'este',
  'foi',
  'isso',
  'isto',
  'ja',
  'mais',
  'mas',
  'na',
  'nao',
  'nas',
  'no',
  'nos',
  'o',
  'os',
  'ou',
  'para',
  'pela',
  'pelas',
  'pelo',
  'pelos',
  'por',
  'que',
  'se',
  'sem',
  'ser',
  'sim',
  'sob',
  'sobre',
  'sua',
  'suas',
  'seu',
  'seus',
  'ter',
  'um',
  'uma',
  'umas',
  'uns',
  'and',
  'for',
  'from',
  'that',
  'the',
  'this',
  'with',
]);

const MAX_FIELD_TEXT_SAMPLE = 2000;
const MAX_TABLE_ROWS_SAMPLE = 25;
const DEFAULT_LIMIT = 3;
const DEFAULT_MIN_SCORE = 0.45;

export type LexicalMatchReason =
  'EXACT_TITLE' | 'SHARED_REFERENCE' | 'HIGH_OVERLAP' | 'SIMILAR_TEXT';

export interface LexicalCorpusEntry<T> {
  readonly id: string;
  readonly item: T;
  readonly title: string;
  readonly body?: string | undefined;
  readonly exactKeys?: readonly string[] | undefined;
}

interface IndexedEntry<T> {
  readonly id: string;
  readonly item: T;
  readonly normalizedTitle: string;
  readonly titleTokens: ReadonlySet<string>;
  readonly titleTrigrams: ReadonlySet<string>;
  readonly bodyTokens: ReadonlySet<string>;
  readonly allTokens: ReadonlySet<string>;
  readonly exactKeys: ReadonlySet<string>;
  readonly titleNorm: number;
  readonly bodyNorm: number;
  readonly allNorm: number;
}

export interface LexicalCorpus<T> {
  readonly entries: readonly IndexedEntry<T>[];
  readonly idfByToken: ReadonlyMap<string, number>;
  readonly tokenToDocIndices: ReadonlyMap<string, readonly number[]>;
  readonly exactKeyToDocIndices: ReadonlyMap<string, readonly number[]>;
}

export interface LexicalSearchQuery {
  readonly title: string;
  readonly body?: string | undefined;
  readonly exactKeys?: readonly string[] | undefined;
  readonly excludeIds?: ReadonlySet<string> | undefined;
  readonly minScore?: number | undefined;
  readonly limit?: number | undefined;
}

export interface LexicalMatchResult<T> {
  readonly id: string;
  readonly item: T;
  readonly score: number;
  readonly percent: number;
  readonly reason: LexicalMatchReason;
  readonly matchedTerms: readonly string[];
  readonly sharedReferenceCount: number;
}

export interface ProposalSearchSignature {
  readonly bodyText: string;
  readonly exactKeys: readonly string[];
}

export type BranchChangeKind = 'UNCHANGED_FROM_BASE' | 'TITLE_ONLY_CHANGE' | 'SUBSTANTIVE_CHANGE';

export interface ProposalSimilarityItem {
  readonly proposal: ProposalSummaryView;
  readonly score: number;
  readonly percent: number;
  readonly reason: LexicalMatchReason;
  readonly matchedTerms: readonly string[];
  readonly sharedReferenceCount: number;
}

export interface ProposalDraftSimilarityReport {
  readonly candidateContentHashHex: string;
  readonly exactOpenDuplicate: ProposalSummaryView | null;
  readonly exactClosedDuplicate: ProposalSummaryView | null;
  readonly branchChangeKind: BranchChangeKind | null;
  readonly similarProposals: readonly ProposalSimilarityItem[];
}

/**
 * Normaliza texto para comparação léxica: remove acentos, converte para minúsculas
 * e mantém apenas letras e números separados por espaços simples.
 */
export function normalizeLexicalText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function stemPortugueseToken(token: string): string {
  if (token.length <= 3) {
    return token;
  }
  if (token.endsWith('oes') && token.length > 4) {
    return `${token.slice(0, -3)}ao`;
  }
  if (token.endsWith('aes') && token.length > 4) {
    return `${token.slice(0, -3)}ao`;
  }
  if (token.endsWith('eis') && token.length > 4) {
    return `${token.slice(0, -3)}el`;
  }
  if (token.endsWith('ais') && token.length > 4) {
    return `${token.slice(0, -3)}al`;
  }
  if (token.endsWith('ois') && token.length > 4) {
    return `${token.slice(0, -3)}ol`;
  }
  if (token.endsWith('ns') && token.length > 4) {
    return `${token.slice(0, -2)}m`;
  }
  if (token.endsWith('mente') && token.length > 7) {
    return token.slice(0, -5);
  }
  if (token.endsWith('s') && !token.endsWith('ss')) {
    return token.slice(0, -1);
  }
  return token;
}

/**
 * Tokeniza texto normalizado removendo stopwords comuns e aplicando normalização leve de sufixos PT-BR.
 */
export function tokenizeLexicalText(value: string): readonly string[] {
  const normalized = normalizeLexicalText(value);
  if (!normalized) {
    return [];
  }
  const tokens: string[] = [];
  for (const raw of normalized.split(' ')) {
    if (!raw || STOPWORDS.has(raw)) {
      continue;
    }
    if (raw.length < 2 && !/^\d$/.test(raw)) {
      continue;
    }
    const stemmed = stemPortugueseToken(raw);
    if (stemmed && !STOPWORDS.has(stemmed)) {
      tokens.push(stemmed);
    }
  }
  return tokens;
}

function buildCharTrigrams(normalizedText: string): ReadonlySet<string> {
  const compact = normalizedText.trim();
  if (compact.length < 2) {
    return new Set();
  }
  if (compact.length === 2) {
    return new Set([compact]);
  }
  const trigrams = new Set<string>();
  for (let i = 0; i <= compact.length - 3; i += 1) {
    trigrams.add(compact.slice(i, i + 3));
  }
  return trigrams;
}

function computeSetNorm(
  tokens: ReadonlySet<string>,
  idfByToken: ReadonlyMap<string, number>,
): number {
  let sumSq = 0;
  for (const token of tokens) {
    const w = idfByToken.get(token) ?? 1;
    sumSq += w * w;
  }
  return Math.sqrt(sumSq);
}

function computeWeightedCosine(
  a: ReadonlySet<string>,
  normA: number,
  b: ReadonlySet<string>,
  normB: number,
  idfByToken: ReadonlyMap<string, number>,
): number {
  if (a.size === 0 || b.size === 0 || normA === 0 || normB === 0) {
    return 0;
  }
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const token of smaller) {
    if (larger.has(token)) {
      const w = idfByToken.get(token) ?? 1;
      dot += w * w;
    }
  }
  return dot / (normA * normB);
}

function computeTrigramDice(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
): {
  readonly dice: number;
  readonly sharedCount: number;
} {
  if (a.size === 0 || b.size === 0) {
    return { dice: 0, sharedCount: 0 };
  }
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let sharedCount = 0;
  for (const tri of smaller) {
    if (larger.has(tri)) {
      sharedCount += 1;
    }
  }
  return {
    dice: (2 * sharedCount) / (a.size + b.size),
    sharedCount,
  };
}

/**
 * Constrói um índice léxico em memória com pesos IDF calculados sobre o corpus da comunidade.
 * Pode ser memoizado por lista de categorias, assuntos ou propostas para buscas sub-milissegundo.
 */
export function buildLexicalCorpus<T>(entries: readonly LexicalCorpusEntry<T>[]): LexicalCorpus<T> {
  const df = new Map<string, number>();
  const tokenized = entries.map((entry) => {
    const normalizedTitle = normalizeLexicalText(entry.title);
    const titleTokens = new Set(tokenizeLexicalText(entry.title));
    const bodyTokens = new Set(entry.body ? tokenizeLexicalText(entry.body) : []);
    const allTokens = new Set<string>(titleTokens);
    for (const token of bodyTokens) {
      allTokens.add(token);
    }
    for (const token of allTokens) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
    const exactKeys = new Set(
      (entry.exactKeys ?? []).map((key) => key.trim().toLowerCase()).filter(Boolean),
    );
    return {
      id: entry.id,
      item: entry.item,
      normalizedTitle,
      titleTokens,
      titleTrigrams: buildCharTrigrams(normalizedTitle),
      bodyTokens,
      allTokens,
      exactKeys,
    };
  });

  const totalDocs = entries.length;
  const idfByToken = new Map<string, number>();
  for (const [token, docFreq] of df.entries()) {
    const idf = Math.log(1 + (totalDocs + 1) / (docFreq + 1));
    idfByToken.set(token, Math.max(0.35, idf));
  }

  const indexedEntries: IndexedEntry<T>[] = tokenized.map((doc) => ({
    ...doc,
    titleNorm: computeSetNorm(doc.titleTokens, idfByToken),
    bodyNorm: computeSetNorm(doc.bodyTokens, idfByToken),
    allNorm: computeSetNorm(doc.allTokens, idfByToken),
  }));

  const tokenToDocIndices = new Map<string, number[]>();
  const exactKeyToDocIndices = new Map<string, number[]>();
  for (let idx = 0; idx < indexedEntries.length; idx += 1) {
    const entry = indexedEntries[idx]!;
    for (const token of entry.allTokens) {
      const list = tokenToDocIndices.get(token);
      if (list) {
        list.push(idx);
      } else {
        tokenToDocIndices.set(token, [idx]);
      }
    }
    for (const key of entry.exactKeys) {
      const list = exactKeyToDocIndices.get(key);
      if (list) {
        list.push(idx);
      } else {
        exactKeyToDocIndices.set(key, [idx]);
      }
    }
  }

  return {
    entries: indexedEntries,
    idfByToken,
    tokenToDocIndices,
    exactKeyToDocIndices,
  };
}

/**
 * Busca itens semanticamente próximos por léxico (tokens IDF + trigramas + referências exatas).
 */
export function searchLexicalCorpus<T>(
  corpus: LexicalCorpus<T>,
  query: LexicalSearchQuery,
): readonly LexicalMatchResult<T>[] {
  const normalizedTitle = normalizeLexicalText(query.title);
  const queryTitleTokens = new Set(tokenizeLexicalText(query.title));
  const queryBodyTokens = new Set(query.body ? tokenizeLexicalText(query.body) : []);
  const queryAllTokens = new Set<string>(queryTitleTokens);
  for (const token of queryBodyTokens) {
    queryAllTokens.add(token);
  }
  const queryExactKeys = new Set(
    (query.exactKeys ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean),
  );

  if (normalizedTitle.length < 3 && queryAllTokens.size === 0 && queryExactKeys.size === 0) {
    return [];
  }

  const queryTitleTrigrams = buildCharTrigrams(normalizedTitle);
  const queryTitleNorm = computeSetNorm(queryTitleTokens, corpus.idfByToken);
  const queryBodyNorm = computeSetNorm(queryBodyTokens, corpus.idfByToken);
  const queryAllNorm = computeSetNorm(queryAllTokens, corpus.idfByToken);
  const minScore = query.minScore ?? DEFAULT_MIN_SCORE;
  const limit = query.limit ?? DEFAULT_LIMIT;

  const candidateIndices = new Set<number>();
  for (const token of queryAllTokens) {
    const indices = corpus.tokenToDocIndices.get(token);
    if (indices) {
      for (const idx of indices) {
        candidateIndices.add(idx);
      }
    }
  }
  for (const key of queryExactKeys) {
    const indices = corpus.exactKeyToDocIndices.get(key);
    if (indices) {
      for (const idx of indices) {
        candidateIndices.add(idx);
      }
    }
  }

  const results: LexicalMatchResult<T>[] = [];

  for (const idx of candidateIndices) {
    const doc = corpus.entries[idx];
    if (!doc || query.excludeIds?.has(doc.id)) {
      continue;
    }

    let sharedReferenceCount = 0;
    if (queryExactKeys.size > 0 && doc.exactKeys.size > 0) {
      for (const key of queryExactKeys) {
        if (doc.exactKeys.has(key)) {
          sharedReferenceCount += 1;
        }
      }
    }

    const isExactTitle = normalizedTitle.length > 0 && doc.normalizedTitle === normalizedTitle;

    let score: number;
    if (isExactTitle) {
      score = 1;
    } else {
      const resolvedTrigrams =
        queryTitleTrigrams.size > 0 && doc.titleTrigrams.size > 0
          ? computeTrigramDice(queryTitleTrigrams, doc.titleTrigrams)
          : { dice: 0, sharedCount: 0 };
      const titleCosine = computeWeightedCosine(
        queryTitleTokens,
        queryTitleNorm,
        doc.titleTokens,
        doc.titleNorm,
        corpus.idfByToken,
      );
      const titleScore =
        queryTitleTokens.size > 0 || doc.titleTokens.size > 0
          ? titleCosine * 0.65 + resolvedTrigrams.dice * 0.35
          : resolvedTrigrams.dice;

      if (queryBodyTokens.size > 0 && doc.bodyTokens.size > 0) {
        const bodyCosine = computeWeightedCosine(
          queryBodyTokens,
          queryBodyNorm,
          doc.bodyTokens,
          doc.bodyNorm,
          corpus.idfByToken,
        );
        const allCosine = computeWeightedCosine(
          queryAllTokens,
          queryAllNorm,
          doc.allTokens,
          doc.allNorm,
          corpus.idfByToken,
        );
        const blended = titleScore * 0.72 + bodyCosine * 0.28;
        score = Math.max(blended, allCosine * 0.9, titleScore * 0.92);
      } else {
        const titleVsAllCosine = computeWeightedCosine(
          queryTitleTokens,
          queryTitleNorm,
          doc.allTokens,
          doc.allNorm,
          corpus.idfByToken,
        );
        score = Math.max(titleScore, titleVsAllCosine * 0.72);
      }
    }

    if (sharedReferenceCount > 0) {
      const refFloor = Math.min(0.95, 0.72 + (sharedReferenceCount - 1) * 0.08);
      score = Math.max(score, refFloor);
    }

    const clampedScore = Math.min(1, Math.max(0, score));
    if (clampedScore < minScore) {
      continue;
    }

    const sharedTerms: string[] = [];
    for (const token of queryAllTokens) {
      if (doc.allTokens.has(token)) {
        sharedTerms.push(token);
      }
    }
    sharedTerms.sort((a, b) => (corpus.idfByToken.get(b) ?? 1) - (corpus.idfByToken.get(a) ?? 1));

    const reason: LexicalMatchReason = isExactTitle
      ? 'EXACT_TITLE'
      : sharedReferenceCount > 0 && clampedScore < 0.88
        ? 'SHARED_REFERENCE'
        : clampedScore >= 0.75
          ? 'HIGH_OVERLAP'
          : 'SIMILAR_TEXT';

    results.push({
      id: doc.id,
      item: doc.item,
      score: clampedScore,
      percent: Math.round(clampedScore * 100),
      reason,
      matchedTerms: sharedTerms.slice(0, 3),
      sharedReferenceCount,
    });
  }

  // Fallback rápido por trigramas de palavras quando não houve interseção de tokens exatos (ex.: erro de digitação)
  if (results.length === 0 && queryTitleTokens.size > 0 && queryTitleTokens.size <= 3) {
    const queryWordTrigrams = Array.from(queryTitleTokens)
      .filter((t) => t.length >= 4)
      .map((t) => ({ token: t, trigrams: buildCharTrigrams(t) }));

    if (queryWordTrigrams.length > 0) {
      for (const doc of corpus.entries) {
        if (query.excludeIds?.has(doc.id) || doc.titleTokens.size === 0) {
          continue;
        }
        let matchedRatioSum = 0;
        const fuzzyMatchedTerms: string[] = [];

        for (const qw of queryWordTrigrams) {
          let bestWordDice = 0;
          let bestDocToken = '';
          for (const dt of doc.titleTokens) {
            if (Math.abs(dt.length - qw.token.length) > 4) {
              continue;
            }
            const dice = computeTrigramDice(qw.trigrams, buildCharTrigrams(dt)).dice;
            if (dice > bestWordDice) {
              bestWordDice = dice;
              bestDocToken = dt;
            }
          }
          if (bestWordDice >= 0.52) {
            matchedRatioSum += bestWordDice;
            if (bestDocToken) {
              fuzzyMatchedTerms.push(bestDocToken);
            }
          }
        }

        if (fuzzyMatchedTerms.length === 0) {
          continue;
        }
        const fuzzyScore = Math.min(0.85, (matchedRatioSum / queryWordTrigrams.length) * 0.8);
        if (fuzzyScore >= minScore) {
          results.push({
            id: doc.id,
            item: doc.item,
            score: fuzzyScore,
            percent: Math.round(fuzzyScore * 100),
            reason: 'SIMILAR_TEXT',
            matchedTerms: fuzzyMatchedTerms.slice(0, 3),
            sharedReferenceCount: 0,
          });
        }
      }
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

function normalizeUrlForExactKey(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    const cleanedParams = new URLSearchParams();
    for (const [k, v] of parsed.searchParams.entries()) {
      if (!k.toLowerCase().startsWith('utm_')) {
        cleanedParams.append(k, v);
      }
    }
    const queryStr = cleanedParams.toString();
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${host}${path}${queryStr ? `?${queryStr}` : ''}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
}

/**
 * Extrai texto consolidado e chaves exatas de referência (links, citações, mídias)
 * de todos os 9 tipos de bloco `ProposalFieldView` sem pesar no processamento.
 */
export function extractProposalSearchSignature(
  fields: readonly ProposalFieldView[],
): ProposalSearchSignature {
  const textParts: string[] = [];
  const exactKeys = new Set<string>();

  for (const field of fields) {
    if (field.label.trim()) {
      textParts.push(field.label.trim());
    }
    switch (field.kind) {
      case 'SUBTITLE':
        break;
      case 'TEXT':
        if (field.text.trim()) {
          textParts.push(field.text.slice(0, MAX_FIELD_TEXT_SAMPLE));
        }
        break;
      case 'SUMMARY':
        if (field.text.trim()) {
          textParts.push(field.text.slice(0, MAX_FIELD_TEXT_SAMPLE));
        }
        break;
      case 'ARTICLE':
        textParts.push(`artigo ${field.articleNum}`);
        if (field.text.trim()) {
          textParts.push(field.text.slice(0, MAX_FIELD_TEXT_SAMPLE));
        }
        break;
      case 'VALUE':
        textParts.push(`${field.amountCents / 100} ${field.unit}`);
        break;
      case 'METRIC':
        textParts.push(`${field.value} ${field.unit}`);
        break;
      case 'LINK': {
        const normUrl = normalizeUrlForExactKey(field.url);
        if (normUrl) {
          exactKeys.add(`link:${normUrl}`);
          textParts.push(normUrl);
        }
        break;
      }
      case 'MEDIA':
        if (field.sha256.trim()) {
          exactKeys.add(`media:${field.sha256.trim().toLowerCase()}`);
        }
        break;
      case 'TABLE':
        if (field.columns.length > 0) {
          textParts.push(field.columns.join(' '));
        }
        for (const row of field.rows.slice(0, MAX_TABLE_ROWS_SAMPLE)) {
          textParts.push(row.join(' '));
        }
        break;
      case 'CITATION': {
        if (field.reference.trim()) {
          textParts.push(field.reference.trim());
          const normRef = normalizeLexicalText(field.reference);
          if (normRef.length >= 6) {
            exactKeys.add(`citation-ref:${normRef}`);
          }
        }
        if (field.targetDocIdHex?.trim()) {
          exactKeys.add(`citation-doc:${field.targetDocIdHex.trim().toLowerCase()}`);
        }
        if (field.url?.trim()) {
          const normUrl = normalizeUrlForExactKey(field.url);
          if (normUrl) {
            exactKeys.add(`link:${normUrl}`);
          }
        }
        break;
      }
    }
  }

  return {
    bodyText: textParts.join('\n'),
    exactKeys: Array.from(exactKeys),
  };
}

function buildDraftSummaryForDiff(input: {
  readonly scope: string;
  readonly title: string;
  readonly fields: readonly ProposalFieldView[];
  readonly deadlineUnixSeconds: number | null;
  readonly contentHashHex: string;
}): ProposalSummaryView {
  return {
    docIdHex: '__draft__',
    scope: input.scope,
    title: input.title,
    body: '',
    fields: input.fields,
    authorPubHex: '',
    authorName: null,
    parentHashHex: null,
    timestampMs: 0,
    deadlineUnixSeconds: input.deadlineUnixSeconds,
    deliberationMode: 'OPEN',
    quorumPct: null,
    requiredVotes: 0,
    status: 'OPEN',
    isVotingOpen: true,
    supersededByDocIdHex: null,
    contentHashHex: input.contentHashHex,
    duplicateOfDocIdHex: null,
    pickCount: 0,
    supporterPubs: [],
  };
}

/**
 * Pré-indexa as propostas de um assunto para reutilização em análises incrementais durante a edição.
 */
export function buildProposalsLexicalCorpus(
  proposals: readonly ProposalSummaryView[],
): LexicalCorpus<ProposalSummaryView> {
  const corpusEntries: LexicalCorpusEntry<ProposalSummaryView>[] = proposals.map((proposal) => {
    const sig = extractProposalSearchSignature(proposal.fields);
    return {
      id: proposal.docIdHex,
      item: proposal,
      title: proposal.title,
      body: sig.bodyText || proposal.body,
      exactKeys: sig.exactKeys,
    };
  });
  return buildLexicalCorpus(corpusEntries);
}

/**
 * Analisa o rascunho de uma proposta (nova, importada ou ramificação) em relação às
 * propostas já existentes no Assunto, combinando hash canônico, diff estrutural e busca léxica.
 */
export function analyzeProposalDraftSimilarity(input: {
  readonly scope: string;
  readonly title: string;
  readonly fields: readonly ProposalFieldView[];
  readonly deadlineUnixSeconds: number | null;
  readonly baseProposal: ProposalSummaryView | null;
  readonly existingProposals: readonly ProposalSummaryView[];
  readonly corpus?: LexicalCorpus<ProposalSummaryView> | undefined;
  readonly minSimilarityScore?: number | undefined;
  readonly limit?: number | undefined;
}): ProposalDraftSimilarityReport {
  const trimmedTitle = input.title.trim();
  const candidateContentHashHex = computeProposalContentHash({
    scope: input.scope,
    title: trimmedTitle,
    fields: input.fields,
    deadlineUnixSeconds: input.deadlineUnixSeconds,
  });

  const exactOpenDuplicate =
    input.existingProposals.find(
      (p) => p.isVotingOpen && p.contentHashHex === candidateContentHashHex,
    ) ?? null;
  const exactClosedDuplicate =
    exactOpenDuplicate === null
      ? (input.existingProposals.find(
          (p) => !p.isVotingOpen && p.contentHashHex === candidateContentHashHex,
        ) ?? null)
      : null;

  let branchChangeKind: BranchChangeKind | null = null;
  if (input.baseProposal !== null) {
    if (candidateContentHashHex === input.baseProposal.contentHashHex) {
      branchChangeKind = 'UNCHANGED_FROM_BASE';
    } else {
      const draftSummary = buildDraftSummaryForDiff({
        scope: input.scope,
        title: trimmedTitle,
        fields: input.fields,
        deadlineUnixSeconds: input.deadlineUnixSeconds,
        contentHashHex: candidateContentHashHex,
      });
      const diff = diffProposals(input.baseProposal, draftSummary);
      const onlyTitleChanged =
        !diff.deadlineChanged &&
        diff.summary.modified === 0 &&
        diff.summary.added === 0 &&
        diff.summary.removed === 0;
      branchChangeKind = onlyTitleChanged ? 'TITLE_ONLY_CHANGE' : 'SUBSTANTIVE_CHANGE';
    }
  }

  const excludeIds = new Set<string>();
  if (exactOpenDuplicate) {
    excludeIds.add(exactOpenDuplicate.docIdHex);
  }
  if (exactClosedDuplicate) {
    excludeIds.add(exactClosedDuplicate.docIdHex);
  }
  if (input.baseProposal) {
    excludeIds.add(input.baseProposal.docIdHex);
  }

  const draftSig = extractProposalSearchSignature(input.fields);
  const corpus = input.corpus ?? buildProposalsLexicalCorpus(input.existingProposals);
  const matches = searchLexicalCorpus(corpus, {
    title: trimmedTitle,
    body: draftSig.bodyText,
    exactKeys: draftSig.exactKeys,
    excludeIds,
    minScore: input.minSimilarityScore ?? 0.52,
    limit: input.limit ?? 3,
  });

  return {
    candidateContentHashHex,
    exactOpenDuplicate,
    exactClosedDuplicate,
    branchChangeKind,
    similarProposals: matches.map((m) => ({
      proposal: m.item,
      score: m.score,
      percent: m.percent,
      reason: m.reason,
      matchedTerms: m.matchedTerms,
      sharedReferenceCount: m.sharedReferenceCount,
    })),
  };
}
