import * as RadixDialog from '@radix-ui/react-dialog';
import {
  diffProposals,
  type ProposalFieldDiffEntry,
  type ProposalFieldView,
  type ProposalSummaryView,
} from '@sintetizing/domain';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useDrawerHistory } from '../hooks/useDrawerHistory.js';
import { formatDateMs, formatDeadlineShort, formatValueAmount, shortHex } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';
import { PickButton } from './PickButton.js';
import { formatMetricDisplay, ProposalSingleFieldRenderer } from './ProposalDocumentFields.js';
import { Button } from './ui/index.js';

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

function renderAntiteseReadingTokens(tokens: readonly TextDiffToken[]) {
  return tokens.map((tok, idx) => {
    if (tok.type === 'same') {
      return <span key={idx}>{tok.text}</span>;
    }
    if (tok.type === 'del') {
      return (
        <mark key={idx} className="diff-hl-mark">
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
        className="diff-hl-omission"
        title="Trecho adicionado na Tese neste ponto"
        aria-label="Trecho novo na Tese"
      />
    );
  });
}

function renderTeseDrawerTokens(tokens: readonly TextDiffToken[]) {
  return tokens.map((tok, idx) => {
    if (tok.type === 'same') {
      return <span key={idx}>{tok.text}</span>;
    }
    if (tok.type === 'ins') {
      return (
        <mark key={idx} className="diff-hl-mark diff-hl-mark--tese">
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
        className="diff-hl-omission diff-hl-omission--tese"
        title="Trecho presente na Antítese foi removido na Tese"
        aria-label="Trecho removido na Tese"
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

function formatMetricDelta(
  base: Extract<ProposalFieldView, { kind: 'METRIC' }>,
  target: Extract<ProposalFieldView, { kind: 'METRIC' }>,
): string | null {
  if (base.unit.trim() !== target.unit.trim()) {
    return null;
  }
  const delta = target.value - base.value;
  if (!Number.isFinite(delta) || delta === 0) {
    return null;
  }
  const sign = delta > 0 ? '+' : '-';
  const absDelta = Number(Math.abs(delta).toPrecision(6));
  const unit = base.unit.trim() ? ` ${base.unit.trim()}` : '';
  if (base.value !== 0) {
    const pct = Math.round((Math.abs(delta) / Math.abs(base.value)) * 100);
    return `${sign}${absDelta}${unit} (${sign}${pct}%)`;
  }
  return `${sign}${absDelta}${unit}`;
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

function matchesSearchQuery(cand: ProposalSummaryView, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return true;
  }
  if (
    cand.title.toLowerCase().includes(q) ||
    (cand.authorName?.toLowerCase().includes(q) ?? false) ||
    cand.body.toLowerCase().includes(q)
  ) {
    return true;
  }
  for (const field of cand.fields) {
    if (field.label.toLowerCase().includes(q)) {
      return true;
    }
    switch (field.kind) {
      case 'TEXT':
      case 'SUMMARY':
        if (field.text.toLowerCase().includes(q)) return true;
        break;
      case 'ARTICLE':
        if (String(field.articleNum).includes(q) || field.text.toLowerCase().includes(q)) {
          return true;
        }
        break;
      case 'LINK':
        if (field.url.toLowerCase().includes(q)) return true;
        break;
      case 'VALUE':
        if (
          field.unit.toLowerCase().includes(q) ||
          formatValueAmount(field.amountCents, field.unit).toLowerCase().includes(q)
        ) {
          return true;
        }
        break;
      case 'TABLE':
        if (
          field.columns.some((col) => col.toLowerCase().includes(q)) ||
          field.rows.some((row) => row.some((cell) => cell.toLowerCase().includes(q)))
        ) {
          return true;
        }
        break;
      case 'SUBTITLE':
      case 'MEDIA':
        break;
      case 'METRIC':
        if (
          field.unit.toLowerCase().includes(q) ||
          formatMetricDisplay(field.value, field.uncertainty, field.unit).toLowerCase().includes(q)
        ) {
          return true;
        }
        break;
      case 'CITATION':
        if (
          field.reference.toLowerCase().includes(q) ||
          (field.url?.toLowerCase().includes(q) ?? false) ||
          (field.targetDocIdHex?.toLowerCase().includes(q) ?? false)
        ) {
          return true;
        }
        break;
    }
  }
  return false;
}

export interface ProposalDiffPanelProps {
  readonly targetProposal: ProposalSummaryView;
  readonly candidates: readonly ProposalSummaryView[];
  readonly defaultBaseId?: string | null | undefined;
  readonly initialTeseId?: string | null | undefined;
  readonly initialAntiteseId?: string | null | undefined;
  readonly floatingControls?: boolean | undefined;
  readonly busy?: boolean | undefined;
  readonly itemNoun?: string | undefined;
  readonly myPubHex?: string | undefined;
  readonly onPickAntitese?: ((docIdHex: string) => void) | undefined;
  readonly onOpenAntitese?: ((docIdHex: string) => void) | undefined;
  readonly onSelectionChange?:
    ((teseId: string | null, antiteseId: string | null) => void) | undefined;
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
  initialTeseId,
  initialAntiteseId,
  floatingControls = false,
  busy = false,
  itemNoun = 'proposta',
  myPubHex,
  onPickAntitese,
  onOpenAntitese,
  onSelectionChange,
  onExit,
}: ProposalDiffPanelProps) {
  const hasValidInitialPair = Boolean(
    initialTeseId &&
    initialAntiteseId &&
    initialTeseId !== initialAntiteseId &&
    candidates.some((c) => c.docIdHex === initialTeseId) &&
    candidates.some((c) => c.docIdHex === initialAntiteseId),
  );
  const resolvedInitialTeseId =
    initialTeseId ?? (initialAntiteseId ? null : targetProposal.docIdHex);
  const resolvedInitialAntiteseId = initialAntiteseId ?? null;

  const [step, setStep] = useState<DiffStep>(hasValidInitialPair ? 'compare' : 'setup');
  const [teseId, setTeseId] = useState<string | null>(resolvedInitialTeseId);
  const [antiteseId, setAntiteseId] = useState<string | null>(resolvedInitialAntiteseId);
  const [pickingSlot, setPickingSlot] = useState<DiffSlot | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<DiffFilterMode>('all');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set());

  const lastTargetDocIdRef = useRef(targetProposal.docIdHex);
  const syncedPairRef = useRef<{ tese: string | null; antitese: string | null }>({
    tese: resolvedInitialTeseId,
    antitese: resolvedInitialAntiteseId,
  });

  useDrawerHistory(pickingSlot !== null, () => setPickingSlot(null));

  useEffect(() => {
    const targetChanged = lastTargetDocIdRef.current !== targetProposal.docIdHex;
    const extTese = initialTeseId ?? null;
    const extAntitese = initialAntiteseId ?? null;
    const externalPairChanged =
      (initialTeseId !== undefined || initialAntiteseId !== undefined) &&
      (extTese !== syncedPairRef.current.tese || extAntitese !== syncedPairRef.current.antitese);

    if (!targetChanged && !externalPairChanged) {
      return;
    }

    lastTargetDocIdRef.current = targetProposal.docIdHex;
    const nextTese = initialTeseId ?? (initialAntiteseId ? null : targetProposal.docIdHex);
    const nextAntitese = initialAntiteseId ?? null;
    const validPair = Boolean(
      nextTese &&
      nextAntitese &&
      nextTese !== nextAntitese &&
      candidates.some((c) => c.docIdHex === nextTese) &&
      candidates.some((c) => c.docIdHex === nextAntitese),
    );

    syncedPairRef.current = { tese: nextTese, antitese: nextAntitese };
    setStep(validPair ? 'compare' : 'setup');
    setTeseId(nextTese);
    setAntiteseId(nextAntitese);
    setPickingSlot(null);
    setSearchQuery('');
    setFilterMode('all');
    setFilterMenuOpen(false);
    setExpandedKeys(new Set());
  }, [candidates, initialAntiteseId, initialTeseId, targetProposal.docIdHex]);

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

    syncedPairRef.current = { tese: nextTeseId, antitese: nextAntiteseId };
    setTeseId(nextTeseId);
    setAntiteseId(nextAntiteseId);
    setPickingSlot(null);
    setExpandedKeys(new Set());
    onSelectionChange?.(nextTeseId, nextAntiteseId);

    if (nextTeseId && nextAntiteseId && nextTeseId !== nextAntiteseId) {
      setFilterMode('all');
      setStep('compare');
    }
  };

  const handleSwap = () => {
    const nextTeseId = antiteseId;
    const nextAntiteseId = teseId;
    syncedPairRef.current = { tese: nextTeseId, antitese: nextAntiteseId };
    setTeseId(nextTeseId);
    setAntiteseId(nextAntiteseId);
    setExpandedKeys(new Set());
    onSelectionChange?.(nextTeseId, nextAntiteseId);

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
    const filteredCandidates = availableCandidates.filter((cand) =>
      matchesSearchQuery(cand, searchQuery),
    );

    return (
      <RadixDialog.Root
        open={true}
        onOpenChange={(open) => {
          if (!open) {
            setPickingSlot(null);
            setSearchQuery('');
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

            {availableCandidates.length > 0 && (
              <div className="diff-sheet__search">
                <MaterialIcon name="search" className="gov-icon-sm diff-sheet__search-icon" />
                <input
                  type="search"
                  className="diff-sheet__search-input"
                  placeholder={
                    itemNoun === 'modelo'
                      ? 'Buscar por título, autor ou texto...'
                      : 'Buscar por título, autor ou texto da proposta...'
                  }
                  aria-label="Buscar na lista"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery.length > 0 && (
                  <button
                    type="button"
                    className="diff-sheet__search-clear"
                    aria-label="Limpar busca"
                    onClick={() => setSearchQuery('')}
                  >
                    <MaterialIcon name="close" className="gov-icon-xs" />
                  </button>
                )}
              </div>
            )}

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
              ) : filteredCandidates.length === 0 ? (
                <div className="diff-sheet__empty">
                  <p className="md-body-medium">
                    Nenhum resultado encontrado para “{searchQuery.trim()}”.
                  </p>
                  <Button variant="outlined" size="sm" onClick={() => setSearchQuery('')}>
                    <span>Limpar busca</span>
                  </Button>
                </div>
              ) : (
                filteredCandidates.map((cand) => {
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
            {!floatingControls && (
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
            )}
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
              onClick={() => {
                setSearchQuery('');
                setPickingSlot('tese');
              }}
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
              onClick={() => {
                setSearchQuery('');
                setPickingSlot('antitese');
              }}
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

          <div className="diff-setup__actions">
            <Button
              variant="primary"
              disabled={!diff || !teseProposal || !antiteseProposal}
              onClick={() => {
                if (teseId && antiteseId && teseId !== antiteseId) {
                  syncedPairRef.current = { tese: teseId, antitese: antiteseId };
                  onSelectionChange?.(teseId, antiteseId);
                  setFilterMode('all');
                  setStep('compare');
                }
              }}
            >
              <MaterialIcon name="compare_arrows" />
              <span>Comparar</span>
            </Button>
          </div>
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

  const authorLabel =
    antiteseProposal.authorName?.trim() || shortHex(antiteseProposal.authorPubHex);
  const hasVisibleContent = showTitleSection || showDeadlineSection || visibleFields.length > 0;

  const renderModifiedField = (entry: ProposalFieldDiffEntry) => {
    const baseField = entry.baseField;
    const targetField = entry.targetField;
    if (!baseField || !targetField) {
      return null;
    }

    const isExpanded = expandedKeys.has(entry.key);
    const labelChanged = baseField.label !== targetField.label;
    const labelTokens = labelChanged
      ? computeInlineTextDiff(baseField.label, targetField.label)
      : null;

    const textTokens =
      (baseField.kind === 'TEXT' && targetField.kind === 'TEXT') ||
      (baseField.kind === 'SUMMARY' && targetField.kind === 'SUMMARY') ||
      (baseField.kind === 'ARTICLE' && targetField.kind === 'ARTICLE')
        ? computeInlineTextDiff(baseField.text, targetField.text)
        : null;

    const valueDelta =
      baseField.kind === 'VALUE' && targetField.kind === 'VALUE'
        ? formatValueDelta(baseField, targetField)
        : baseField.kind === 'METRIC' && targetField.kind === 'METRIC'
          ? formatMetricDelta(baseField, targetField)
          : null;

    const articleNumChanged =
      baseField.kind === 'ARTICLE' &&
      targetField.kind === 'ARTICLE' &&
      baseField.articleNum !== targetField.articleNum;

    const addedTeseTableRows =
      baseField.kind === 'TABLE' &&
      targetField.kind === 'TABLE' &&
      targetField.rows.length > baseField.rows.length
        ? targetField.rows.length - baseField.rows.length
        : 0;

    const collapsedTableNode =
      baseField.kind === 'TABLE' && targetField.kind === 'TABLE' ? (
        <table className="proposal-field-table">
          <thead>
            <tr>
              {baseField.columns.map((col, colIdx) => {
                const colChanged = (targetField.columns[colIdx] ?? '') !== col;
                return (
                  <th key={colIdx} className={colChanged ? 'diff-table-cell--modified' : undefined}>
                    {col || `Coluna ${colIdx + 1}`}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {baseField.rows.map((row, rowIdx) => {
              const targetRow = targetField.rows[rowIdx];
              const isOnlyInAntitese = !targetRow;
              return (
                <tr
                  key={rowIdx}
                  className={isOnlyInAntitese ? 'diff-table-row--removed' : undefined}
                >
                  {baseField.columns.map((_, colIdx) => {
                    const bVal = row[colIdx] ?? '';
                    const tVal = targetRow?.[colIdx] ?? '';
                    const cellModified = !isOnlyInAntitese && bVal !== tVal;
                    return (
                      <td
                        key={colIdx}
                        className={cellModified ? 'diff-table-cell--modified' : undefined}
                      >
                        {bVal}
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
        <button
          type="button"
          className="diff-doc-block__toggle"
          aria-expanded={isExpanded}
          aria-label={isExpanded ? 'Ocultar Tese' : 'Ver Tese'}
          title={isExpanded ? 'Ocultar Tese' : 'Ver Tese'}
          onClick={(e) => {
            e.stopPropagation();
            toggleExpanded(entry.key);
          }}
        >
          <MaterialIcon
            name={isExpanded ? 'visibility_off' : 'visibility'}
            className="gov-icon-xs"
          />
        </button>

        {(valueDelta || addedTeseTableRows > 0) && (
          <div className="diff-doc-block__meta">
            {valueDelta && <span className="diff-doc-block__delta gov-tabular">{valueDelta}</span>}
            {addedTeseTableRows > 0 && (
              <span className="diff-doc-block__delta">
                +{addedTeseTableRows} {addedTeseTableRows === 1 ? 'linha' : 'linhas'}
              </span>
            )}
          </div>
        )}

        <ProposalSingleFieldRenderer
          field={baseField}
          forceShowLabel={labelChanged}
          highlightClassName="diff-hl-mark"
          renderedLabel={labelTokens ? renderAntiteseReadingTokens(labelTokens) : undefined}
          renderedText={textTokens ? renderAntiteseReadingTokens(textTokens) : undefined}
          renderedArticleNum={
            articleNumChanged && baseField.kind === 'ARTICLE' ? (
              <mark className="diff-hl-mark">{baseField.articleNum}</mark>
            ) : baseField.kind === 'ARTICLE' ? (
              String(baseField.articleNum)
            ) : undefined
          }
          renderedAmount={
            baseField.kind === 'VALUE' ? (
              <mark className="diff-hl-mark">
                {formatValueAmount(baseField.amountCents, baseField.unit)}
              </mark>
            ) : baseField.kind === 'METRIC' ? (
              <mark className="diff-hl-mark">
                {formatMetricDisplay(baseField.value, baseField.uncertainty, baseField.unit)}
              </mark>
            ) : undefined
          }
          renderedTable={collapsedTableNode}
        />

        {isExpanded && (
          <div
            className="diff-doc-drawer diff-doc-drawer--tese"
            onClick={(e) => e.stopPropagation()}
          >
            {(labelChanged || (articleNumChanged && targetField.kind === 'ARTICLE')) && (
              <div className="diff-doc-drawer__meta">
                {labelChanged && (
                  <span>
                    {labelTokens ? renderTeseDrawerTokens(labelTokens) : targetField.label}
                  </span>
                )}
                {labelChanged && articleNumChanged && ' · '}
                {articleNumChanged && targetField.kind === 'ARTICLE' && (
                  <span>Artigo {targetField.articleNum}</span>
                )}
              </div>
            )}

            {textTokens ? (
              <p className="diff-doc-drawer__text">{renderTeseDrawerTokens(textTokens)}</p>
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
                <ProposalSingleFieldRenderer field={targetField} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const filterDockLabels: Readonly<Record<DiffFilterMode, string>> = {
    all: 'Tudo',
    changes: 'Mudanças',
    MODIFIED: 'Alterados',
    ADDED: '+ Tese',
    REMOVED: '− Antítese',
  };

  const filterOptions: readonly {
    readonly mode: DiffFilterMode;
    readonly label: string;
    readonly shortLabel: string;
  }[] = [
    { mode: 'all', label: 'Documento completo', shortLabel: 'Tudo' },
    ...(totalChangesCount > 0
      ? [
          {
            mode: 'changes' as const,
            label: `Só alterações (${totalChangesCount})`,
            shortLabel: 'Mudanças',
          },
        ]
      : []),
    ...(distinctChangeKinds > 1 && diff.summary.modified + headerChangedCount > 0
      ? [
          {
            mode: 'MODIFIED' as const,
            label: `Alterados (${diff.summary.modified + headerChangedCount})`,
            shortLabel: 'Alterados',
          },
        ]
      : []),
    ...(distinctChangeKinds > 1 && diff.summary.added > 0
      ? [
          {
            mode: 'ADDED' as const,
            label: `+${diff.summary.added} Tese`,
            shortLabel: '+ Tese',
          },
        ]
      : []),
    ...(distinctChangeKinds > 1 && diff.summary.removed > 0
      ? [
          {
            mode: 'REMOVED' as const,
            label: `−${diff.summary.removed} Antítese`,
            shortLabel: '− Antítese',
          },
        ]
      : []),
  ];

  return (
    <div
      className={floatingControls ? 'diff-panel diff-panel--docked stack' : 'diff-panel stack'}
      onClick={() => {
        if (filterMenuOpen) {
          setFilterMenuOpen(false);
        }
      }}
    >
      {!floatingControls && (
        <div className="diff-compare-header">
          <div className="diff-compare-header__bar">
            <Button
              variant="outlined"
              size="sm"
              onClick={() => {
                setStep('setup');
                onSelectionChange?.(teseId, null);
              }}
            >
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
                {filterOptions.map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    role="tab"
                    aria-selected={filterMode === opt.mode}
                    className={
                      filterMode === opt.mode ? 'diff-pill diff-pill--active' : 'diff-pill'
                    }
                    onClick={() => setFilterMode(opt.mode)}
                  >
                    {opt.label}
                  </button>
                ))}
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
      )}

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
        <article className="diff-doc-paper" aria-label={`Comparação de ${antiteseProposal.title}`}>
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
                    <button
                      type="button"
                      className="diff-doc-block__toggle"
                      aria-expanded={titleExpanded}
                      aria-label={titleExpanded ? 'Ocultar Tese' : 'Ver Tese'}
                      title={titleExpanded ? 'Ocultar Tese' : 'Ver Tese'}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpanded(TITLE_DIFF_KEY);
                      }}
                    >
                      <MaterialIcon
                        name={titleExpanded ? 'visibility_off' : 'visibility'}
                        className="gov-icon-xs"
                      />
                    </button>
                    <h1 className="proposal-detail-header__title">
                      {titleTokens ? renderAntiteseReadingTokens(titleTokens) : diff.baseTitle}
                    </h1>
                    {titleExpanded && (
                      <div
                        className="diff-doc-drawer diff-doc-drawer--tese"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <p className="diff-doc-drawer__text">
                          {titleTokens ? renderTeseDrawerTokens(titleTokens) : diff.targetTitle}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <h1 className="proposal-detail-header__title">{antiteseProposal.title}</h1>
                ))}

              {(filterMode === 'all' || showDeadlineSection) && (
                <div className="proposal-detail-header__meta">
                  {filterMode === 'all' && (
                    <span>
                      {authorLabel} · {formatDateMs(antiteseProposal.timestampMs)}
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
                      <button
                        type="button"
                        className="diff-doc-block__toggle"
                        aria-expanded={deadlineExpanded}
                        aria-label={deadlineExpanded ? 'Ocultar Tese' : 'Ver Tese'}
                        title={deadlineExpanded ? 'Ocultar Tese' : 'Ver Tese'}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpanded(DEADLINE_DIFF_KEY);
                        }}
                      >
                        <MaterialIcon
                          name={deadlineExpanded ? 'visibility_off' : 'visibility'}
                          className="gov-icon-xs"
                        />
                      </button>
                      <div className="diff-doc-block__meta">
                        <span>
                          Prazo:{' '}
                          <mark className="diff-hl-mark">
                            {diff.baseDeadlineUnixSeconds !== null
                              ? formatDeadlineShort(diff.baseDeadlineUnixSeconds)
                              : 'Sem prazo'}
                          </mark>
                        </span>
                      </div>
                      {deadlineExpanded && (
                        <div
                          className="diff-doc-drawer diff-doc-drawer--tese"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <p className="diff-doc-drawer__text">
                            {diff.targetDeadlineUnixSeconds !== null
                              ? formatDeadlineShort(diff.targetDeadlineUnixSeconds)
                              : 'Sem prazo'}
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    antiteseProposal.deadlineUnixSeconds !== null && (
                      <span>
                        {' · Prazo '}
                        {formatDeadlineShort(antiteseProposal.deadlineUnixSeconds)}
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
                      <ProposalSingleFieldRenderer
                        field={entry.targetField}
                        highlightClassName="diff-hl-mark diff-hl-mark--added"
                      />
                    </div>
                  );
                }

                if (entry.status === 'REMOVED' && entry.baseField) {
                  return (
                    <div key={entry.key} className="diff-doc-block diff-doc-block--removed">
                      <ProposalSingleFieldRenderer
                        field={entry.baseField}
                        highlightClassName="diff-hl-mark diff-hl-mark--removed"
                      />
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

      {floatingControls && (
        <div
          className="workshop-corner-docks"
          aria-label="Controles de leitura da comparação"
          onClick={(e) => e.stopPropagation()}
        >
          {filterMenuOpen && (
            <div className="diff-dock-popover" role="menu" aria-label="Filtrar comparação">
              {filterOptions.map((opt) => (
                <button
                  key={opt.mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={filterMode === opt.mode}
                  className={
                    filterMode === opt.mode
                      ? 'diff-dock-popover__item diff-dock-popover__item--active'
                      : 'diff-dock-popover__item'
                  }
                  onClick={() => {
                    setFilterMode(opt.mode);
                    setFilterMenuOpen(false);
                  }}
                >
                  <span>{opt.label}</span>
                  {filterMode === opt.mode && <MaterialIcon name="check" className="gov-icon-xs" />}
                </button>
              ))}
            </div>
          )}

          {onOpenAntitese && (
            <div className="diff-dock-item">
              <button
                type="button"
                className="workshop-corner-btn"
                aria-label="Abrir documento da antítese"
                title="Abrir documento da antítese"
                onClick={() => onOpenAntitese(antiteseProposal.docIdHex)}
              >
                <MaterialIcon name="description" />
              </button>
              <span className="diff-dock-label">Documento</span>
            </div>
          )}

          <div className="diff-dock-item">
            <button
              type="button"
              className="workshop-corner-btn"
              aria-label="Trocar documentos comparados"
              title="Trocar documentos comparados"
              onClick={() => {
                setFilterMenuOpen(false);
                setStep('setup');
              }}
            >
              <MaterialIcon name="compare_arrows" />
            </button>
            <span className="diff-dock-label">Trocar</span>
          </div>

          {totalChangesCount > 0 && (
            <div className="diff-dock-item">
              <button
                type="button"
                className={
                  filterMode !== 'all' || filterMenuOpen
                    ? 'workshop-corner-btn workshop-corner-btn--active'
                    : 'workshop-corner-btn'
                }
                aria-label="Filtrar diferenças"
                aria-expanded={filterMenuOpen}
                title="Filtrar diferenças"
                onClick={() => setFilterMenuOpen((prev) => !prev)}
              >
                <MaterialIcon name="filter_list" />
              </button>
              <span className="diff-dock-label">{filterDockLabels[filterMode]}</span>
            </div>
          )}

          {expandableKeys.length > 0 && (
            <div className="diff-dock-item">
              <button
                type="button"
                className={
                  allVisibleExpanded
                    ? 'workshop-corner-btn workshop-corner-btn--active'
                    : 'workshop-corner-btn'
                }
                aria-label={allVisibleExpanded ? 'Recolher trechos' : 'Abrir trechos'}
                aria-pressed={allVisibleExpanded}
                title={allVisibleExpanded ? 'Recolher trechos' : 'Abrir trechos'}
                onClick={toggleExpandAll}
              >
                <MaterialIcon name={allVisibleExpanded ? 'visibility_off' : 'visibility'} />
              </button>
              <span className="diff-dock-label">{allVisibleExpanded ? 'Fechar' : 'Abrir'}</span>
            </div>
          )}

          {onPickAntitese && (
            <div className="diff-dock-item">
              <PickButton
                count={antiteseProposal.pickCount}
                picked={Boolean(myPubHex && antiteseProposal.supporterPubs.includes(myPubHex))}
                disabled={busy || !antiteseProposal.isVotingOpen}
                size="lg"
                onClick={() => onPickAntitese(antiteseProposal.docIdHex)}
                ariaLabel={
                  myPubHex && antiteseProposal.supporterPubs.includes(myPubHex)
                    ? 'Antítese já apoiada por você'
                    : 'Dar pick nesta antítese'
                }
                title={
                  myPubHex && antiteseProposal.supporterPubs.includes(myPubHex)
                    ? 'Você já deu pick nesta antítese'
                    : 'Dar pick nesta antítese'
                }
              />
              <span className="diff-dock-label">Pick</span>
            </div>
          )}
        </div>
      )}

      {renderPickerSheet()}
    </div>
  );
}
