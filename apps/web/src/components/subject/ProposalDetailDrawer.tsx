import type { MemberView, ProposalSummaryView } from '@sintetizing/domain';
import { useEffect } from 'react';
import {
  computeHeatInfo,
  formatDateMs,
  formatDeadlineShort,
  shortHex,
} from '../../utils/format.js';
import { MaterialIcon } from '../MaterialIcon.js';
import { ProposalDiffPanel } from '../ProposalDiffPanel.js';
import { ProposalFieldsRenderer } from '../ProposalDocumentFields.js';
import { SupportersCollapsible } from '../SupportersCollapsible.js';

export interface ProposalDetailDrawerProps {
  readonly proposal: ProposalSummaryView | null;
  readonly compareBaseProposal: ProposalSummaryView | null;
  readonly allProposals: readonly ProposalSummaryView[];
  readonly members: readonly MemberView[];
  readonly myPubHex: string;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onSupport: (docIdHex: string) => void;
  readonly onProposeImprovement: (proposal: ProposalSummaryView) => void;
  readonly onShare: (proposal: ProposalSummaryView) => void;
  readonly onSelectProposal: (docIdHex: string) => void;
  readonly onClearCompare: () => void;
}

function getStatusBadge(proposal: ProposalSummaryView): {
  readonly label: string;
  readonly className: string;
} {
  if (proposal.status === 'APPROVED' || proposal.status === 'CONSENSUS') {
    return { label: 'Aprovada', className: 'chip chip--memb' };
  }
  if (proposal.status === 'EXPIRED' || !proposal.isVotingOpen) {
    return { label: 'Encerrada', className: 'chip chip--left' };
  }
  return { label: 'Em aberto', className: 'chip chip--stze' };
}

function resolveAuthorLabel(
  proposal: ProposalSummaryView,
  members: readonly MemberView[],
  myPubHex: string,
): string {
  const member = members.find((item) => item.pubHex === proposal.authorPubHex);
  const name = proposal.authorName ?? member?.displayName ?? null;
  if (proposal.authorPubHex === myPubHex) {
    return name ? `${name} (você)` : 'Você';
  }
  return name ?? shortHex(proposal.authorPubHex);
}

/**
 * Gaveta de leitura integral de proposta estruturada (.stze), com acesso
 * a apoiadores, melhorias derivadas e comparação entre versões.
 */
