import { diffProposals, ProposalFieldView, ProposalSummaryView } from '@sintetizing/domain';
import { useMemo, useState } from 'react';
import { formatDeadlineShort, formatValueAmount } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';

const FIELD_KIND_LABELS: Readonly<Record<ProposalFieldView['kind'], string>> = {
  SUBTITLE: 'Subtítulo',
  TEXT: 'Texto',
  VALUE: 'Valor',
  LINK: 'Link',
  MEDIA: 'Anexo',
  TABLE: 'Tabela',
  ARTICLE: 'Artigo',
};

function describeFieldCompact(field: ProposalFieldView | null): string {
  if (!field) {
    return '—';
  }
  switch (field.kind) {
    case 'SUBTITLE':
      return `Seção: ${field.label}`;
    case 'TEXT':
      return field.text;
    case 'VALUE':
      return formatValueAmount(field.amountCents, field.unit);
    case 'LINK':
      return field.url;
    case 'MEDIA':
      return `${field.label || 'Mídia'} (#${field.sha256.slice(0, 8)} · ${field.mimeType})`;
    case 'ARTICLE':
      return `Art. ${field.articleNum}: ${field.text}`;
    case 'TABLE':
      return `${field.columns.join(' | ')} (${field.rows.length} linha(s))`;
  }
}

