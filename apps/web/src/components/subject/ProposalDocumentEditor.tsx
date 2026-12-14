import { CitationRelation, type CitationRelationValue } from '@sintetizing/wire';
import {
  detectExternalVideoProvider,
  type ProposalFieldView,
  type ProposalSummaryView,
  type ProposalTemplateSummaryView,
  type SubjectSummaryView,
} from '@sintetizing/domain';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatDeadlineShort, formatValueAmount } from '../../utils/format.js';
import { MaterialIcon } from '../MaterialIcon.js';
import {
  createDefaultField,
  localInputToUnixSeconds,
  MetricDecimalInput,
  ProposalMediaFieldEditor,
  unixSecondsToLocalInput,
  ValueAmountInput,
} from '../ProposalDocumentFields.js';

export interface ProposalDocumentEditorProps {
  readonly subject: SubjectSummaryView;
  readonly baseProposal: ProposalSummaryView | null;
  readonly appliedTemplate: ProposalTemplateSummaryView | null;
  readonly suggestedTemplate?: ProposalTemplateSummaryView | null | undefined;
  readonly title: string;
  readonly titleAdornment?: ReactNode | undefined;
  readonly deadlineInput: string;
  readonly fields: readonly ProposalFieldView[];
  readonly error: string | null;
  readonly busy: boolean;
  readonly draftSaveState?: 'idle' | 'saving' | 'saved' | undefined;
  readonly onBack?: (() => void) | undefined;
  readonly onChangeTitle: (value: string) => void;
  readonly onChangeDeadlineInput: (value: string) => void;
  readonly onChangeFields: (fields: readonly ProposalFieldView[]) => void;
  readonly onAcceptSuggestedTemplate?: (() => void) | undefined;
  readonly onDismissSuggestedTemplate?: (() => void) | undefined;
  readonly onClearTemplate?: (() => void) | undefined;
}

interface AutoResizeTextareaProps {
  readonly value: string;
  readonly placeholder?: string | undefined;
  readonly className?: string | undefined;
  readonly ariaLabel: string;
  readonly disabled?: boolean | undefined;
  readonly autoFocus?: boolean | undefined;
  readonly dataPrimaryInput?: boolean | undefined;
  readonly onChange: (value: string) => void;
  readonly onKeyDown?: ((e: React.KeyboardEvent<HTMLTextAreaElement>) => void) | undefined;
}

function AutoResizeTextarea({
  value,
  placeholder,
  className,
  ariaLabel,
  disabled,
  autoFocus,
  dataPrimaryInput,
  onChange,
  onKeyDown,
}: AutoResizeTextareaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <textarea
      ref={ref}
      rows={1}
      className={className}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={value}
      disabled={disabled}
      autoFocus={autoFocus}
      data-primary-input={dataPrimaryInput ? 'true' : undefined}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
    />
  );
}

/**
 * Editor inline estilo Notion: cria e edita a proposta no próprio visual do
 * documento oficial, vendo o resultado em tempo real enquanto adiciona blocos.
 */