export function ProposalDetailDrawer({
  proposal,
  compareBaseProposal,
  allProposals,
  members,
  myPubHex,
  busy,
  onClose,
  onSupport,
  onProposeImprovement,
  onShare,
  onSelectProposal,
  onClearCompare,
}: ProposalDetailDrawerProps) {
  useEffect(() => {
    if (!proposal) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [proposal, onClose]);

  if (!proposal) {
    return null;
  }

  const isCompareMode = compareBaseProposal !== null;
  const isSupportedByMe = proposal.supporterPubs.includes(myPubHex);
  const statusBadge = getStatusBadge(proposal);
  const authorLabel = resolveAuthorLabel(proposal, members, myPubHex);
  const heat = computeHeatInfo(proposal.pickCount, proposal.requiredVotes);
  const parentProposal = proposal.parentHashHex
    ? (allProposals.find((item) => item.docIdHex === proposal.parentHashHex) ?? null)
    : null;
  const derivedProposals = allProposals.filter((item) => item.parentHashHex === proposal.docIdHex);

  const supportSummary =
    proposal.quorumPct === null
      ? `${proposal.pickCount} ${proposal.pickCount === 1 ? 'apoio registrado' : 'apoios registrados'}`
      : proposal.status === 'APPROVED' || heat.quorumReached
        ? `Quórum atingido · ${proposal.pickCount} apoios`
        : `${proposal.pickCount} de ${proposal.requiredVotes} apoios necessários`;

  return (
    <div
      className="detail-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        className="detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="proposal-detail-drawer-heading"
      >
        <header className="detail-drawer__header">
          <div className="detail-drawer__context">
            <MaterialIcon name={isCompareMode ? 'compare_arrows' : 'description'} />
            <span id="proposal-detail-drawer-heading" className="detail-drawer__subject">
              {isCompareMode ? `Comparação · ${proposal.title}` : 'Documento da proposta'}
            </span>
          </div>

          <div className="detail-drawer__header-actions">
            {isCompareMode && (
              <button type="button" className="btn btn--outlined btn--sm" onClick={onClearCompare}>
                <MaterialIcon name="arrow_back" />
                <span>Voltar ao documento</span>
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              title="Fechar (Esc)"
              aria-label="Fechar"
            >
              <MaterialIcon name="close" />
            </button>
          </div>
        </header>

        <div className="detail-drawer__body">
          <div className="detail-drawer__reading stack">
            {isCompareMode ? (
              <ProposalDiffPanel
                targetProposal={proposal}
                candidates={allProposals}
                defaultBaseId={compareBaseProposal.docIdHex}
                myPubHex={myPubHex}
              />
            ) : (
              <>
                <div className="btn-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <span className={statusBadge.className}>{statusBadge.label}</span>
                  <span className="official-proposal-doc__meta">
                    Por {authorLabel} · {formatDateMs(proposal.timestampMs)}
                  </span>
                  {proposal.deadlineUnixSeconds !== null && (
                    <span className="official-proposal-doc__meta">
                      · Prazo: {formatDeadlineShort(proposal.deadlineUnixSeconds)}
                    </span>
                  )}
                </div>

                {parentProposal && (
                  <button
                    type="button"
                    className="btn btn--outlined btn--sm"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => onSelectProposal(parentProposal.docIdHex)}
                  >
                    <MaterialIcon name="arrow_back" />
                    <span>Melhoria sobre “{parentProposal.title}”</span>
                  </button>
                )}

                <h1 className="detail-drawer__title">{proposal.title}</h1>

                <section className="consensus-bar" aria-label="Progresso de apoios">
                  <div className="consensus-bar__header gov-tabular">
                    <strong className="consensus-bar__status">{supportSummary}</strong>
                    <span className="consensus-bar__meta">
                      {proposal.quorumPct === null
                        ? 'Assunto sem meta fixa de quórum'
                        : `Meta de quórum: ${proposal.quorumPct}%`}
                    </span>
                  </div>

                  {proposal.quorumPct !== null && (
                    <div className="progress-track" aria-hidden="true">
                      <div
                        className={
                          heat.quorumReached || proposal.status === 'APPROVED'
                            ? 'progress-fill progress-fill--consensus'
                            : 'progress-fill'
                        }
                        style={{ width: `${heat.quorumProgressPct}%` }}
                      />
                    </div>
                  )}
                </section>

                {!proposal.isVotingOpen && (
                  <div className="banner banner--warning" role="status">
                    <MaterialIcon name="lock" />
                    <span>
                      {isSupportedByMe
                        ? 'Prazo encerrado. Seu apoio foi registrado antes do fechamento.'
                        : 'Prazo encerrado. Esta proposta não recebe novos apoios.'}
                    </span>
                  </div>
                )}

                <ProposalFieldsRenderer fields={proposal.fields} />

                <SupportersCollapsible
                  supporterPubs={proposal.supporterPubs}
                  members={members}
                  myPubHex={myPubHex}
                />

                {derivedProposals.length > 0 && (
                  <section className="stack-xs" aria-label="Melhorias relacionadas">
                    <h2 className="md-title-medium">
                      Melhorias propostas ({derivedProposals.length})
                    </h2>
                    <div className="entity-list">
                      {derivedProposals.map((child) => (
                        <button
                          key={child.docIdHex}
                          type="button"
                          className="fork-child-row"
                          onClick={() => onSelectProposal(child.docIdHex)}
                        >
                          <div className="fork-child-item__main">
                            <span className="fork-child-item__title">{child.title}</span>
                            <span className="md-label-medium">
                              {resolveAuthorLabel(child, members, myPubHex)} ·{' '}
                              {formatDateMs(child.timestampMs)}
                            </span>
                          </div>
                          <span className="chip gov-tabular">
                            {child.pickCount} {child.pickCount === 1 ? 'apoio' : 'apoios'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </div>

        {!isCompareMode && (
          <footer
            className="official-proposal-doc__actions"
            style={{
              padding: '12px 24px',
              borderTop: '1px solid var(--gov-border-subtle)',
              backgroundColor: 'var(--md-sys-color-surface-container-lowest)',
            }}
          >
            <button
              type="button"
              className={isSupportedByMe ? 'btn btn--tonal' : 'btn btn--primary'}
              disabled={busy || !proposal.isVotingOpen || isSupportedByMe}
              onClick={() => onSupport(proposal.docIdHex)}
            >
              <MaterialIcon name={isSupportedByMe ? 'check_circle' : 'how_to_vote'} />
              <span>{isSupportedByMe ? 'Apoiada por você' : 'Apoiar proposta'}</span>
            </button>

            <button
              type="button"
              className="btn btn--outlined"
              disabled={busy}
              onClick={() => onProposeImprovement(proposal)}
            >
              <MaterialIcon name="edit_note" />
              <span>Propor melhoria</span>
            </button>

            <button
              type="button"
              className="btn btn--outlined"
              disabled={busy}
              onClick={() => onShare(proposal)}
            >
              <MaterialIcon name="share" />
              <span>Compartilhar</span>
            </button>
          </footer>
        )}
      </aside>
    </div>
  );
}