export function ProposalDiffPanel({
  targetProposal,
  candidates,
  defaultBaseId,
  itemNoun = 'proposta',
}: {
  readonly targetProposal: ProposalSummaryView;
  readonly candidates: readonly ProposalSummaryView[];
  readonly defaultBaseId: string | null;
  readonly itemNoun?: string | undefined;
}) {
  const otherCandidates = candidates.filter((c) => c.docIdHex !== targetProposal.docIdHex);
  const [selectedBaseId, setSelectedBaseId] = useState<string>(
    () =>
      (defaultBaseId && otherCandidates.some((c) => c.docIdHex === defaultBaseId)
        ? defaultBaseId
        : otherCandidates[0]?.docIdHex) ?? '',
  );
  const [onlyChanges, setOnlyChanges] = useState(true);

  const baseProposal =
    otherCandidates.find((c) => c.docIdHex === selectedBaseId) ?? otherCandidates[0] ?? null;

  const diff = useMemo(
    () => (baseProposal ? diffProposals(baseProposal, targetProposal) : null),
    [baseProposal, targetProposal],
  );

  if (otherCandidates.length === 0 || !baseProposal || !diff) {
    return (
      <div className="empty-box">
        <p className="md-body-medium">
          {itemNoun === 'modelo'
            ? 'Nenhum outro modelo nesta categoria para comparar.'
            : 'Nenhuma outra proposta neste assunto para comparar.'}
        </p>
      </div>
    );
  }

  const badgeLabel = {
    IDENTICAL: 'Igual',
    MODIFIED: 'Modificado',
    ADDED: 'Adicionado',
    REMOVED: 'Removido',
  } as const;

  const identicalCount = diff.fields.filter((entry) => entry.status === 'IDENTICAL').length;
  const visibleFields = onlyChanges
    ? diff.fields.filter((entry) => entry.status !== 'IDENTICAL')
    : diff.fields;
  const hasAnyVisibleChange = diff.titleChanged || diff.deadlineChanged || visibleFields.length > 0;

  return (
    <div className="diff-panel stack">
      <div className="diff-panel__controls">
        <label className="field">
          <span>
            {itemNoun === 'modelo' ? 'Comparar este modelo com:' : 'Comparar esta proposta com:'}
          </span>
          <select
            className="input"
            value={baseProposal.docIdHex}
            onChange={(e) => setSelectedBaseId(e.target.value)}
          >
            {otherCandidates.map((cand) => (
              <option key={cand.docIdHex} value={cand.docIdHex}>
                {cand.title} ({cand.pickCount} apoio(s))
              </option>
            ))}
          </select>
        </label>

        <div
          className="btn-row"
          style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}
        >
          <div className="diff-summary-chips gov-tabular">
            <span className="chip">{diff.summary.identical} igual(is)</span>
            <span className="chip chip--stze">{diff.summary.modified} modificado(s)</span>
            <span className="chip chip--memb">+{diff.summary.added} adicionado(s)</span>
            <span className="chip chip--left">-{diff.summary.removed} removido(s)</span>
          </div>

          <label
            className="btn-row"
            style={{ cursor: 'pointer', gap: 6, fontSize: '0.875rem', fontWeight: 500 }}
          >
            <input
              type="checkbox"
              checked={onlyChanges}
              onChange={(e) => setOnlyChanges(e.target.checked)}
            />
            <span>Mostrar só alterações</span>
          </label>
        </div>
      </div>

      {diff.titleChanged && (
        <div className="diff-entry diff-entry--MODIFIED">
          <div className="diff-entry__head">
            <strong>Título</strong>
            <span className="chip">Modificado</span>
          </div>
          <div className="diff-entry__cols">
            <div className="diff-side diff-side--base">{diff.baseTitle}</div>
            <div className="diff-side diff-side--target">{diff.targetTitle}</div>
          </div>
        </div>
      )}

      {diff.deadlineChanged && (
        <div className="diff-entry diff-entry--MODIFIED">
          <div className="diff-entry__head">
            <strong>Prazo limite</strong>
            <span className="chip">Modificado</span>
          </div>
          <div className="diff-entry__cols">
            <div className="diff-side diff-side--base">
              {diff.baseDeadlineUnixSeconds !== null
                ? formatDeadlineShort(diff.baseDeadlineUnixSeconds)
                : 'Sem prazo'}
            </div>
            <div className="diff-side diff-side--target">
              {diff.targetDeadlineUnixSeconds !== null
                ? formatDeadlineShort(diff.targetDeadlineUnixSeconds)
                : 'Sem prazo'}
            </div>
          </div>
        </div>
      )}

      {onlyChanges && !hasAnyVisibleChange && (
        <div className="empty-box">
          <p className="md-body-medium">
            Nenhuma alteração encontrada entre as versões comparadas.
          </p>
        </div>
      )}

      {visibleFields.length > 0 && (
        <div className="diff-entries-list">
          {visibleFields.map((entry) => {
            const refField = entry.targetField ?? entry.baseField;
            const kindLabel = refField ? FIELD_KIND_LABELS[refField.kind] : 'Campo';
            const label = refField?.label || kindLabel;
            return (
              <div key={entry.key} className={`diff-entry diff-entry--${entry.status}`}>
                <div className="diff-entry__head">
                  <div className="btn-row">
                    <MaterialIcon
                      name={
                        entry.status === 'ADDED'
                          ? 'add_circle'
                          : entry.status === 'REMOVED'
                            ? 'remove_circle'
                            : entry.status === 'MODIFIED'
                              ? 'edit'
                              : 'check_circle'
                      }
                    />
                    <strong>{label}</strong>
                    <span
                      className="md-label-medium"
                      style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
                    >
                      {kindLabel}
                    </span>
                  </div>
                  <span className="chip">{badgeLabel[entry.status]}</span>
                </div>

                {entry.status === 'IDENTICAL' ? (
                  <div className="diff-side diff-side--same">
                    {describeFieldCompact(entry.targetField)}
                  </div>
                ) : (
                  <div className="diff-entry__cols">
                    <div className="diff-side diff-side--base">
                      {describeFieldCompact(entry.baseField)}
                    </div>
                    <div className="diff-side diff-side--target">
                      {describeFieldCompact(entry.targetField)}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {onlyChanges && identicalCount > 0 && (
        <button
          type="button"
          className="btn btn--outlined btn--sm"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => setOnlyChanges(false)}
        >
          <MaterialIcon name="unfold_more" />
          <span>Mostrar {identicalCount} campo(s) sem alteração</span>
        </button>
      )}
    </div>
  );
}
