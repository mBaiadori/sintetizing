import { diffProposals, ProposalFieldView, ProposalSummaryView } from '@sintetizing/domain';
import { useEffect, useMemo, useState } from 'react';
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

type DiffFilterMode = 'changes' | 'MODIFIED' | 'ADDED' | 'REMOVED' | 'IDENTICAL';
type DiffSlot = 'base' | 'target';

interface TextDiffToken {
  readonly type: 'same' | 'del' | 'ins';
  readonly text: string;
}

const MAX_INLINE_DIFF_TOKENS = 320;

function computeInlineTextDiff(
  baseText: string,
  targetText: string,
): readonly TextDiffToken[] | null {
  const baseTokens = baseText.split(/(\s+)/).filter((t) => t.length > 0);
  const targetTokens = targetText.split(/(\s+)/).filter((t) => t.length > 0);

  if (
    baseTokens.length === 0 ||
    targetTokens.length === 0 ||
    baseTokens.length * targetTokens.length > MAX_INLINE_DIFF_TOKENS * MAX_INLINE_DIFF_TOKENS
  ) {
    return null;
  }

  const m = baseTokens.length;
  const n = targetTokens.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (baseTokens[i] === targetTokens[j]) {
        row[j] = 1 + (nextRow[j + 1] ?? 0);
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const raw: TextDiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (baseTokens[i] === targetTokens[j]) {
      raw.push({ type: 'same', text: baseTokens[i]! });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      raw.push({ type: 'del', text: baseTokens[i]! });
      i += 1;
    } else {
      raw.push({ type: 'ins', text: targetTokens[j]! });
      j += 1;
    }
  }
  while (i < m) {
    raw.push({ type: 'del', text: baseTokens[i]! });
    i += 1;
  }
  while (j < n) {
    raw.push({ type: 'ins', text: targetTokens[j]! });
    j += 1;
  }

  const merged: TextDiffToken[] = [];
  for (const token of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.type === token.type) {
      merged[merged.length - 1] = { type: prev.type, text: prev.text + token.text };
    } else {
      merged.push(token);
    }
  }
  return merged;
}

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

function formatValueDelta(
  base: Extract<ProposalFieldView, { kind: 'VALUE' }>,
  target: Extract<ProposalFieldView, { kind: 'VALUE' }>,
): string | null {
  if (base.unit !== target.unit) {
    return null;
  }
  const delta = target.amountCents - base.amountCents;
  if (delta === 0) {
    return null;
  }
  const sign = delta > 0 ? '+' : '-';
  const formatted = formatValueAmount(Math.abs(delta), base.unit);
  if (base.amountCents > 0) {
    const pct = Math.round((Math.abs(delta) / base.amountCents) * 100);
    return `${sign}${formatted} (${sign}${pct}%)`;
  }
  return `${sign}${formatted}`;
}

function resolveSmartDefaultBaseId(
  targetId: string,
  candidates: readonly ProposalSummaryView[],
  defaultBaseId: string | null,
  myPubHex?: string,
): string {
  const others = candidates.filter((c) => c.docIdHex !== targetId);
  if (others.length === 0) {
    return '';
  }
  if (defaultBaseId && others.some((c) => c.docIdHex === defaultBaseId)) {
    return defaultBaseId;
  }
  if (myPubHex) {
    const myPick = others.find((c) => c.supporterPubs.includes(myPubHex));
    if (myPick) {
      return myPick.docIdHex;
    }
  }
  const sortedByLeader = [...others].sort((a, b) => {
    const aApproved = a.status === 'APPROVED' ? 1 : 0;
    const bApproved = b.status === 'APPROVED' ? 1 : 0;
    return bApproved - aApproved || b.pickCount - a.pickCount || b.timestampMs - a.timestampMs;
  });
  return sortedByLeader[0]?.docIdHex ?? others[0]!.docIdHex;
}

