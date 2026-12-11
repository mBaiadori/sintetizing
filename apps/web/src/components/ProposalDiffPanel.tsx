import * as RadixDialog from '@radix-ui/react-dialog';
import {
  diffProposals,
  type ProposalFieldDiffEntry,
  type ProposalFieldView,
  type ProposalSummaryView,
} from '@sintetizing/domain';
import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { useDrawerHistory } from '../hooks/useDrawerHistory.js';
import { formatDateMs, formatDeadlineShort, formatValueAmount, shortHex } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';
import { ProposalSingleFieldRenderer } from './ProposalDocumentFields.js';
import { Button } from './ui/index.js';

const FIELD_KIND_LABELS: Readonly<Record<ProposalFieldView['kind'], string>> = {
  SUBTITLE: 'Subtítulo',
  TEXT: 'Texto',
  VALUE: 'Valor',
  LINK: 'Link',
  MEDIA: 'Anexo',
  TABLE: 'Tabela',
  ARTICLE: 'Artigo',
};

type DiffFilterMode = 'all' | 'changes' | 'MODIFIED' | 'ADDED' | 'REMOVED';
type DiffSlot = 'tese' | 'antitese';
type DiffStep = 'setup' | 'compare';

interface TextDiffToken {
  readonly type: 'same' | 'del' | 'ins';
  readonly text: string;
}

const MAX_INLINE_DIFF_TOKENS = 320;
const TITLE_DIFF_KEY = '__title__';
const DEADLINE_DIFF_KEY = '__deadline__';

function mergeAdjacentTokens(tokens: readonly TextDiffToken[]): TextDiffToken[] {
  const merged: TextDiffToken[] = [];
  for (const token of tokens) {
    const prev = merged[merged.length - 1];
    if (prev && prev.type === token.type) {
      merged[merged.length - 1] = { type: prev.type, text: prev.text + token.text };
    } else {
      merged.push(token);
    }
  }
  return merged;
}

function computeInlineTextDiff(
  baseText: string,
  targetText: string,
): readonly TextDiffToken[] | null {
  if (baseText === targetText) {
    return null;
  }
  if (baseText.length === 0 && targetText.length > 0) {
    return [{ type: 'ins', text: targetText }];
  }
  if (targetText.length === 0 && baseText.length > 0) {
    return [{ type: 'del', text: baseText }];
  }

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

  const firstPass = mergeAdjacentTokens(raw);
  // Une espaços em branco isolados entre dois trechos inseridos ou dois removidos para manter o marca-texto contínuo.
  const smoothed = firstPass.map((tok, idx) => {
    const prev = firstPass[idx - 1];
    const next = firstPass[idx + 1];
    if (
      tok.type === 'same' &&
      /^\s+$/.test(tok.text) &&
      prev &&
      next &&
      prev.type === next.type &&
      (prev.type === 'ins' || prev.type === 'del')
    ) {
      return { type: prev.type, text: tok.text };
    }
    return tok;
  });

  return mergeAdjacentTokens(smoothed);
}

function renderTeseHighlightedTokens(tokens: readonly TextDiffToken[]) {
  return tokens.map((tok, idx) => {
    if (tok.type === 'same') {
      return <span key={idx}>{tok.text}</span>;
    }
    if (tok.type === 'ins') {
      return (
        <mark key={idx} className="diff-hl-mark">
          {tok.text}
        </mark>
      );
    }
    const prev = tokens[idx - 1];
    const next = tokens[idx + 1];
    if (prev?.type === 'ins' || next?.type === 'ins') {
      return null;
    }
    return (
      <span
        key={idx}
        className="diff-hl-omission"
        title="Trecho presente na Antítese foi removido aqui"
        aria-label="Trecho removido da Antítese"
      />
    );
  });
}

