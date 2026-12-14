import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { BinaryDocument, DocType, readDeadlineBlock, readUtf8Block, Tag } from '@sintetizing/wire';
import { extractProposalFields } from './projection-helpers.js';
import type { ProposalFieldView } from './types.js';

function normalizeSingleLine(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ');
}

function normalizeMultiLine(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

function normalizeFieldForHash(field: ProposalFieldView): unknown {
  switch (field.kind) {
    case 'SUBTITLE':
      return {
        k: 'SUBTITLE',
        l: normalizeSingleLine(field.label),
      };
    case 'TEXT':
      return {
        k: 'TEXT',
        l: normalizeSingleLine(field.label),
        t: normalizeMultiLine(field.text),
      };
    case 'VALUE':
      return {
        k: 'VALUE',
        l: normalizeSingleLine(field.label),
        a: field.amountCents,
        u: normalizeSingleLine(field.unit),
      };
    case 'LINK':
      return {
        k: 'LINK',
        l: normalizeSingleLine(field.label),
        u: field.url.trim(),
      };
    case 'MEDIA':
      return {
        k: 'MEDIA',
        l: normalizeSingleLine(field.label),
        h: field.sha256.trim().toLowerCase(),
        m: field.mimeType,
      };
    case 'TABLE':
      return {
        k: 'TABLE',
        l: normalizeSingleLine(field.label),
        c: field.columns.map(normalizeSingleLine),
        r: field.rows.map((row) => row.map(normalizeSingleLine)),
      };
    case 'ARTICLE':
      return {
        k: 'ARTICLE',
        l: normalizeSingleLine(field.label),
        n: field.articleNum,
        t: normalizeMultiLine(field.text),
      };
    case 'METRIC':
      return {
        k: 'METRIC',
        l: normalizeSingleLine(field.label),
        v: field.value,
        u: field.uncertainty ?? null,
        un: normalizeSingleLine(field.unit),
      };
    case 'CITATION':
      return {
        k: 'CITATION',
        l: normalizeSingleLine(field.label),
        rel: field.relation,
        doc: field.targetDocIdHex?.trim().toLowerCase() ?? null,
        ref: normalizeSingleLine(field.reference),
        url: field.url?.trim() ?? null,
      };
    case 'SUMMARY':
      return {
        k: 'SUMMARY',
        t: normalizeMultiLine(field.text),
      };
  }
}

/**
 * Calcula o hash SHA-256 determinístico do conteúdo semântico normalizado de uma proposta.
 * Ignora metadados de autoria (`authorPub`, `seq`, `timestampMs`, `signature`, `parentHashHex`)
 * e identificadores internos de UI (`fieldId`), permitindo detectar propostas idênticas.
 */
export function computeProposalContentHash(input: {
  readonly scope: string;
  readonly title: string;
  readonly fields: readonly ProposalFieldView[];
  readonly deadlineUnixSeconds: number | null;
}): string {
  const canonical = {
    v: 1,
    scope: input.scope.trim(),
    title: normalizeSingleLine(input.title),
    deadline: input.deadlineUnixSeconds ?? null,
    fields: input.fields.map(normalizeFieldForHash),
  };

  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(canonical))));
}

/**
 * Extrai o escopo e o `contentHashHex` diretamente de um documento binário `PROPOSAL`.
 * Retorna `null` caso o documento não seja `DocType.PROPOSAL` ou não possua `SCOPE`.
 */
export function computeProposalContentHashFromDocument(
  doc: BinaryDocument,
): { readonly scope: string; readonly contentHashHex: string } | null {
  if (doc.docType !== DocType.PROPOSAL) {
    return null;
  }

  const scopeBlock = doc.blocks.find((b) => b.tag === Tag.SCOPE);
  if (!scopeBlock) {
    return null;
  }

  const scope = readUtf8Block(scopeBlock);
  const titleBlock = doc.blocks.find((b) => b.tag === Tag.TITLE);
  const bodyBlock = doc.blocks.find((b) => b.tag === Tag.BODY);
  const deadlineBlock = doc.blocks.find((b) => b.tag === Tag.DEADLINE);

  const title = titleBlock ? readUtf8Block(titleBlock) : 'Proposta';
  const rawBody = bodyBlock ? readUtf8Block(bodyBlock) : '';
  const fields = extractProposalFields(doc, rawBody);
  const deadlineUnixSeconds = deadlineBlock ? readDeadlineBlock(deadlineBlock) : null;

  return {
    scope,
    contentHashHex: computeProposalContentHash({
      scope,
      title,
      fields,
      deadlineUnixSeconds,
    }),
  };
}