export function ProposalDiffPanel({
  targetProposal,
  candidates,
  defaultBaseId,
  itemNoun = 'proposta',
  myPubHex,
}: {
  readonly targetProposal: ProposalSummaryView;
  readonly candidates: readonly ProposalSummaryView[];
  readonly defaultBaseId: string | null;
  readonly itemNoun?: string | undefined;
  readonly myPubHex?: string | undefined;
}) {
  const [selectedTargetId, setSelectedTargetId] = useState<string>(targetProposal.docIdHex);
  const [selectedBaseId, setSelectedBaseId] = useState<string>(() =>
    resolveSmartDefaultBaseId(targetProposal.docIdHex, candidates, defaultBaseId, myPubHex),
  );
  const [pickingSlot, setPickingSlot] = useState<DiffSlot | null>(null);
  const [dragItemId, setDragItemId] = useState<string | null>(null);
  const [dropSlot, setDropSlot] = useState<DiffSlot | null>(null);
  const [filterMode, setFilterMode] = useState<DiffFilterMode>('changes');

  useEffect(() => {
    setSelectedTargetId(targetProposal.docIdHex);
    setSelectedBaseId(
      resolveSmartDefaultBaseId(targetProposal.docIdHex, candidates, defaultBaseId, myPubHex),
    );
    setPickingSlot(null);
    setFilterMode('changes');
  }, [candidates, defaultBaseId, myPubHex, targetProposal.docIdHex]);

  const effectiveTarget = candidates.find((c) => c.docIdHex === selectedTargetId) ?? targetProposal;
  const effectiveBase =
    candidates.find(
      (c) => c.docIdHex === selectedBaseId && c.docIdHex !== effectiveTarget.docIdHex,
    ) ??
    candidates.find((c) => c.docIdHex !== effectiveTarget.docIdHex) ??
    null;

  const parentCandidate = useMemo(
    () =>
      effectiveTarget.parentHashHex
        ? (candidates.find(
            (c) =>
              c.docIdHex === effectiveTarget.parentHashHex &&
              c.docIdHex !== effectiveTarget.docIdHex,
          ) ?? null)
        : null,
    [candidates, effectiveTarget.docIdHex, effectiveTarget.parentHashHex],
  );

  const myPickCandidate = useMemo(
    () =>
      myPubHex
        ? (candidates.find(
            (c) => c.docIdHex !== effectiveTarget.docIdHex && c.supporterPubs.includes(myPubHex),
          ) ?? null)
        : null,
    [candidates, effectiveTarget.docIdHex, myPubHex],
  );

  const leaderCandidate = useMemo(() => {
    const others = candidates.filter((c) => c.docIdHex !== effectiveTarget.docIdHex);
    const sorted = [...others].sort((a, b) => {
      const aApproved = a.status === 'APPROVED' ? 1 : 0;
      const bApproved = b.status === 'APPROVED' ? 1 : 0;
      return bApproved - aApproved || b.pickCount - a.pickCount || b.timestampMs - a.timestampMs;
    });
    const top = sorted[0] ?? null;
    if (!top || (top.pickCount === 0 && top.status !== 'APPROVED')) {
      return null;
    }
    return top;
  }, [candidates, effectiveTarget.docIdHex]);

  const diff = useMemo(
    () => (effectiveBase ? diffProposals(effectiveBase, effectiveTarget) : null),
    [effectiveBase, effectiveTarget],
  );

  if (candidates.length < 2 || !effectiveBase || !diff) {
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

  const assignToSlot = (slot: DiffSlot, docIdHex: string) => {
    if (slot === 'base') {
      if (docIdHex === effectiveTarget.docIdHex) {
        // Sobrescreve e inverte para não comparar consigo mesma
        setSelectedTargetId(effectiveBase.docIdHex);
      }
      setSelectedBaseId(docIdHex);
    } else {
      if (docIdHex === effectiveBase.docIdHex) {
        setSelectedBaseId(effectiveTarget.docIdHex);
      }
      setSelectedTargetId(docIdHex);
    }
    setPickingSlot(null);
  };

  const handleSwap = () => {
    setSelectedBaseId(effectiveTarget.docIdHex);
    setSelectedTargetId(effectiveBase.docIdHex);
    setPickingSlot(null);
  };

  const badgeLabel = {
    IDENTICAL: 'Igual',
    MODIFIED: 'Modificado',
    ADDED: 'Adicionado',
    REMOVED: 'Removido',
  } as const;

  const changedCount = diff.summary.modified + diff.summary.added + diff.summary.removed;
  const visibleFields = diff.fields.filter((entry) => {
    if (filterMode === 'changes') {
      return entry.status !== 'IDENTICAL';
    }
    return entry.status === filterMode;
  });

  const showTitleDiff =
    diff.titleChanged && (filterMode === 'changes' || filterMode === 'MODIFIED');
  const showDeadlineDiff =
    diff.deadlineChanged && (filterMode === 'changes' || filterMode === 'MODIFIED');
  const hasAnyVisibleEntry = showTitleDiff || showDeadlineDiff || visibleFields.length > 0;

  const getRoleBadge = (cand: ProposalSummaryView): string | null => {
    if (parentCandidate && cand.docIdHex === parentCandidate.docIdHex) {
      return 'Original';
    }
    if (myPickCandidate && cand.docIdHex === myPickCandidate.docIdHex) {
      return 'Seu pick';
    }
    if (leaderCandidate && cand.docIdHex === leaderCandidate.docIdHex) {
      return 'Mais apoiada';
    }
    return null;
  };

  const quickShortcuts: readonly {
    readonly id: string;
    readonly label: string;
    readonly icon: 'fork_right' | 'check_circle' | 'local_fire_department';
  }[] = [
    ...(parentCandidate
      ? [{ id: parentCandidate.docIdHex, label: 'Original', icon: 'fork_right' as const }]
      : []),
    ...(myPickCandidate && myPickCandidate.docIdHex !== parentCandidate?.docIdHex
      ? [{ id: myPickCandidate.docIdHex, label: 'Meu pick', icon: 'check_circle' as const }]
      : []),
    ...(leaderCandidate &&
    leaderCandidate.docIdHex !== parentCandidate?.docIdHex &&
    leaderCandidate.docIdHex !== myPickCandidate?.docIdHex
      ? [
          {
            id: leaderCandidate.docIdHex,
            label: 'Mais apoiada',
            icon: 'local_fire_department' as const,
          },
        ]
      : []),
  ];

  const baseRole = getRoleBadge(effectiveBase);
  const targetRole = getRoleBadge(effectiveTarget);
  const pickerCandidates = candidates.filter((c) =>
    pickingSlot === 'base'
      ? c.docIdHex !== effectiveTarget.docIdHex
      : c.docIdHex !== effectiveBase.docIdHex,
  );

  return (
    <div className="diff-panel stack">
      <div className="diff-panel__controls">
        <div className="diff-duel">
          <button
            type="button"
            className={[
              'diff-duel__side',
              'diff-duel__side--base',
              pickingSlot === 'base' ? 'diff-duel__side--selecting' : '',
              dropSlot === 'base' ? 'diff-duel__side--drop-target' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-pressed={pickingSlot === 'base'}
            draggable
            onDragStart={(e) => {
              setDragItemId(effectiveBase.docIdHex);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', effectiveBase.docIdHex);
            }}
            onDragOver={(e) => {
              if (!dragItemId || dragItemId === effectiveBase.docIdHex) {
                return;
              }
              e.preventDefault();
              setDropSlot('base');
            }}
            onDragLeave={() => {
              if (dropSlot === 'base') {
                setDropSlot(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              const sourceId = dragItemId || e.dataTransfer.getData('text/plain');
              setDragItemId(null);
              setDropSlot(null);
              if (sourceId && sourceId !== effectiveBase.docIdHex) {
                assignToSlot('base', sourceId);
              }
            }}
            onDragEnd={() => {
              setDragItemId(null);
              setDropSlot(null);
            }}
            onClick={() => setPickingSlot((prev) => (prev === 'base' ? null : 'base'))}
          >
            <span className="diff-duel__eyebrow">
              {pickingSlot === 'base'
                ? 'Selecionando Base...'
                : `Base (antes)${baseRole ? ` · ${baseRole}` : ''}`}
            </span>
            <strong className="diff-duel__title">{effectiveBase.title}</strong>
            <span className="diff-duel__meta gov-tabular">
              {itemNoun === 'proposta' ? `${effectiveBase.pickCount} pick(s) · ` : ''}
              {pickingSlot === 'base' ? 'Escolha abaixo' : 'Toque para trocar'}
            </span>
          </button>

          <button
            type="button"
            className="diff-duel__swap"
            onClick={handleSwap}
            title="Inverter direção da comparação"
            aria-label="Inverter base e comparada"
          >
            <MaterialIcon name="compare_arrows" />
          </button>

          <button
            type="button"
            className={[
              'diff-duel__side',
              'diff-duel__side--target',
              pickingSlot === 'target' ? 'diff-duel__side--selecting' : '',
              dropSlot === 'target' ? 'diff-duel__side--drop-target' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-pressed={pickingSlot === 'target'}
            draggable
            onDragStart={(e) => {
              setDragItemId(effectiveTarget.docIdHex);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', effectiveTarget.docIdHex);
            }}
            onDragOver={(e) => {
              if (!dragItemId || dragItemId === effectiveTarget.docIdHex) {
                return;
              }
              e.preventDefault();
              setDropSlot('target');
            }}
            onDragLeave={() => {
              if (dropSlot === 'target') {
                setDropSlot(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              const sourceId = dragItemId || e.dataTransfer.getData('text/plain');
              setDragItemId(null);
              setDropSlot(null);
              if (sourceId && sourceId !== effectiveTarget.docIdHex) {
                assignToSlot('target', sourceId);
              }
            }}
            onDragEnd={() => {
              setDragItemId(null);
              setDropSlot(null);
            }}
            onClick={() => setPickingSlot((prev) => (prev === 'target' ? null : 'target'))}
          >
            <span className="diff-duel__eyebrow">
              {pickingSlot === 'target'
                ? 'Selecionando Em análise...'
                : `Em análise (depois)${targetRole ? ` · ${targetRole}` : ''}`}
            </span>
            <strong className="diff-duel__title">{effectiveTarget.title}</strong>
            <span className="diff-duel__meta gov-tabular">
              {itemNoun === 'proposta' ? `${effectiveTarget.pickCount} pick(s) · ` : ''}
              {pickingSlot === 'target' ? 'Escolha abaixo' : 'Toque para trocar'}
            </span>
          </button>
        </div>

        {pickingSlot !== null && (
          <div className="diff-picker-panel" role="region" aria-label="Selecionar proposta">
            <div className="diff-picker-panel__head">
              <strong>
                {pickingSlot === 'base'
                  ? 'Escolha a proposta Base (antes)'
                  : 'Escolha a proposta Em análise (depois)'}
              </strong>
              <button
                type="button"
                className="icon-btn icon-btn--xs"
                onClick={() => setPickingSlot(null)}
                aria-label="Fechar seleção"
              >
                <MaterialIcon name="close" />
              </button>
            </div>
            <div className="diff-picker-list">
              {pickerCandidates.map((cand) => {
                const isActive =
                  pickingSlot === 'base'
                    ? cand.docIdHex === effectiveBase.docIdHex
                    : cand.docIdHex === effectiveTarget.docIdHex;
                const role = getRoleBadge(cand);
                return (
                  <button
                    key={cand.docIdHex}
                    type="button"
                    className={
                      isActive ? 'diff-picker-item diff-picker-item--active' : 'diff-picker-item'
                    }
                    draggable
                    onDragStart={(e) => {
                      setDragItemId(cand.docIdHex);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', cand.docIdHex);
                    }}
                    onDragEnd={() => {
                      setDragItemId(null);
                      setDropSlot(null);
                    }}
                    onClick={() => assignToSlot(pickingSlot, cand.docIdHex)}
                  >
                    <span className="diff-picker-item__title">{cand.title}</span>
                    <span className="diff-picker-item__meta gov-tabular">
                      {itemNoun === 'proposta' ? `${cand.pickCount} pick(s)` : ''}
                      {role ? ` · ${role}` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {quickShortcuts.length > 0 && (
          <div className="diff-reference-bar">
            {quickShortcuts.map((shortcut) => {
              const active = effectiveBase.docIdHex === shortcut.id;
              return (
                <button
                  key={shortcut.id}
                  type="button"
                  className={active ? 'diff-pill diff-pill--active' : 'diff-pill'}
                  onClick={() => assignToSlot('base', shortcut.id)}
                >
                  <MaterialIcon name={shortcut.icon} filled={active} />
                  <span>{shortcut.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <div
          className="diff-summary-chips gov-tabular"
          role="tablist"
          aria-label="Filtrar diferenças"
        >
          <button
            type="button"
            role="tab"
            aria-selected={filterMode === 'changes'}
            className={filterMode === 'changes' ? 'diff-pill diff-pill--active' : 'diff-pill'}
            onClick={() => setFilterMode('changes')}
          >
            Alterações ({changedCount})
          </button>
          {diff.summary.modified > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'MODIFIED'}
              className={filterMode === 'MODIFIED' ? 'diff-pill diff-pill--active' : 'diff-pill'}
              onClick={() => setFilterMode('MODIFIED')}
            >
              Modificados ({diff.summary.modified})
            </button>
          )}
          {diff.summary.added > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'ADDED'}
              className={filterMode === 'ADDED' ? 'diff-pill diff-pill--active' : 'diff-pill'}
              onClick={() => setFilterMode('ADDED')}
            >
              +{diff.summary.added} Adicionado(s)
            </button>
          )}
          {diff.summary.removed > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'REMOVED'}
              className={filterMode === 'REMOVED' ? 'diff-pill diff-pill--active' : 'diff-pill'}
              onClick={() => setFilterMode('REMOVED')}
            >
              -{diff.summary.removed} Removido(s)
            </button>
          )}
          {diff.summary.identical > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'IDENTICAL'}
              className={filterMode === 'IDENTICAL' ? 'diff-pill diff-pill--active' : 'diff-pill'}
              onClick={() => setFilterMode('IDENTICAL')}
            >
              Iguais ({diff.summary.identical})
            </button>
          )}
        </div>
      </div>

      {showTitleDiff && (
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

      {showDeadlineDiff && (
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

      {!hasAnyVisibleEntry && (
        <div className="empty-box">
          <p className="md-body-medium">
            {filterMode === 'changes'
              ? 'Nenhuma alteração encontrada entre as versões comparadas.'
              : 'Nenhum bloco nesta categoria.'}
          </p>
        </div>
      )}

      {visibleFields.length > 0 && (
        <div className="diff-entries-list">
          {visibleFields.map((entry) => {
            const refField = entry.targetField ?? entry.baseField;
            const kindLabel = refField ? FIELD_KIND_LABELS[refField.kind] : 'Campo';
            const label = refField?.label || kindLabel;

            const valueDelta =
              entry.status === 'MODIFIED' &&
              entry.baseField?.kind === 'VALUE' &&
              entry.targetField?.kind === 'VALUE'
                ? formatValueDelta(entry.baseField, entry.targetField)
                : null;

            const inlineTokens =
              entry.status === 'MODIFIED' &&
              ((entry.baseField?.kind === 'TEXT' && entry.targetField?.kind === 'TEXT') ||
                (entry.baseField?.kind === 'ARTICLE' && entry.targetField?.kind === 'ARTICLE'))
                ? computeInlineTextDiff(entry.baseField.text, entry.targetField.text)
                : null;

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
                  <div className="btn-row">
                    {valueDelta && (
                      <span className="chip chip--stze gov-tabular">{valueDelta}</span>
                    )}
                    <span className="chip">{badgeLabel[entry.status]}</span>
                  </div>
                </div>

                {entry.status === 'IDENTICAL' && (
                  <div className="diff-side diff-side--same">
                    {describeFieldCompact(entry.targetField)}
                  </div>
                )}

                {entry.status === 'ADDED' && (
                  <div className="diff-side diff-side--target">
                    {describeFieldCompact(entry.targetField)}
                  </div>
                )}

                {entry.status === 'REMOVED' && (
                  <div className="diff-side diff-side--base">
                    {describeFieldCompact(entry.baseField)}
                  </div>
                )}

                {entry.status === 'MODIFIED' && inlineTokens && (
                  <div className="diff-side diff-inline-box">
                    {inlineTokens.map((tok, idx) =>
                      tok.type === 'del' ? (
                        <del key={idx} className="diff-inline-del">
                          {tok.text}
                        </del>
                      ) : tok.type === 'ins' ? (
                        <ins key={idx} className="diff-inline-ins">
                          {tok.text}
                        </ins>
                      ) : (
                        <span key={idx}>{tok.text}</span>
                      ),
                    )}
                  </div>
                )}

                {entry.status === 'MODIFIED' &&
                  !inlineTokens &&
                  entry.baseField?.kind === 'TABLE' &&
                  entry.targetField?.kind === 'TABLE' && (
                    <div className="diff-table-wrap">
                      <table className="proposal-field-table diff-table">
                        <thead>
                          <tr>
                            {entry.targetField.columns.map((col, colIdx) => (
                              <th key={colIdx}>{col || `Coluna ${colIdx + 1}`}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {Array.from(
                            {
                              length: Math.max(
                                entry.baseField.rows.length,
                                entry.targetField.rows.length,
                              ),
                            },
                            (_, rowIdx) => {
                              const baseRow =
                                entry.baseField?.kind === 'TABLE'
                                  ? entry.baseField.rows[rowIdx]
                                  : undefined;
                              const targetRow =
                                entry.targetField?.kind === 'TABLE'
                                  ? entry.targetField.rows[rowIdx]
                                  : undefined;
                              const rowStatus = !baseRow
                                ? 'added'
                                : !targetRow
                                  ? 'removed'
                                  : 'both';
                              const colCount = Math.max(
                                baseRow?.length ?? 0,
                                targetRow?.length ?? 0,
                                entry.targetField?.kind === 'TABLE'
                                  ? entry.targetField.columns.length
                                  : 0,
                              );
                              return (
                                <tr key={rowIdx} className={`diff-table-row--${rowStatus}`}>
                                  {Array.from({ length: colCount }, (__, colIdx) => {
                                    const bVal = baseRow?.[colIdx] ?? '';
                                    const tVal = targetRow?.[colIdx] ?? '';
                                    if (rowStatus === 'added') {
                                      return (
                                        <td key={colIdx} className="diff-table-cell--added">
                                          {tVal}
                                        </td>
                                      );
                                    }
                                    if (rowStatus === 'removed') {
                                      return (
                                        <td key={colIdx} className="diff-table-cell--removed">
                                          {bVal}
                                        </td>
                                      );
                                    }
                                    if (bVal !== tVal) {
                                      return (
                                        <td key={colIdx} className="diff-table-cell--changed">
                                          <del className="diff-inline-del">{bVal || '—'}</del>{' '}
                                          <ins className="diff-inline-ins">{tVal || '—'}</ins>
                                        </td>
                                      );
                                    }
                                    return <td key={colIdx}>{tVal}</td>;
                                  })}
                                </tr>
                              );
                            },
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                {entry.status === 'MODIFIED' &&
                  !inlineTokens &&
                  !(entry.baseField?.kind === 'TABLE' && entry.targetField?.kind === 'TABLE') && (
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
    </div>
  );
}