export function ProposalDocumentEditor({
  subject,
  baseProposal,
  appliedTemplate,
  suggestedTemplate = null,
  title,
  titleAdornment,
  deadlineInput,
  fields,
  error,
  busy,
  draftSaveState = 'idle',
  onBack,
  onChangeTitle,
  onChangeDeadlineInput,
  onChangeFields,
  onAcceptSuggestedTemplate,
  onDismissSuggestedTemplate,
  onClearTemplate,
}: ProposalDocumentEditorProps) {
  const docRef = useRef<HTMLElement | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusFieldIdRef = useRef<string | null>(null);
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [sumPickerOpen, setSumPickerOpen] = useState(false);
  const [selectedSumIds, setSelectedSumIds] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [error]);

  useEffect(() => {
    const fieldId = pendingFocusFieldIdRef.current;
    if (!fieldId || !docRef.current) {
      return;
    }
    pendingFocusFieldIdRef.current = null;
    const block = docRef.current.querySelector<HTMLElement>(`[data-field-id="${fieldId}"]`);
    const target =
      block?.querySelector<HTMLElement>('[data-primary-input="true"]') ??
      block?.querySelector<HTMLElement>('input, textarea');
    target?.focus();
  }, [fields]);

  const updateFieldAt = (index: number, nextField: ProposalFieldView) => {
    const next = [...fields];
    next[index] = nextField;
    onChangeFields(next);
  };

  const moveField = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) {
      return;
    }
    const next = [...fields];
    const tmp = next[index]!;
    next[index] = next[target]!;
    next[target] = tmp;
    onChangeFields(next);
  };

  const removeField = (index: number) => {
    const removed = fields[index];
    const next = fields.filter((_, i) => i !== index);
    onChangeFields(next);
    if (removed && selectedFieldId === removed.fieldId) {
      const fallback = next[index] ?? next[index - 1] ?? null;
      setSelectedFieldId(fallback?.fieldId ?? null);
    }
  };

  const addField = (kind: ProposalFieldView['kind']) => {
    let created = createDefaultField(kind);
    if (created.kind === 'ARTICLE') {
      const maxArt = fields.reduce(
        (max, f) => (f.kind === 'ARTICLE' ? Math.max(max, f.articleNum) : max),
        0,
      );
      const nextNum = maxArt + 1;
      created = {
        ...created,
        articleNum: nextNum,
        label: `Art. ${nextNum}`,
      };
    }
    pendingFocusFieldIdRef.current = created.fieldId;
    setSelectedFieldId(created.fieldId);
    onChangeFields([...fields, created]);
  };

  const valueFields = fields.filter(
    (f): f is Extract<ProposalFieldView, { readonly kind: 'VALUE' }> => f.kind === 'VALUE',
  );

  const openSumPicker = () => {
    setSelectedSumIds(new Set(valueFields.map((f) => f.fieldId)));
    setSumPickerOpen(true);
  };

  const createSumField = () => {
    const chosen = valueFields.filter((f) => selectedSumIds.has(f.fieldId));
    if (chosen.length === 0) {
      return;
    }
    const sumCents = chosen.reduce((acc, f) => acc + f.amountCents, 0);
    const unit = chosen[0]!.unit.trim() || 'BRL';
    const base = createDefaultField('VALUE');
    const totalField: ProposalFieldView = {
      ...base,
      kind: 'VALUE',
      label: 'Total',
      amountCents: sumCents,
      unit,
    };
    pendingFocusFieldIdRef.current = totalField.fieldId;
    setSelectedFieldId(totalField.fieldId);
    setSumPickerOpen(false);
    onChangeFields([...fields, totalField]);
  };

  const deadlineSec = localInputToUnixSeconds(deadlineInput) ?? null;

  const applyDeadlinePresetDays = (days: number) => {
    const target = new Date();
    target.setDate(target.getDate() + days);
    if (days === 0) {
      target.setHours(23, 59, 0, 0);
      if (target.getTime() <= Date.now()) {
        target.setTime(Date.now() + 2 * 60 * 60 * 1000);
      }
    } else {
      target.setHours(18, 0, 0, 0);
    }
    onChangeDeadlineInput(unixSecondsToLocalInput(Math.floor(target.getTime() / 1000)));
    setEditingDeadline(false);
  };
  const showOriginLabels = baseProposal !== null || appliedTemplate !== null;
  const shouldAutoFocusTitle =
    baseProposal === null &&
    appliedTemplate === null &&
    typeof window !== 'undefined' &&
    window.innerWidth > 900;

  return (
    <div className="stack gap-2.5">
      {suggestedTemplate && !appliedTemplate && !baseProposal && onAcceptSuggestedTemplate && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-border-subtle bg-surface-container/60 px-3 py-1.5 text-xs text-on-surface"
          role="region"
          aria-label="Formato sugerido do assunto"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <MaterialIcon name="edit_note" className="shrink-0 text-[16px] text-primary" />
            <span className="truncate">
              Formato sugerido: <strong>{suggestedTemplate.title}</strong>
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1">
            <button
              type="button"
              className="btn btn--tonal btn--sm"
              disabled={busy}
              onClick={onAcceptSuggestedTemplate}
            >
              Usar formato
            </button>
            {onDismissSuggestedTemplate && (
              <button
                type="button"
                className="icon-btn"
                disabled={busy}
                onClick={onDismissSuggestedTemplate}
                title="Continuar em tema livre"
                aria-label="Continuar em tema livre"
              >
                <MaterialIcon name="close" className="gov-icon-xs" />
              </button>
            )}
          </span>
        </div>
      )}

      {error && (
        <div ref={errorRef} className="banner banner--error" role="alert">
          <MaterialIcon name="warning" />
          <span>{error}</span>
        </div>
      )}

      <article
        ref={docRef}
        className="official-proposal-doc official-proposal-doc--seamless proposal-notion-doc"
        aria-label={baseProposal ? `Ramificação de ${baseProposal.title}` : 'Nova proposta'}
      >
        <header className="proposal-detail-header">
          <div className="proposal-notion-context">
            {onBack ? (
              <button
                type="button"
                className="proposal-notion-back"
                disabled={busy}
                onClick={onBack}
                aria-label="Voltar para o assunto"
              >
                <MaterialIcon name="arrow_back" className="gov-icon-xs" />
                <span className="truncate">{subject.title}</span>
              </button>
            ) : (
              <span className="truncate">{subject.title}</span>
            )}
            {draftSaveState !== 'idle' && (
              <span
                className="proposal-notion-draft-status"
                title={draftSaveState === 'saving' ? 'Salvando…' : 'Salvo neste aparelho'}
                aria-label={draftSaveState === 'saving' ? 'Salvando rascunho' : 'Rascunho salvo'}
              >
                <MaterialIcon
                  name={draftSaveState === 'saving' ? 'sync' : 'save'}
                  className={
                    draftSaveState === 'saving' ? 'gov-icon-xs animate-spin' : 'gov-icon-xs'
                  }
                />
              </span>
            )}
          </div>

          {showOriginLabels && (
            <div className="proposal-origin-labels">
              {baseProposal && (
                <span
                  className="proposal-origin-label"
                  title={`Ramificação de "${baseProposal.title}"`}
                >
                  <MaterialIcon name="fork_right" className="gov-icon-xs" />
                  <span>Ramificação de “{baseProposal.title}”</span>
                </span>
              )}
              {appliedTemplate && (
                <span
                  className="proposal-origin-label proposal-origin-label--template"
                  title={`Modelo aplicado: ${appliedTemplate.title}`}
                >
                  <MaterialIcon name="edit_note" className="gov-icon-xs" />
                  <span>Modelo: {appliedTemplate.title}</span>
                  {onClearTemplate && (
                    <button
                      type="button"
                      className="ml-0.5 inline-flex cursor-pointer items-center border-0 bg-transparent p-0 text-current opacity-70 hover:opacity-100"
                      disabled={busy}
                      onClick={onClearTemplate}
                      title="Voltar para tema livre"
                      aria-label="Voltar para tema livre"
                    >
                      <MaterialIcon name="close" className="gov-icon-xs" />
                    </button>
                  )}
                </span>
              )}
            </div>
          )}

          <div className="relative w-full">
            <AutoResizeTextarea
              className={
                titleAdornment
                  ? 'proposal-detail-header__title proposal-notion-title pr-10'
                  : 'proposal-detail-header__title proposal-notion-title'
              }
              ariaLabel="Título da proposta"
              placeholder="Título da proposta..."
              value={title}
              disabled={busy}
              autoFocus={shouldAutoFocusTitle}
              onChange={onChangeTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const firstInput = docRef.current?.querySelector<HTMLElement>(
                    '.proposal-notion-block [data-primary-input="true"]',
                  );
                  firstInput?.focus();
                }
              }}
            />
            {titleAdornment && (
              <div className="absolute right-0 top-1 flex items-center">{titleAdornment}</div>
            )}
          </div>

          <div className="proposal-detail-header__meta proposal-notion-meta">
            <span>
              {subject.deliberationMode === 'OPEN'
                ? 'Assunto aberto'
                : `Quórum ${subject.quorumPct ?? 51}%`}
            </span>

            <span aria-hidden="true">·</span>

            <button
              type="button"
              className={
                editingDeadline || deadlineSec !== null
                  ? 'proposal-notion-meta-btn proposal-notion-meta-btn--active'
                  : 'proposal-notion-meta-btn'
              }
              aria-expanded={editingDeadline}
              disabled={busy}
              onClick={() => setEditingDeadline((prev) => !prev)}
            >
              <MaterialIcon name="schedule" className="gov-icon-xs" />
              <span>
                {deadlineSec !== null
                  ? `Prazo ${formatDeadlineShort(deadlineSec)}`
                  : 'Definir prazo'}
              </span>
            </button>
          </div>

          {editingDeadline && (
            <div
              className="proposal-notion-deadline-panel"
              role="region"
              aria-label="Definir prazo"
            >
              <div className="proposal-notion-deadline-presets">
                <button
                  type="button"
                  className="proposal-notion-preset-chip"
                  disabled={busy}
                  onClick={() => applyDeadlinePresetDays(0)}
                >
                  Hoje
                </button>
                <button
                  type="button"
                  className="proposal-notion-preset-chip"
                  disabled={busy}
                  onClick={() => applyDeadlinePresetDays(3)}
                >
                  +3 dias
                </button>
                <button
                  type="button"
                  className="proposal-notion-preset-chip"
                  disabled={busy}
                  onClick={() => applyDeadlinePresetDays(7)}
                >
                  +7 dias
                </button>
                <button
                  type="button"
                  className="proposal-notion-preset-chip"
                  disabled={busy}
                  onClick={() => applyDeadlinePresetDays(15)}
                >
                  +15 dias
                </button>
                <button
                  type="button"
                  className="proposal-notion-preset-chip"
                  disabled={busy}
                  onClick={() => applyDeadlinePresetDays(30)}
                >
                  +30 dias
                </button>
              </div>

              <div className="proposal-notion-deadline-row">
                <input
                  type="datetime-local"
                  aria-label="Data e hora do prazo"
                  className="input proposal-notion-deadline-field"
                  value={deadlineInput}
                  disabled={busy}
                  onChange={(e) => onChangeDeadlineInput(e.target.value)}
                />
                {deadlineInput && (
                  <button
                    type="button"
                    className="btn btn--outlined btn--sm"
                    disabled={busy}
                    onClick={() => {
                      onChangeDeadlineInput('');
                      setEditingDeadline(false);
                    }}
                  >
                    Remover
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--tonal btn--sm"
                  onClick={() => setEditingDeadline(false)}
                >
                  Concluir
                </button>
              </div>
            </div>
          )}
        </header>

        <div className="proposal-fields-view proposal-notion-blocks">
          {fields.length === 0 && (
            <p className="proposal-notion-empty">
              Descrição opcional — adicione blocos abaixo se quiser detalhar.
            </p>
          )}

          {fields.map((field, idx) => {
            const isSelected = field.fieldId === selectedFieldId;
            return (
              <div
                key={field.fieldId}
                data-field-id={field.fieldId}
                className={
                  isSelected
                    ? 'proposal-notion-block proposal-notion-block--selected'
                    : 'proposal-notion-block'
                }
                onClick={() => setSelectedFieldId(field.fieldId)}
                onFocusCapture={() => setSelectedFieldId(field.fieldId)}
              >
                {isSelected && (
                  <div
                    className="proposal-notion-block__controls"
                    aria-label="Ações do bloco selecionado"
                  >
                    <button
                      type="button"
                      className="proposal-notion-block__btn"
                      disabled={busy || idx === 0}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveField(idx, -1);
                      }}
                      title="Mover para cima"
                      aria-label="Mover bloco para cima"
                    >
                      <MaterialIcon name="arrow_upward" className="gov-icon-xs" />
                    </button>
                    <button
                      type="button"
                      className="proposal-notion-block__btn"
                      disabled={busy || idx === fields.length - 1}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveField(idx, 1);
                      }}
                      title="Mover para baixo"
                      aria-label="Mover bloco para baixo"
                    >
                      <MaterialIcon name="arrow_downward" className="gov-icon-xs" />
                    </button>
                    <button
                      type="button"
                      className="proposal-notion-block__btn proposal-notion-block__btn--remove"
                      disabled={busy}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeField(idx);
                      }}
                      title="Remover bloco"
                      aria-label="Remover bloco"
                    >
                      <MaterialIcon name="delete" className="gov-icon-xs" />
                    </button>
                  </div>
                )}
                {field.kind === 'SUBTITLE' && (
                  <input
                    type="text"
                    data-primary-input="true"
                    className="proposal-field__subtitle proposal-notion-subtitle"
                    aria-label="Subtítulo da seção"
                    placeholder="Subtítulo da seção"
                    value={field.label}
                    disabled={busy}
                    onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                  />
                )}

                {field.kind === 'TEXT' && (
                  <section className="proposal-field-card proposal-notion-card">
                    {field.label.trim().length > 0 &&
                      field.label.trim().toLowerCase() !== 'descrição' &&
                      field.label.trim().toLowerCase() !== 'texto' && (
                        <h3 className="proposal-field-card__label">{field.label}</h3>
                      )}
                    <AutoResizeTextarea
                      dataPrimaryInput={true}
                      className="proposal-field-card__text proposal-notion-card__text"
                      ariaLabel="Conteúdo do texto"
                      placeholder={
                        !appliedTemplate && field.label.trim().toLowerCase() === 'descrição'
                          ? 'Descrição (opcional)...'
                          : 'Escreva aqui...'
                      }
                      value={field.text}
                      disabled={busy}
                      onChange={(text) => updateFieldAt(idx, { ...field, text })}
                    />
                  </section>
                )}

                {field.kind === 'SUMMARY' && (
                  <section className="proposal-field-card proposal-field-card--summary proposal-notion-card">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <h3 className="proposal-field-card__label">Resumo</h3>
                      <span className="muted text-xs gov-tabular">{field.text.length} / 320</span>
                    </div>
                    <AutoResizeTextarea
                      dataPrimaryInput={true}
                      className="proposal-field-card__text proposal-notion-card__text"
                      ariaLabel="Resumo da proposta"
                      placeholder="Resumo curto em texto puro (até 320 caracteres) para destacar a proposta..."
                      value={field.text}
                      disabled={busy}
                      onChange={(text) =>
                        updateFieldAt(idx, { ...field, text: text.slice(0, 320) })
                      }
                    />
                  </section>
                )}

                {field.kind === 'VALUE' && (
                  <div className="proposal-field-value proposal-notion-value">
                    <input
                      type="text"
                      data-primary-input="true"
                      className="proposal-field-value__label proposal-notion-value__label"
                      aria-label="Descrição do valor"
                      placeholder="Descrição do valor (ex.: Orçamento)"
                      value={field.label}
                      disabled={busy}
                      onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                    />
                    <div className="proposal-notion-value__right">
                      <ValueAmountInput
                        className="proposal-field-value__amount proposal-notion-value__amount gov-tabular"
                        amountCents={field.amountCents}
                        onChangeAmountCents={(amountCents) =>
                          updateFieldAt(idx, { ...field, amountCents })
                        }
                      />
                      <input
                        type="text"
                        className="proposal-notion-value__unit"
                        aria-label="Moeda ou unidade"
                        maxLength={12}
                        placeholder="BRL"
                        value={field.unit}
                        disabled={busy}
                        onChange={(e) => updateFieldAt(idx, { ...field, unit: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {field.kind === 'LINK' && (
                  <div className="proposal-field-link proposal-notion-link">
                    <MaterialIcon
                      name={detectExternalVideoProvider(field.url) ? 'smart_display' : 'link'}
                    />
                    <div className="proposal-field-link__main flex-1">
                      <input
                        type="text"
                        className="proposal-field-link__label proposal-notion-link__label"
                        aria-label="Título do link"
                        placeholder="Título do link"
                        value={field.label}
                        disabled={busy}
                        onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                      />
                      <input
                        type="url"
                        data-primary-input="true"
                        className="proposal-field-link__url proposal-notion-link__url"
                        aria-label="URL do link"
                        placeholder="https://..."
                        value={field.url}
                        disabled={busy}
                        onChange={(e) => updateFieldAt(idx, { ...field, url: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {field.kind === 'MEDIA' && (
                  <ProposalMediaFieldEditor
                    field={field}
                    variant="seamless"
                    onChange={(next) => updateFieldAt(idx, next)}
                  />
                )}

                {field.kind === 'TABLE' && (
                  <section className="proposal-field-card proposal-notion-card">
                    <input
                      type="text"
                      className="proposal-field-card__label proposal-notion-card__label"
                      aria-label="Título da tabela"
                      placeholder="Título da tabela (opcional)"
                      value={field.label}
                      disabled={busy}
                      onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                    />
                    <div className="proposal-field-table-wrap">
                      <table className="proposal-field-table proposal-field-table--edit">
                        <thead>
                          <tr>
                            {field.columns.map((col, colIdx) => (
                              <th key={colIdx}>
                                <input
                                  type="text"
                                  data-primary-input={colIdx === 0 ? 'true' : undefined}
                                  className="proposal-notion-table-input proposal-notion-table-input--head"
                                  aria-label={`Nome da coluna ${colIdx + 1}`}
                                  placeholder={`Coluna ${colIdx + 1}`}
                                  value={col}
                                  disabled={busy}
                                  onChange={(e) => {
                                    const cols = [...field.columns];
                                    cols[colIdx] = e.target.value;
                                    updateFieldAt(idx, { ...field, columns: cols });
                                  }}
                                />
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {field.rows.map((row, rowIdx) => (
                            <tr key={rowIdx}>
                              {field.columns.map((_, colIdx) => (
                                <td key={colIdx}>
                                  <input
                                    type="text"
                                    className="proposal-notion-table-input"
                                    aria-label={`Linha ${rowIdx + 1}, ${
                                      field.columns[colIdx] || `Coluna ${colIdx + 1}`
                                    }`}
                                    placeholder="—"
                                    value={row[colIdx] ?? ''}
                                    disabled={busy}
                                    onChange={(e) => {
                                      const nextRows = field.rows.map((r, rI) =>
                                        rI === rowIdx
                                          ? field.columns.map((__, cI) =>
                                              cI === colIdx ? e.target.value : (r[cI] ?? ''),
                                            )
                                          : [...r],
                                      );
                                      updateFieldAt(idx, { ...field, rows: nextRows });
                                    }}
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="proposal-notion-table-actions">
                      <button
                        type="button"
                        className="proposal-notion-ghost-btn"
                        disabled={busy}
                        onClick={() =>
                          updateFieldAt(idx, {
                            ...field,
                            rows: [...field.rows, field.columns.map(() => '')],
                          })
                        }
                      >
                        + Linha
                      </button>
                      {field.rows.length > 1 && (
                        <button
                          type="button"
                          className="proposal-notion-ghost-btn"
                          disabled={busy}
                          aria-label="Remover última linha"
                          onClick={() =>
                            updateFieldAt(idx, {
                              ...field,
                              rows: field.rows.slice(0, -1),
                            })
                          }
                        >
                          − Linha
                        </button>
                      )}
                      <button
                        type="button"
                        className="proposal-notion-ghost-btn"
                        disabled={busy}
                        onClick={() =>
                          updateFieldAt(idx, {
                            ...field,
                            columns: [...field.columns, `Coluna ${field.columns.length + 1}`],
                            rows: field.rows.map((r) => [...r, '']),
                          })
                        }
                      >
                        + Coluna
                      </button>
                      {field.columns.length > 1 && (
                        <button
                          type="button"
                          className="proposal-notion-ghost-btn"
                          disabled={busy}
                          aria-label="Remover última coluna"
                          onClick={() =>
                            updateFieldAt(idx, {
                              ...field,
                              columns: field.columns.slice(0, -1),
                              rows: field.rows.map((r) => r.slice(0, -1)),
                            })
                          }
                        >
                          − Coluna
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {field.kind === 'ARTICLE' && (
                  <section className="proposal-field-card proposal-field-card--article proposal-notion-card">
                    <div className="proposal-notion-article-head">
                      <span className="proposal-field-card__label proposal-notion-article-prefix">
                        Artigo
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        aria-label="Número do artigo"
                        className="proposal-field-card__label proposal-notion-article-num gov-tabular"
                        value={field.articleNum}
                        disabled={busy}
                        onChange={(e) => {
                          const n = Math.max(1, Math.floor(Number(e.target.value) || 1));
                          updateFieldAt(idx, {
                            ...field,
                            articleNum: n,
                            label: `Art. ${n}`,
                          });
                        }}
                      />
                    </div>
                    <AutoResizeTextarea
                      dataPrimaryInput={true}
                      className="proposal-field-card__text proposal-notion-card__text"
                      ariaLabel="Texto do artigo"
                      placeholder="Texto do artigo ou regra..."
                      value={field.text}
                      disabled={busy}
                      onChange={(text) => updateFieldAt(idx, { ...field, text })}
                    />
                  </section>
                )}

                {field.kind === 'METRIC' && (
                  <section className="proposal-field-card proposal-notion-card">
                    <div className="proposal-field-value proposal-notion-value">
                      <input
                        type="text"
                        data-primary-input="true"
                        className="proposal-field-value__label proposal-notion-value__label"
                        aria-label="Nome da métrica"
                        placeholder="Métrica (ex.: p-valor, Acurácia)"
                        value={field.label}
                        disabled={busy}
                        onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                      />
                      <div className="proposal-notion-value__right">
                        <MetricDecimalInput
                          className="proposal-field-value__amount proposal-notion-value__amount gov-tabular"
                          value={field.value}
                          ariaLabel="Valor numérico da métrica"
                          placeholder="0.000"
                          onChangeValue={(val) => updateFieldAt(idx, { ...field, value: val ?? 0 })}
                        />
                        <MetricDecimalInput
                          className="proposal-notion-value__unit gov-tabular"
                          value={field.uncertainty}
                          allowNegative={false}
                          ariaLabel="Incerteza (±) opcional"
                          placeholder="± desv."
                          onChangeValue={(unc) =>
                            updateFieldAt(idx, { ...field, uncertainty: unc })
                          }
                        />
                        <input
                          type="text"
                          className="proposal-notion-value__unit"
                          aria-label="Unidade da métrica"
                          maxLength={16}
                          placeholder="Unid."
                          value={field.unit}
                          disabled={busy}
                          onChange={(e) => updateFieldAt(idx, { ...field, unit: e.target.value })}
                        />
                      </div>
                    </div>
                  </section>
                )}

                {field.kind === 'CITATION' && (
                  <section className="proposal-field-card proposal-notion-card">
                    <div className="proposal-field-link proposal-notion-link">
                      <MaterialIcon name="science" />
                      <div className="proposal-field-link__main flex-1 stack-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            className="rounded border border-outline-variant bg-surface px-1.5 py-0.5 text-xs"
                            aria-label="Relação da citação"
                            value={field.relation}
                            disabled={busy}
                            onChange={(e) =>
                              updateFieldAt(idx, {
                                ...field,
                                relation: Number(e.target.value) as CitationRelationValue,
                              })
                            }
                          >
                            <option value={CitationRelation.CITES}>Cita</option>
                            <option value={CitationRelation.EXTENDS}>Estende</option>
                            <option value={CitationRelation.REPLICATES}>Replica</option>
                            <option value={CitationRelation.REFUTES}>Contesta</option>
                          </select>
                          <input
                            type="text"
                            className="proposal-field-link__label proposal-notion-link__label flex-1"
                            aria-label="Título da citação"
                            placeholder="Título / Autor (Ano)"
                            value={field.label}
                            disabled={busy}
                            onChange={(e) =>
                              updateFieldAt(idx, { ...field, label: e.target.value })
                            }
                          />
                        </div>
                        <input
                          type="text"
                          data-primary-input="true"
                          className="proposal-field-link__url proposal-notion-link__url"
                          aria-label="Referência ou DOI"
                          placeholder="DOI: 10.1038/... ou referência textual"
                          value={field.reference}
                          disabled={busy}
                          onChange={(e) =>
                            updateFieldAt(idx, { ...field, reference: e.target.value })
                          }
                        />
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="url"
                            className="proposal-field-link__url proposal-notion-link__url flex-1"
                            aria-label="URL da citação (opcional)"
                            placeholder="https://doi.org/... (opcional)"
                            value={field.url ?? ''}
                            disabled={busy}
                            onChange={(e) =>
                              updateFieldAt(idx, {
                                ...field,
                                url: e.target.value || undefined,
                              })
                            }
                          />
                          <input
                            type="text"
                            className="proposal-field-link__url proposal-notion-link__url flex-1 gov-tabular"
                            aria-label="Hash SHA-256 do documento no Sintetize (opcional)"
                            placeholder="Hash 64 hex no Sintetize (opcional)"
                            value={field.targetDocIdHex ?? ''}
                            disabled={busy}
                            onChange={(e) =>
                              updateFieldAt(idx, {
                                ...field,
                                targetDocIdHex: e.target.value.trim() || undefined,
                              })
                            }
                          />
                        </div>
                      </div>
                    </div>
                  </section>
                )}
              </div>
            );
          })}
        </div>

        {sumPickerOpen && valueFields.length > 0 && (
          <div className="proposal-notion-sum-picker" role="region" aria-label="Somar valores">
            <div className="proposal-notion-sum-picker__head">
              <strong>Somar campos de valor</strong>
              <button
                type="button"
                className="proposal-notion-ghost-btn"
                onClick={() => setSumPickerOpen(false)}
              >
                Cancelar
              </button>
            </div>
            <div className="proposal-notion-sum-picker__list">
              {valueFields.map((vf) => {
                const checked = selectedSumIds.has(vf.fieldId);
                return (
                  <label key={vf.fieldId} className="proposal-notion-sum-picker__item">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const next = new Set(selectedSumIds);
                        if (e.target.checked) next.add(vf.fieldId);
                        else next.delete(vf.fieldId);
                        setSelectedSumIds(next);
                      }}
                    />
                    <span className="proposal-notion-sum-picker__label">
                      {vf.label.trim() || 'Valor'}
                    </span>
                    <span className="proposal-notion-sum-picker__amount gov-tabular">
                      {formatValueAmount(vf.amountCents, vf.unit)}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="proposal-notion-sum-picker__foot">
              <button
                type="button"
                className="btn btn--primary btn--sm"
                disabled={busy || selectedSumIds.size === 0}
                onClick={createSumField}
              >
                <MaterialIcon name="add" />
                <span>Criar campo Total</span>
              </button>
            </div>
          </div>
        )}

        <div className="proposal-notion-adder" aria-label="Adicionar bloco ao documento">
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy}
            onClick={() => addField('TEXT')}
          >
            <MaterialIcon name="add" className="gov-icon-xs" />
            <span>Texto</span>
          </button>
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy}
            onClick={() => addField('SUBTITLE')}
          >
            <MaterialIcon name="add" className="gov-icon-xs" />
            <span>Subtítulo</span>
          </button>
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy}
            onClick={() => addField('VALUE')}
          >
            <MaterialIcon name="add" className="gov-icon-xs" />
            <span>Valor</span>
          </button>
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy}
            onClick={() => addField('LINK')}
          >
            <MaterialIcon name="smart_display" className="gov-icon-xs" />
            <span>Link / Vídeo</span>
          </button>
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy || fields.some((f) => f.kind === 'SUMMARY')}
            onClick={() => addField('SUMMARY')}
          >
            <MaterialIcon name="add" className="gov-icon-xs" />
            <span>Resumo</span>
          </button>
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy}
            onClick={() => addField('MEDIA')}
          >
            <MaterialIcon name="image" className="gov-icon-xs" />
            <span>Anexo</span>
          </button>
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy}
            onClick={() => addField('TABLE')}
          >
            <MaterialIcon name="add" className="gov-icon-xs" />
            <span>Tabela</span>
          </button>
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy}
            onClick={() => addField('ARTICLE')}
          >
            <MaterialIcon name="add" className="gov-icon-xs" />
            <span>Artigo</span>
          </button>
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy}
            onClick={() => addField('METRIC')}
          >
            <MaterialIcon name="add" className="gov-icon-xs" />
            <span>Métrica</span>
          </button>
          <button
            type="button"
            className="proposal-notion-add-pill"
            disabled={busy}
            onClick={() => addField('CITATION')}
          >
            <MaterialIcon name="science" className="gov-icon-xs" />
            <span>Citação</span>
          </button>
          {valueFields.length > 0 && (
            <button
              type="button"
              className="proposal-notion-add-pill proposal-notion-add-pill--sum"
              disabled={busy}
              onClick={openSumPicker}
            >
              <MaterialIcon name="add" className="gov-icon-xs" />
              <span>Soma</span>
            </button>
          )}
        </div>
      </article>
    </div>
  );
}