function renderAntiteseHighlightedTokens(tokens: readonly TextDiffToken[]) {
  return tokens.map((tok, idx) => {
    if (tok.type === 'same') {
      return <span key={idx}>{tok.text}</span>;
    }
    if (tok.type === 'del') {
      return (
        <mark key={idx} className="diff-hl-mark diff-hl-mark--antitese">
          {tok.text}
        </mark>
      );
    }
    const prev = tokens[idx - 1];
    const next = tokens[idx + 1];
    if (prev?.type === 'del' || next?.type === 'del') {
      return null;
    }
    return (
      <span
        key={idx}
        className="diff-hl-omission diff-hl-omission--antitese"
        title="Trecho adicionado na Tese neste ponto"
        aria-label="Trecho novo na Tese"
      />
    );
  });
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

function shouldIgnoreBlockClick(event: MouseEvent<HTMLElement>): boolean {
  const target = event.target as HTMLElement | null;
  if (!target) {
    return false;
  }
  if (target.closest('a, button')) {
    return true;
  }
  const selection = window.getSelection()?.toString() ?? '';
  return selection.length > 0;
}

export interface ProposalDiffPanelProps {
  readonly targetProposal: ProposalSummaryView;
  readonly candidates: readonly ProposalSummaryView[];
  readonly defaultBaseId?: string | null | undefined;
  readonly itemNoun?: string | undefined;
  readonly myPubHex?: string | undefined;
  readonly onExit?: (() => void) | undefined;
}

/**
 * Painel de comparação em dois passos:
 * 1) Definição explícita de Tese (verde) e Antítese (vermelho) via sheet inferior;
 * 2) Leitura do documento formatado com marca-texto interativo nas diferenças.
 */
export function ProposalDiffPanel({
  targetProposal,
  candidates,
  defaultBaseId,
  itemNoun = 'proposta',
  myPubHex,
  onExit,
}: ProposalDiffPanelProps) {
  const [step, setStep] = useState<DiffStep>('setup');
  const [teseId, setTeseId] = useState<string | null>(targetProposal.docIdHex);
  const [antiteseId, setAntiteseId] = useState<string | null>(null);
  const [pickingSlot, setPickingSlot] = useState<DiffSlot | null>(null);
  const [filterMode, setFilterMode] = useState<DiffFilterMode>('all');
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set());

  useDrawerHistory(pickingSlot !== null, () => setPickingSlot(null));

  useEffect(() => {
    setStep('setup');
    setTeseId(targetProposal.docIdHex);
    setAntiteseId(null);
    setPickingSlot(null);
    setFilterMode('all');
    setExpandedKeys(new Set());
  }, [targetProposal.docIdHex]);

  const teseProposal = useMemo(
    () => (teseId ? (candidates.find((c) => c.docIdHex === teseId) ?? null) : null),
    [candidates, teseId],
  );
  const antiteseProposal = useMemo(
    () => (antiteseId ? (candidates.find((c) => c.docIdHex === antiteseId) ?? null) : null),
    [candidates, antiteseId],
  );

  const leaderCandidate = useMemo(() => {
    const others = candidates.filter((c) => c.docIdHex !== targetProposal.docIdHex);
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
  }, [candidates, targetProposal.docIdHex]);

  // diffProposals(base, target): base = Antítese (vermelho), target = Tese (verde)
  const diff = useMemo(
    () =>
      teseProposal && antiteseProposal && teseProposal.docIdHex !== antiteseProposal.docIdHex
        ? diffProposals(antiteseProposal, teseProposal)
        : null,
    [antiteseProposal, teseProposal],
  );

  if (candidates.length < 2) {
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
    let nextTeseId = teseId;
    let nextAntiteseId = antiteseId;

    if (slot === 'tese') {
      if (docIdHex === antiteseId) {
        nextAntiteseId = teseId;
      }
      nextTeseId = docIdHex;
    } else {
      if (docIdHex === teseId) {
        nextTeseId = antiteseId;
      }
      nextAntiteseId = docIdHex;
    }

    setTeseId(nextTeseId);
    setAntiteseId(nextAntiteseId);
    setPickingSlot(null);
    setExpandedKeys(new Set());

    if (nextTeseId && nextAntiteseId && nextTeseId !== nextAntiteseId) {
      setFilterMode('all');
      setStep('compare');
    }
  };

  const handleSwap = () => {
    const nextTeseId = antiteseId;
    const nextAntiteseId = teseId;
    setTeseId(nextTeseId);
    setAntiteseId(nextAntiteseId);
    setExpandedKeys(new Set());

    if (nextTeseId && nextAntiteseId && nextTeseId !== nextAntiteseId) {
      setStep('compare');
    }
  };

  const toggleExpanded = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const isPickedByMe = (cand: ProposalSummaryView): boolean =>
    Boolean(myPubHex && cand.supporterPubs.includes(myPubHex));

  const getRoleBadge = (cand: ProposalSummaryView): string | null => {
    if (cand.docIdHex === targetProposal.docIdHex) {
      return 'Atual';
    }
    if (teseProposal?.parentHashHex && cand.docIdHex === teseProposal.parentHashHex) {
      return 'Original';
    }
    if (leaderCandidate && cand.docIdHex === leaderCandidate.docIdHex) {
      return 'Mais apoiada';
    }
    if (defaultBaseId && cand.docIdHex === defaultBaseId) {
      return 'Sugerida';
    }
    return null;
  };

  const formatCandidateMeta = (cand: ProposalSummaryView): string => {
    const author = cand.authorName?.trim();
    if (itemNoun === 'proposta') {
      const picks = `${cand.pickCount} ${cand.pickCount === 1 ? 'pick' : 'picks'}`;
      return author ? `${picks} · ${author}` : picks;
    }
    const blocks = `${cand.fields.length} ${cand.fields.length === 1 ? 'bloco' : 'blocos'}`;
    return author ? `${blocks} · ${author}` : blocks;
  };

  const renderPickerSheet = () => {
    if (!pickingSlot) {
      return null;
    }
    const isTese = pickingSlot === 'tese';
    const availableCandidates = candidates.filter(
      (c) => c.docIdHex !== teseId && c.docIdHex !== antiteseId,
    );

    return (
      <RadixDialog.Root
        open={true}
        onOpenChange={(open) => {
          if (!open) {
            setPickingSlot(null);
          }
        }}
      >
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="sheet-backdrop-fade fixed inset-0 z-90 bg-black/35 backdrop-blur-[2px]" />
          <RadixDialog.Content
            aria-describedby={undefined}
            onOpenAutoFocus={(e) => e.preventDefault()}
            className="sheet-slide-up fixed inset-x-0 bottom-0 z-91 mx-auto flex max-h-[82dvh] w-full max-w-[560px] flex-col rounded-t-2xl border border-b-0 border-outline-variant bg-surface-paper text-on-surface shadow-[0_-8px_28px_rgba(0,0,0,0.14)] outline-none"
          >
            <div className="diff-sheet__handle" aria-hidden="true" />

            <header className="diff-sheet__header">
              <div className="diff-sheet__title-wrap">
                <span
                  className={
                    isTese
                      ? 'diff-slot-dot diff-slot-dot--tese'
                      : 'diff-slot-dot diff-slot-dot--antitese'
                  }
                  aria-hidden="true"
                />
                <RadixDialog.Title className="m-0 text-base font-semibold leading-tight text-on-surface">
                  {isTese ? 'Tese' : 'Antítese'}
                </RadixDialog.Title>
              </div>
              <RadixDialog.Close
                type="button"
                aria-label="Fechar seleção"
                title="Fechar"
                className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
              >
                <MaterialIcon name="close" />
              </RadixDialog.Close>
            </header>

            <div className="diff-sheet__list">
              {availableCandidates.length === 0 ? (
                <div className="diff-sheet__empty">
                  <p className="md-body-medium">
                    {itemNoun === 'modelo'
                      ? 'Todos os modelos disponíveis já estão selecionados nos dois lados.'
                      : 'Todas as propostas disponíveis já estão selecionadas nos dois lados.'}
                  </p>
                  {teseProposal && antiteseProposal && (
                    <Button
                      variant="outlined"
                      size="sm"
                      onClick={() => {
                        handleSwap();
                        setPickingSlot(null);
                      }}
                    >
                      <MaterialIcon name="compare_arrows" />
                      <span>Inverter Tese e Antítese</span>
                    </Button>
                  )}
                </div>
              ) : (
                availableCandidates.map((cand) => {
                  const role = getRoleBadge(cand);
                  const pickedByMe = isPickedByMe(cand);

                  return (
                    <button
                      key={cand.docIdHex}
                      type="button"
                      className="diff-sheet__item"
                      onClick={() => assignToSlot(pickingSlot, cand.docIdHex)}
                    >
                      <span className="diff-sheet__item-main">
                        <span className="diff-sheet__item-title">{cand.title}</span>
                        <span className="diff-sheet__item-meta gov-tabular">
                          <span>{formatCandidateMeta(cand)}</span>
                          {role && <span className="diff-sheet__badge">{role}</span>}
                        </span>
                      </span>
                      {pickedByMe && (
                        <span className="diff-my-pick-badge" title="Você deu pick nesta proposta">
                          <MaterialIcon name="pick" filled />
                          <span>Seu pick</span>
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>
    );
  };

  if (step === 'setup' || !diff || !teseProposal || !antiteseProposal) {
    const teseRole = teseProposal ? getRoleBadge(teseProposal) : null;
    const antiteseRole = antiteseProposal ? getRoleBadge(antiteseProposal) : null;
    const nounCapitalized = itemNoun === 'modelo' ? 'modelo' : 'proposta';

    const helperHint =
      !teseProposal && !antiteseProposal
        ? 'Escolha a Tese e a Antítese para abrir a comparação.'
        : !antiteseProposal
          ? 'Selecione a Antítese (vermelho) para abrir a comparação.'
          : !teseProposal
            ? 'Selecione a Tese (verde) para abrir a comparação.'
            : null;

    return (
      <div className="diff-panel stack">
        <div className="diff-setup">
          <div className="diff-setup__header">
            <div className="diff-setup__top-row">
              {onExit ? (
                <Button variant="outlined" size="sm" onClick={onExit}>
                  <MaterialIcon name="arrow_back" />
                  <span>Voltar</span>
                </Button>
              ) : (
                <span />
              )}
              <span className="diff-step-pill">Passo 1 de 2</span>
            </div>
            <h2 className="diff-setup__title">O que será comparado?</h2>
            <p className="diff-setup__desc">
              Defina a <strong>Tese</strong> (verde) e a <strong>Antítese</strong> (vermelho). Você
              pode trocar qualquer um dos lados antes de comparar.
            </p>
          </div>

          <div className="diff-setup-slots">
            <button
              type="button"
              className={[
                'diff-slot-card',
                'diff-slot-card--tese',
                !teseProposal ? 'diff-slot-card--empty' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => setPickingSlot('tese')}
            >
              <span className="diff-slot-card__top">
                <span className="diff-slot-card__eyebrow diff-slot-card__eyebrow--tese">
                  <span className="diff-slot-dot diff-slot-dot--tese" aria-hidden="true" />
                  <span>Tese</span>
                  {teseRole && <span className="diff-slot-card__role">{teseRole}</span>}
                </span>
                {teseProposal && isPickedByMe(teseProposal) && (
                  <span className="diff-my-pick-badge" title="Você deu pick nesta proposta">
                    <MaterialIcon name="pick" filled />
                    <span>Seu pick</span>
                  </span>
                )}
              </span>
              <strong className="diff-slot-card__title">
                {teseProposal ? teseProposal.title : `Escolher ${nounCapitalized} (Tese)`}
              </strong>
              <span className="diff-slot-card__meta gov-tabular">
                {teseProposal
                  ? `${formatCandidateMeta(teseProposal)} · Toque para trocar`
                  : 'Toque para selecionar'}
              </span>
            </button>

            <button
              type="button"
              className="diff-duel__swap"
              disabled={!teseProposal && !antiteseProposal}
              onClick={handleSwap}
              title="Inverter Tese e Antítese"
              aria-label="Inverter Tese e Antítese"
            >
              <MaterialIcon name="compare_arrows" />
            </button>

            <button
              type="button"
              className={[
                'diff-slot-card',
                'diff-slot-card--antitese',
                !antiteseProposal ? 'diff-slot-card--empty' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => setPickingSlot('antitese')}
            >
              <span className="diff-slot-card__top">
                <span className="diff-slot-card__eyebrow diff-slot-card__eyebrow--antitese">
                  <span className="diff-slot-dot diff-slot-dot--antitese" aria-hidden="true" />
                  <span>Antítese</span>
                  {antiteseRole && <span className="diff-slot-card__role">{antiteseRole}</span>}
                </span>
                {antiteseProposal && isPickedByMe(antiteseProposal) && (
                  <span className="diff-my-pick-badge" title="Você deu pick nesta proposta">
                    <MaterialIcon name="pick" filled />
                    <span>Seu pick</span>
                  </span>
                )}
              </span>
              <strong className="diff-slot-card__title">
                {antiteseProposal
                  ? antiteseProposal.title
                  : `Escolher ${nounCapitalized} para contrapor`}
              </strong>
              <span className="diff-slot-card__meta gov-tabular">
                {antiteseProposal
                  ? `${formatCandidateMeta(antiteseProposal)} · Toque para trocar`
                  : 'Toque para abrir a lista e escolher'}
              </span>
            </button>
          </div>

          {helperHint && <p className="diff-setup-hint">{helperHint}</p>}
        </div>

        {renderPickerSheet()}
      </div>
    );
  }

  const headerChangedCount = (diff.titleChanged ? 1 : 0) + (diff.deadlineChanged ? 1 : 0);
  const changedFieldCount = diff.summary.modified + diff.summary.added + diff.summary.removed;
  const totalChangesCount = changedFieldCount + headerChangedCount;
  const distinctChangeKinds =
    (diff.summary.modified + headerChangedCount > 0 ? 1 : 0) +
    (diff.summary.added > 0 ? 1 : 0) +
    (diff.summary.removed > 0 ? 1 : 0);

  const visibleFields = diff.fields.filter((entry) => {
    if (filterMode === 'all') {
      return true;
    }
    if (filterMode === 'changes') {
      return entry.status !== 'IDENTICAL';
    }
    return entry.status === filterMode;
  });

  const showTitleSection =
    filterMode === 'all' ||
    (diff.titleChanged && (filterMode === 'changes' || filterMode === 'MODIFIED'));
  const showDeadlineSection =
    filterMode === 'all' ||
    (diff.deadlineChanged && (filterMode === 'changes' || filterMode === 'MODIFIED'));

  const expandableKeys: string[] = [];
  if (showTitleSection && diff.titleChanged) {
    expandableKeys.push(TITLE_DIFF_KEY);
  }
  if (showDeadlineSection && diff.deadlineChanged) {
    expandableKeys.push(DEADLINE_DIFF_KEY);
  }
  for (const entry of visibleFields) {
    if (entry.status === 'MODIFIED') {
      expandableKeys.push(entry.key);
    }
  }
  const allVisibleExpanded =
    expandableKeys.length > 0 && expandableKeys.every((k) => expandedKeys.has(k));

  const toggleExpandAll = () => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleExpanded) {
        for (const k of expandableKeys) {
          next.delete(k);
        }
      } else {
        for (const k of expandableKeys) {
          next.add(k);
        }
      }
      return next;
    });
  };

  const titleTokens = diff.titleChanged
    ? computeInlineTextDiff(diff.baseTitle, diff.targetTitle)
    : null;
  const titleExpanded = expandedKeys.has(TITLE_DIFF_KEY);
  const deadlineExpanded = expandedKeys.has(DEADLINE_DIFF_KEY);

  const authorLabel = teseProposal.authorName?.trim() || shortHex(teseProposal.authorPubHex);
  const hasVisibleContent = showTitleSection || showDeadlineSection || visibleFields.length > 0;

  const renderModifiedField = (entry: ProposalFieldDiffEntry) => {
    const baseField = entry.baseField;
    const targetField = entry.targetField;
    if (!baseField || !targetField) {
      return null;
    }

    const isExpanded = expandedKeys.has(entry.key);
    const kindLabel = FIELD_KIND_LABELS[targetField.kind];
    const labelChanged = baseField.label !== targetField.label;
    const labelTokens = labelChanged
      ? computeInlineTextDiff(baseField.label, targetField.label)
      : null;

    const textTokens =
      (baseField.kind === 'TEXT' && targetField.kind === 'TEXT') ||
      (baseField.kind === 'ARTICLE' && targetField.kind === 'ARTICLE')
        ? computeInlineTextDiff(baseField.text, targetField.text)
        : null;

    const valueDelta =
      baseField.kind === 'VALUE' && targetField.kind === 'VALUE'
        ? formatValueDelta(baseField, targetField)
        : null;

    const articleNumChanged =
      baseField.kind === 'ARTICLE' &&
      targetField.kind === 'ARTICLE' &&
      baseField.articleNum !== targetField.articleNum;

    const removedTableRows =
      baseField.kind === 'TABLE' &&
      targetField.kind === 'TABLE' &&
      baseField.rows.length > targetField.rows.length
        ? baseField.rows.length - targetField.rows.length
        : 0;

    const collapsedTableNode =
      baseField.kind === 'TABLE' && targetField.kind === 'TABLE' ? (
        <table className="proposal-field-table">
          <thead>
            <tr>
              {targetField.columns.map((col, colIdx) => {
                const colChanged = (baseField.columns[colIdx] ?? '') !== col;
                return (
                  <th key={colIdx} className={colChanged ? 'diff-table-cell--modified' : undefined}>
                    {col || `Coluna ${colIdx + 1}`}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {targetField.rows.map((row, rowIdx) => {
              const baseRow = baseField.rows[rowIdx];
              const isAddedRow = !baseRow;
              return (
                <tr key={rowIdx} className={isAddedRow ? 'diff-table-row--added' : undefined}>
                  {targetField.columns.map((_, colIdx) => {
                    const tVal = row[colIdx] ?? '';
                    const bVal = baseRow?.[colIdx] ?? '';
                    const cellModified = !isAddedRow && bVal !== tVal;
                    return (
                      <td
                        key={colIdx}
                        className={cellModified ? 'diff-table-cell--modified' : undefined}
                      >
                        {tVal}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : undefined;

    return (
      <div
        key={entry.key}
        className={[
          'diff-doc-block',
          'diff-doc-block--modified',
          isExpanded ? 'diff-doc-block--expanded' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={(e) => {
          if (!shouldIgnoreBlockClick(e)) {
            toggleExpanded(entry.key);
          }
        }}
      >
        <div className="diff-doc-block__bar">
          <span className="diff-doc-block__status diff-doc-block__status--modified">
            <span className="diff-doc-block__dot" aria-hidden="true" />
            <span>Alterado · {kindLabel}</span>
            {valueDelta && <span className="diff-doc-block__delta gov-tabular">{valueDelta}</span>}
            {removedTableRows > 0 && (
              <span className="diff-doc-block__delta">
                −{removedTableRows} {removedTableRows === 1 ? 'linha' : 'linhas'}
              </span>
            )}
          </span>
          <button
            type="button"
            className="diff-doc-block__toggle"
            aria-expanded={isExpanded}
            onClick={(e) => {
              e.stopPropagation();
              toggleExpanded(entry.key);
            }}
          >
            <span>{isExpanded ? 'Ocultar' : 'Ver Antítese'}</span>
            <MaterialIcon
              name={isExpanded ? 'expand_less' : 'expand_more'}
              className="gov-icon-xs"
            />
          </button>
        </div>

        <ProposalSingleFieldRenderer
          field={targetField}
          forceShowLabel={labelChanged}
          renderedLabel={labelTokens ? renderTeseHighlightedTokens(labelTokens) : undefined}
          renderedText={textTokens ? renderTeseHighlightedTokens(textTokens) : undefined}
          renderedArticleNum={
            articleNumChanged ? (
              <mark className="diff-hl-mark">{targetField.articleNum}</mark>
            ) : undefined
          }
          renderedAmount={
            targetField.kind === 'VALUE' ? (
              <mark className="diff-hl-mark">
                {formatValueAmount(targetField.amountCents, targetField.unit)}
              </mark>
            ) : undefined
          }
          renderedTable={collapsedTableNode}
        />

        {isExpanded && (
          <div className="diff-doc-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="diff-doc-drawer__eyebrow">
              <span className="diff-slot-dot diff-slot-dot--antitese" aria-hidden="true" />
              <span>Na Antítese</span>
              {labelChanged && (
                <span className="diff-doc-drawer__meta">
                  · Rótulo:{' '}
                  {labelTokens ? renderAntiteseHighlightedTokens(labelTokens) : baseField.label}
                </span>
              )}
              {articleNumChanged && baseField.kind === 'ARTICLE' && (
                <span className="diff-doc-drawer__meta">· Artigo {baseField.articleNum}</span>
              )}
            </div>

            {textTokens ? (
              <p className="diff-doc-drawer__text">{renderAntiteseHighlightedTokens(textTokens)}</p>
            ) : baseField.kind === 'TABLE' && targetField.kind === 'TABLE' ? (
              <div className="diff-table-wrap">
                <table className="proposal-field-table diff-table">
                  <thead>
                    <tr>
                      {Array.from(
                        { length: Math.max(baseField.columns.length, targetField.columns.length) },
                        (_, colIdx) => {
                          const bCol = baseField.columns[colIdx] ?? '';
                          const tCol = targetField.columns[colIdx] ?? '';
                          return (
                            <th key={colIdx}>
                              {bCol === tCol ? (
                                tCol || `Coluna ${colIdx + 1}`
                              ) : (
                                <>
                                  {bCol && <del className="diff-inline-del">{bCol}</del>}{' '}
                                  {tCol && <ins className="diff-inline-ins">{tCol}</ins>}
                                </>
                              )}
                            </th>
                          );
                        },
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from(
                      { length: Math.max(baseField.rows.length, targetField.rows.length) },
                      (_, rowIdx) => {
                        const baseRow = baseField.rows[rowIdx];
                        const targetRow = targetField.rows[rowIdx];
                        const rowStatus = !baseRow ? 'added' : !targetRow ? 'removed' : 'both';
                        const colCount = Math.max(
                          baseRow?.length ?? 0,
                          targetRow?.length ?? 0,
                          targetField.columns.length,
                          baseField.columns.length,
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
            ) : (
              <div className="diff-doc-drawer__field">
                <ProposalSingleFieldRenderer field={baseField} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="diff-panel stack">
      <div className="diff-compare-header">
        <div className="diff-compare-header__bar">
          <Button variant="outlined" size="sm" onClick={() => setStep('setup')}>
            <MaterialIcon name="arrow_back" />
            <span>Alterar seleção</span>
          </Button>
          <span className="diff-step-pill">Comparação</span>
        </div>

        {totalChangesCount > 0 && (
          <div className="diff-toolbar">
            <div
              className="diff-summary-chips gov-tabular"
              role="tablist"
              aria-label="Filtrar visualização"
            >
              <button
                type="button"
                role="tab"
                aria-selected={filterMode === 'all'}
                className={filterMode === 'all' ? 'diff-pill diff-pill--active' : 'diff-pill'}
                onClick={() => setFilterMode('all')}
              >
                Documento
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filterMode === 'changes'}
                className={filterMode === 'changes' ? 'diff-pill diff-pill--active' : 'diff-pill'}
                onClick={() => setFilterMode('changes')}
              >
                Só alterações ({totalChangesCount})
              </button>
              {distinctChangeKinds > 1 && diff.summary.modified + headerChangedCount > 0 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'MODIFIED'}
                  className={
                    filterMode === 'MODIFIED' ? 'diff-pill diff-pill--active' : 'diff-pill'
                  }
                  onClick={() => setFilterMode('MODIFIED')}
                >
                  Alterados ({diff.summary.modified + headerChangedCount})
                </button>
              )}
              {distinctChangeKinds > 1 && diff.summary.added > 0 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'ADDED'}
                  className={filterMode === 'ADDED' ? 'diff-pill diff-pill--active' : 'diff-pill'}
                  onClick={() => setFilterMode('ADDED')}
                >
                  +{diff.summary.added} Tese
                </button>
              )}
              {distinctChangeKinds > 1 && diff.summary.removed > 0 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'REMOVED'}
                  className={filterMode === 'REMOVED' ? 'diff-pill diff-pill--active' : 'diff-pill'}
                  onClick={() => setFilterMode('REMOVED')}
                >
                  −{diff.summary.removed} Antítese
                </button>
              )}
            </div>

            {expandableKeys.length > 0 && (
              <button
                type="button"
                className="diff-pill diff-pill--ghost"
                onClick={toggleExpandAll}
              >
                <MaterialIcon name={allVisibleExpanded ? 'unfold_less' : 'unfold_more'} />
                <span>{allVisibleExpanded ? 'Recolher' : 'Abrir alterações'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {totalChangesCount === 0 && (
        <div className="banner" role="status">
          <MaterialIcon name="check_circle" />
          <span>Os dois documentos têm conteúdo idêntico.</span>
        </div>
      )}

      {!hasVisibleContent ? (
        <div className="empty-box">
          <p className="md-body-medium">Nenhum trecho nesta categoria.</p>
        </div>
      ) : (
        <article className="diff-doc-paper" aria-label={`Comparação de ${teseProposal.title}`}>
          {(showTitleSection || showDeadlineSection) && (
            <header className="proposal-detail-header">
              {showTitleSection &&
                (diff.titleChanged ? (
                  <div
                    className={[
                      'diff-doc-block',
                      'diff-doc-block--modified',
                      titleExpanded ? 'diff-doc-block--expanded' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={(e) => {
                      if (!shouldIgnoreBlockClick(e)) {
                        toggleExpanded(TITLE_DIFF_KEY);
                      }
                    }}
                  >
                    <div className="diff-doc-block__bar">
                      <span className="diff-doc-block__status diff-doc-block__status--modified">
                        <span className="diff-doc-block__dot" aria-hidden="true" />
                        <span>Título alterado</span>
                      </span>
                      <button
                        type="button"
                        className="diff-doc-block__toggle"
                        aria-expanded={titleExpanded}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpanded(TITLE_DIFF_KEY);
                        }}
                      >
                        <span>{titleExpanded ? 'Ocultar' : 'Ver Antítese'}</span>
                        <MaterialIcon
                          name={titleExpanded ? 'expand_less' : 'expand_more'}
                          className="gov-icon-xs"
                        />
                      </button>
                    </div>
                    <h1 className="proposal-detail-header__title">
                      {titleTokens ? renderTeseHighlightedTokens(titleTokens) : diff.targetTitle}
                    </h1>
                    {titleExpanded && (
                      <div className="diff-doc-drawer" onClick={(e) => e.stopPropagation()}>
                        <div className="diff-doc-drawer__eyebrow">
                          <span
                            className="diff-slot-dot diff-slot-dot--antitese"
                            aria-hidden="true"
                          />
                          <span>Título na Antítese</span>
                        </div>
                        <p className="diff-doc-drawer__text">
                          {titleTokens
                            ? renderAntiteseHighlightedTokens(titleTokens)
                            : diff.baseTitle}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <h1 className="proposal-detail-header__title">{teseProposal.title}</h1>
                ))}

              {(filterMode === 'all' || showDeadlineSection) && (
                <div className="proposal-detail-header__meta">
                  {filterMode === 'all' && (
                    <span>
                      {authorLabel} · {formatDateMs(teseProposal.timestampMs)}
                    </span>
                  )}

                  {diff.deadlineChanged ? (
                    <div
                      className={[
                        'diff-doc-block',
                        'diff-doc-block--modified',
                        'diff-doc-block--compact',
                        deadlineExpanded ? 'diff-doc-block--expanded' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={(e) => {
                        if (!shouldIgnoreBlockClick(e)) {
                          toggleExpanded(DEADLINE_DIFF_KEY);
                        }
                      }}
                    >
                      <div className="diff-doc-block__bar">
                        <span className="diff-doc-block__status diff-doc-block__status--modified">
                          <span className="diff-doc-block__dot" aria-hidden="true" />
                          <span>
                            Prazo:{' '}
                            <mark className="diff-hl-mark">
                              {diff.targetDeadlineUnixSeconds !== null
                                ? formatDeadlineShort(diff.targetDeadlineUnixSeconds)
                                : 'Sem prazo'}
                            </mark>
                          </span>
                        </span>
                        <button
                          type="button"
                          className="diff-doc-block__toggle"
                          aria-expanded={deadlineExpanded}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpanded(DEADLINE_DIFF_KEY);
                          }}
                        >
                          <span>{deadlineExpanded ? 'Ocultar' : 'Ver Antítese'}</span>
                          <MaterialIcon
                            name={deadlineExpanded ? 'expand_less' : 'expand_more'}
                            className="gov-icon-xs"
                          />
                        </button>
                      </div>
                      {deadlineExpanded && (
                        <div className="diff-doc-drawer" onClick={(e) => e.stopPropagation()}>
                          <div className="diff-doc-drawer__eyebrow">
                            <span
                              className="diff-slot-dot diff-slot-dot--antitese"
                              aria-hidden="true"
                            />
                            <span>Prazo na Antítese:</span>
                            <strong className="text-on-surface">
                              {diff.baseDeadlineUnixSeconds !== null
                                ? formatDeadlineShort(diff.baseDeadlineUnixSeconds)
                                : 'Sem prazo'}
                            </strong>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    teseProposal.deadlineUnixSeconds !== null && (
                      <span>
                        {' · Prazo '}
                        {formatDeadlineShort(teseProposal.deadlineUnixSeconds)}
                      </span>
                    )
                  )}
                </div>
              )}
            </header>
          )}

          {visibleFields.length > 0 && (
            <div className="proposal-fields-view">
              {visibleFields.map((entry) => {
                if (entry.status === 'IDENTICAL' && entry.targetField) {
                  return <ProposalSingleFieldRenderer key={entry.key} field={entry.targetField} />;
                }

                if (entry.status === 'ADDED' && entry.targetField) {
                  return (
                    <div key={entry.key} className="diff-doc-block diff-doc-block--added">
                      <div className="diff-doc-block__bar">
                        <span className="diff-doc-block__status diff-doc-block__status--added">
                          <MaterialIcon name="add_circle" className="gov-icon-xs" />
                          <span>Novo na Tese</span>
                        </span>
                      </div>
                      <ProposalSingleFieldRenderer field={entry.targetField} />
                    </div>
                  );
                }

                if (entry.status === 'REMOVED' && entry.baseField) {
                  return (
                    <div key={entry.key} className="diff-doc-block diff-doc-block--removed">
                      <div className="diff-doc-block__bar">
                        <span className="diff-doc-block__status diff-doc-block__status--removed">
                          <MaterialIcon name="remove_circle" className="gov-icon-xs" />
                          <span>Apenas na Antítese</span>
                        </span>
                      </div>
                      <ProposalSingleFieldRenderer field={entry.baseField} />
                    </div>
                  );
                }

                if (entry.status === 'MODIFIED') {
                  return renderModifiedField(entry);
                }

                return null;
              })}
            </div>
          )}
        </article>
      )}

      {renderPickerSheet()}
    </div>
  );
}
