import type {
  ProposalFieldView,
  ProposalTemplateSummaryView,
  TemplateCategorySummaryView,
} from '@sintetizing/domain';
import { useEffect, useState } from 'react';
import { MaterialIcon } from '../MaterialIcon.js';
import { FIELD_KIND_LABELS } from '../ProposalDocumentFields.js';

export interface TemplatePickerSheetProps {
  readonly open: boolean;
  readonly templateCategories: readonly TemplateCategorySummaryView[];
  readonly templates: readonly ProposalTemplateSummaryView[];
  readonly appliedTemplateId: string | null;
  readonly subjectDocIdHex?: string | undefined;
  readonly onClose: () => void;
  readonly onApplyTemplate: (template: ProposalTemplateSummaryView, clearExamples: boolean) => void;
  readonly onClearTemplate?: (() => void) | undefined;
}

function summarizeFieldPreview(field: ProposalFieldView): string {
  const kindLabel = FIELD_KIND_LABELS[field.kind];
  const label = field.label.trim();
  return label ? `${kindLabel}: ${label}` : kindLabel;
}

/**
 * Modal subindo da barra inferior com lista de modelos e dropdown inline para
 * visualizar estrutura e aplicar um template na proposta em edição.
 */
export function TemplatePickerSheet({
  open,
  templateCategories,
  templates,
  appliedTemplateId,
  subjectDocIdHex,
  onClose,
  onApplyTemplate,
  onClearTemplate,
}: TemplatePickerSheetProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [clearExamples, setClearExamples] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setExpandedId(appliedTemplateId ?? templates[0]?.docIdHex ?? null);
  }, [appliedTemplateId, open, templates]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, open]);

  if (!open || templates.length === 0) {
    return null;
  }

  const subjectTemplates = subjectDocIdHex
    ? templates.filter((t) => t.originSubjectHashHex === subjectDocIdHex)
    : [];
  const subjectTemplateIds = new Set(subjectTemplates.map((t) => t.docIdHex));
  const remainingTemplates = templates.filter((t) => !subjectTemplateIds.has(t.docIdHex));

  const categorizedIds = new Set(templateCategories.map((c) => c.docIdHex));
  const uncategorized = remainingTemplates.filter((t) => !categorizedIds.has(t.categoryId));

  const renderTemplateItem = (tpl: ProposalTemplateSummaryView) => {
    const isExpanded = expandedId === tpl.docIdHex;
    const isApplied = appliedTemplateId === tpl.docIdHex;

    return (
      <div
        key={tpl.docIdHex}
        className={
          isExpanded ? 'template-sheet__item template-sheet__item--open' : 'template-sheet__item'
        }
      >
        <button
          type="button"
          className="template-sheet__row"
          aria-expanded={isExpanded}
          onClick={() => setExpandedId((prev) => (prev === tpl.docIdHex ? null : tpl.docIdHex))}
        >
          <span className="template-sheet__row-main">
            <span className="template-sheet__row-title">{tpl.title}</span>
            {tpl.isTopInCategory && (
              <MaterialIcon name="star" filled className="gov-icon-xs template-sheet__star" />
            )}
            {isApplied && <span className="template-sheet__applied-tag">Em uso</span>}
          </span>
          <span className="template-sheet__row-meta">
            <span>{tpl.fields.length}</span>
            <MaterialIcon name={isExpanded ? 'expand_less' : 'expand_more'} />
          </span>
        </button>

        {isExpanded && (
          <div className="template-sheet__dropdown">
            {tpl.originSubjectTitle && tpl.originSubjectHashHex !== subjectDocIdHex && (
              <p className="template-sheet__desc">
                Originado do assunto: <strong>{tpl.originSubjectTitle}</strong>
              </p>
            )}
            {tpl.body.trim() && <p className="template-sheet__desc">{tpl.body.trim()}</p>}

            {tpl.fields.length > 0 && (
              <ul className="template-sheet__fields" aria-label="Blocos do modelo">
                {tpl.fields.map((field) => (
                  <li key={field.fieldId} className="template-sheet__field-pill">
                    {summarizeFieldPreview(field)}
                  </li>
                ))}
              </ul>
            )}

            <label className="template-sheet__checkbox">
              <input
                type="checkbox"
                checked={clearExamples}
                onChange={(e) => setClearExamples(e.target.checked)}
              />
              <span>Limpar textos de exemplo</span>
            </label>

            <div className="template-sheet__actions">
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => {
                  onApplyTemplate(tpl, clearExamples);
                  onClose();
                }}
              >
                <MaterialIcon name="check" />
                <span>Aplicar modelo</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="template-sheet-backdrop" aria-hidden="true" onClick={onClose} />
      <aside
        className="template-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Modelos de proposta"
      >
        <header className="template-sheet__header">
          <div className="template-sheet__title-wrap">
            <MaterialIcon name="edit_note" />
            <h2 className="template-sheet__title">Modelos</h2>
          </div>
          <div className="template-sheet__header-actions">
            {appliedTemplateId && onClearTemplate && (
              <button
                type="button"
                className="template-sheet__clear-btn"
                onClick={() => {
                  onClearTemplate();
                  onClose();
                }}
              >
                Limpar modelo
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label="Fechar modelos"
              title="Fechar"
              onClick={onClose}
            >
              <MaterialIcon name="close" />
            </button>
          </div>
        </header>

        <div className="template-sheet__body">
          {subjectTemplates.length > 0 && (
            <section className="template-sheet__group">
              <h3 className="template-sheet__group-title">Deste assunto</h3>
              <div className="template-sheet__list">{subjectTemplates.map(renderTemplateItem)}</div>
            </section>
          )}

          {templateCategories.map((cat) => {
            const catTemplates = remainingTemplates.filter((t) => t.categoryId === cat.docIdHex);
            if (catTemplates.length === 0) {
              return null;
            }
            return (
              <section key={cat.docIdHex} className="template-sheet__group">
                <h3 className="template-sheet__group-title">{cat.title}</h3>
                <div className="template-sheet__list">{catTemplates.map(renderTemplateItem)}</div>
              </section>
            );
          })}

          {uncategorized.length > 0 && (
            <section className="template-sheet__group">
              <h3 className="template-sheet__group-title">Outros modelos</h3>
              <div className="template-sheet__list">{uncategorized.map(renderTemplateItem)}</div>
            </section>
          )}
        </div>
      </aside>
    </>
  );
}
