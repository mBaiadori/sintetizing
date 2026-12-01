import type { ProposalTemplateSummaryView, TemplateCategorySummaryView } from '@sintetizing/domain';
import { useEffect, useId, useState } from 'react';
import { MaterialIcon } from './MaterialIcon.js';

export interface TemplateSelectorBarProps {
  readonly templateCategories: readonly TemplateCategorySummaryView[];
  readonly templates: readonly ProposalTemplateSummaryView[];
  readonly onApplyTemplate: (template: ProposalTemplateSummaryView, clearExamples: boolean) => void;
}

export function TemplateSelectorBar({
  templateCategories,
  templates,
  onApplyTemplate,
}: TemplateSelectorBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    () => templates[0]?.docIdHex ?? '',
  );
  const [clearExamples, setClearExamples] = useState(false);
  const selectId = useId();

  useEffect(() => {
    if (templates.length > 0 && !templates.some((t) => t.docIdHex === selectedTemplateId)) {
      setSelectedTemplateId(templates[0]!.docIdHex);
    }
  }, [selectedTemplateId, templates]);

  if (templates.length === 0) {
    return null;
  }

  const selectedTemplate =
    templates.find((t) => t.docIdHex === selectedTemplateId) ?? templates[0]!;

  return (
    <details className="progressive-details" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>
        <span className="btn-row">
          <MaterialIcon name="edit_note" />
          <span>Usar um modelo de proposta</span>
        </span>
        <MaterialIcon name={expanded ? 'expand_less' : 'expand_more'} />
      </summary>

      <div className="progressive-details__body">
        <div className="stack-xs">
          <label htmlFor={selectId} className="md-label-medium">
            Escolha um modelo por categoria
          </label>
          <select
            id={selectId}
            className="select"
            value={selectedTemplate.docIdHex}
            onChange={(e) => setSelectedTemplateId(e.target.value)}
          >
            {templateCategories.map((cat) => {
              const catTemplates = templates.filter((t) => t.categoryId === cat.docIdHex);
              if (catTemplates.length === 0) {
                return null;
              }
              return (
                <optgroup key={cat.docIdHex} label={cat.title}>
                  {catTemplates.map((tpl) => (
                    <option key={tpl.docIdHex} value={tpl.docIdHex}>
                      {tpl.isTopInCategory ? `${tpl.title} ★` : tpl.title}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </div>

        {selectedTemplate.body && (
          <p className="md-body-small">
            {selectedTemplate.body} ({selectedTemplate.fields.length} campo(s))
          </p>
        )}

        <label className="btn-row md-body-small">
          <input
            type="checkbox"
            checked={clearExamples}
            onChange={(e) => setClearExamples(e.target.checked)}
          />
          <span>Limpar textos de exemplo ao aplicar (manter apenas estrutura)</span>
        </label>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn--tonal btn--sm"
            onClick={() => onApplyTemplate(selectedTemplate, clearExamples)}
          >
            <MaterialIcon name="content_copy" />
            <span>Aplicar campos do modelo</span>
          </button>
        </div>
      </div>
    </details>
  );
}
