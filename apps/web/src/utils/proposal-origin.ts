import type { ProposalFieldView, ProposalTemplateSummaryView } from '@sintetizing/domain';

/**
 * Infere se os blocos de uma proposta correspondem a algum modelo conhecido
 * preservando os `fieldId`s clonados durante `instantiateTemplateFields`.
 */
export function inferProposalTemplate(
  fields: readonly ProposalFieldView[],
  templates: readonly ProposalTemplateSummaryView[],
): ProposalTemplateSummaryView | null {
  if (fields.length === 0 || templates.length === 0) {
    return null;
  }

  const fieldIds = new Set(fields.map((f) => f.fieldId));
  let bestTemplate: ProposalTemplateSummaryView | null = null;
  let bestMatches = 0;
  let bestRatio = 0;

  for (const tpl of templates) {
    if (tpl.fields.length === 0) {
      continue;
    }

    let matches = 0;
    for (const tplField of tpl.fields) {
      if (fieldIds.has(tplField.fieldId)) {
        matches += 1;
      }
    }

    if (matches === 0) {
      continue;
    }

    const minRequired =
      tpl.fields.length === 1 ? 1 : Math.max(2, Math.ceil(tpl.fields.length * 0.5));
    if (matches < minRequired) {
      continue;
    }

    const ratio = matches / tpl.fields.length;
    if (matches > bestMatches || (matches === bestMatches && ratio > bestRatio)) {
      bestTemplate = tpl;
      bestMatches = matches;
      bestRatio = ratio;
    }
  }

  return bestTemplate;
}
