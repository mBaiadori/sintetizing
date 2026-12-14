import type { CitationRelationValue } from '@sintetizing/wire';
import type { ProposalFieldView, ProposalSummaryView } from './types.js';

/**
 * Entrada do sumário automático gerado a partir dos blocos estruturados de uma proposta.
 */
export interface ProposalTocEntry {
  readonly anchorId: string;
  readonly fieldId: string | null;
  readonly kind: ProposalFieldView['kind'] | 'BACKLINKS';
  readonly level: 1 | 2;
  readonly label: string;
}

/**
 * Referência reversa indicando outra proposta que cita, estende, replica ou contesta a atual.
 */
export interface ProposalBacklink {
  readonly sourceProposal: ProposalSummaryView;
  readonly relation: CitationRelationValue;
  readonly label: string;
}

const REDUNDANT_TEXT_LABELS = new Set(['descrição', 'texto']);

function isIndexableTextLabel(label: string, text: string): boolean {
  const clean = label.trim();
  if (!clean) {
    return false;
  }
  const normalized = clean.toLowerCase();
  if (REDUNDANT_TEXT_LABELS.has(normalized)) {
    return false;
  }
  return normalized !== text.trim().toLowerCase();
}

/**
 * Gera automaticamente o sumário de navegação intra-proposta a partir da sequência
 * de blocos tipados (`SUBTITLE`, `ARTICLE`, `TEXT` e `TABLE` rotulados).
 */
export function buildProposalToc(
  fields: readonly ProposalFieldView[],
  options?: { readonly hasBacklinks?: boolean },
): ProposalTocEntry[] {
  const hasSubtitle = fields.some((field) => field.kind === 'SUBTITLE');
  const entries: ProposalTocEntry[] = [];

  for (const field of fields) {
    switch (field.kind) {
      case 'SUBTITLE': {
        const label = field.label.trim() || 'Seção';
        entries.push({
          anchorId: `proposal-field-${field.fieldId}`,
          fieldId: field.fieldId,
          kind: 'SUBTITLE',
          level: 1,
          label,
        });
        break;
      }
      case 'ARTICLE': {
        entries.push({
          anchorId: `proposal-field-${field.fieldId}`,
          fieldId: field.fieldId,
          kind: 'ARTICLE',
          level: hasSubtitle ? 2 : 1,
          label: `Artigo ${field.articleNum}`,
        });
        break;
      }
      case 'TEXT': {
        if (isIndexableTextLabel(field.label, field.text)) {
          entries.push({
            anchorId: `proposal-field-${field.fieldId}`,
            fieldId: field.fieldId,
            kind: 'TEXT',
            level: hasSubtitle ? 2 : 1,
            label: field.label.trim(),
          });
        }
        break;
      }
      case 'TABLE': {
        const label = field.label.trim();
        if (label) {
          entries.push({
            anchorId: `proposal-field-${field.fieldId}`,
            fieldId: field.fieldId,
            kind: 'TABLE',
            level: hasSubtitle ? 2 : 1,
            label,
          });
        }
        break;
      }
      default:
        break;
    }
  }

  if (options?.hasBacklinks && entries.length > 0) {
    entries.push({
      anchorId: 'proposal-backlinks',
      fieldId: null,
      kind: 'BACKLINKS',
      level: 1,
      label: 'Referenciada por',
    });
  }

  return entries;
}

/**
 * Localiza todas as propostas conhecidas que possuem blocos `CITATION` apontando
 * para `targetDocIdHex`, deduplicando por `(proposta de origem, relação)`.
 */
export function findProposalBacklinks(
  targetDocIdHex: string,
  allProposals: readonly ProposalSummaryView[],
): ProposalBacklink[] {
  const normalizedTarget = targetDocIdHex.trim().toLowerCase();
  if (!normalizedTarget) {
    return [];
  }

  const backlinks: ProposalBacklink[] = [];
  const seenKeys = new Set<string>();

  for (const candidate of allProposals) {
    if (candidate.docIdHex.toLowerCase() === normalizedTarget) {
      continue;
    }
    for (const field of candidate.fields) {
      if (field.kind !== 'CITATION') {
        continue;
      }
      const refTarget = field.targetDocIdHex?.trim().toLowerCase();
      if (refTarget !== normalizedTarget) {
        continue;
      }
      const dedupeKey = `${candidate.docIdHex.toLowerCase()}:${field.relation}`;
      if (seenKeys.has(dedupeKey)) {
        continue;
      }
      seenKeys.add(dedupeKey);
      backlinks.push({
        sourceProposal: candidate,
        relation: field.relation,
        label: field.label.trim(),
      });
    }
  }

  return backlinks;
}
