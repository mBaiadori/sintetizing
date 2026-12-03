import type { ProposalSummaryView, SubjectSummaryView } from '@sintetizing/domain';
import { useEffect, useRef, useState } from 'react';
import type { GraphFocus } from '../../utils/sankey-graph.js';
import { MaterialIcon } from '../MaterialIcon.js';
import { OverflowMenu } from '../OverflowMenu.js';

export interface SubjectStageHeaderProps {
  readonly subject: SubjectSummaryView;
  readonly proposals: readonly ProposalSummaryView[];
  readonly categoryId: string;
  readonly categoryTitle: string;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onBackToHome: () => void;
  readonly onAddProposal: () => void;
  readonly onOpenGraph: (focus: GraphFocus) => void;
  readonly onHideSubject: (docIdHex: string) => Promise<void>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

interface RuleCueParts {
  readonly text: string;
  readonly pickCountText: string | null;
}

function buildConsultiveRuleCue(
  subject: SubjectSummaryView,
  proposals: readonly ProposalSummaryView[],
): RuleCueParts {
  if (proposals.some((p) => p.status === 'CONSENSUS')) {
    return { text: 'Consenso atingido', pickCountText: null };
  }
  if (proposals.some((p) => p.status === 'APPROVED')) {
    return { text: 'Decisão aprovada', pickCountText: null };
  }
  if (subject.isExpired) {
    return { text: 'Prazo encerrado', pickCountText: null };
  }
  const top = proposals[0]?.pickCount ?? 0;
  if (subject.deadlineUnixSeconds !== null) {
    const rem = subject.deadlineUnixSeconds * 1000 - Date.now();
    const when =
      rem <= DAY_MS ? 'Encerra hoje' : `Encerra em ${Math.max(1, Math.ceil(rem / DAY_MS))}d`;
    const countText = subject.requiredVotes > 0 ? `${top}/${subject.requiredVotes}` : `${top}`;
    return { text: when, pickCountText: countText };
  }
  if (subject.quorumPct !== null && subject.requiredVotes > 0) {
    const missing = Math.max(0, subject.requiredVotes - top);
    if (missing === 0) return { text: 'Quórum atingido', pickCountText: null };
    return { text: `Faltam ${missing}`, pickCountText: '' };
  }
  if (proposals.length === 0) {
    return { text: 'Sem propostas ainda', pickCountText: null };
  }
  return { text: 'Líder:', pickCountText: `${top}` };
}

/** Descrição clicável de 2 linhas com fade gradual apenas quando há conteúdo oculto. */
export function ExpandableDescription({ text }: { readonly text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const textRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    setExpanded(false);
  }, [text]);

  useEffect(() => {
    const el = textRef.current;
    if (!el || expanded) return;
    const measure = () => {
      setIsOverflowing(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded, text]);

  const trimmed = text.trim();
  if (!trimmed) return null;

  const className = expanded
    ? 'subject-stage-header__desc subject-stage-header__desc--expanded'
    : isOverflowing
      ? 'subject-stage-header__desc subject-stage-header__desc--faded'
      : 'subject-stage-header__desc';

  return (
    <button
      type="button"
      className={className}
      aria-expanded={expanded}
      onClick={() => setExpanded((prev) => !prev)}
    >
      <span ref={textRef} className="subject-stage-header__desc-text">
        {trimmed}
      </span>
    </button>
  );
}

/** Cabeçalho limpo do assunto: retorno, título completo, regra com ícone de pick e descrição expansível. */
export function SubjectStageHeader({
  subject,
  proposals,
  categoryId,
  categoryTitle,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onBackToHome,
  onAddProposal,
  onOpenGraph,
  onHideSubject,
}: SubjectStageHeaderProps) {
  const ruleCue = buildConsultiveRuleCue(subject, proposals);

  return (
    <>
      <header className="channel-topbar">
        <div className="channel-topbar__left">
          {sidebarCollapsed && (
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleSidebar}
              title="Mostrar barra lateral"
              aria-label="Mostrar barra lateral"
            >
              <MaterialIcon name="menu" />
            </button>
          )}
          <button
            type="button"
            className="subject-stage-header__back"
            onClick={onBackToHome}
            aria-label="Voltar para Início"
          >
            <MaterialIcon name="arrow_back" />
            <span>Início</span>
          </button>
        </div>
        <div className="channel-topbar__actions">
          <span className="chip">{categoryTitle}</span>
          <OverflowMenu
            label="Ações do assunto"
            items={[
              {
                id: 'graph',
                label: 'Ver no Grafo',
                icon: 'hub',
                onSelect: () =>
                  onOpenGraph({ kind: 'subject', categoryId, subjectScope: subject.scope }),
              },
              {
                id: 'hide',
                label: 'Ocultar assunto',
                icon: 'visibility_off',
                danger: true,
                dividerBefore: true,
                onSelect: () => void onHideSubject(subject.docIdHex),
              },
            ]}
          />
        </div>
      </header>

      <div className="subject-stage-header">
        <div className="subject-stage-header__title-row">
          <div className="subject-stage-header__heading-col">
            <h1 className="subject-stage-header__title">{subject.title}</h1>
            <p className="subject-stage-header__rule">
              <span>{ruleCue.text}</span>
              {ruleCue.pickCountText !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="subject-stage-header__rule-picks gov-tabular">
                    {ruleCue.pickCountText && <span>{ruleCue.pickCountText}</span>}
                    <MaterialIcon name="pick" filled />
                  </span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn subject-stage-header__add-btn"
            disabled={busy}
            onClick={onAddProposal}
            title="Nova proposta"
            aria-label="Nova proposta"
          >
            <MaterialIcon name="add" />
          </button>
        </div>
        <ExpandableDescription text={subject.body} />
      </div>
    </>
  );
}
