import type { ProposalSummaryView, ProposalTemplateSummaryView } from '@sintetizing/domain';
import { shortHex } from '../../utils/format.js';
import { inferProposalTemplate } from '../../utils/proposal-origin.js';
import { MaterialIcon } from '../MaterialIcon.js';
import { PickButton } from '../PickButton.js';

export interface ProposalRankedListProps {
  readonly proposals: readonly ProposalSummaryView[];
  readonly templates?: readonly ProposalTemplateSummaryView[] | undefined;
  readonly leadingProposalId: string | null;
  readonly mySupportedProposalId: string | null;
  readonly newProposalIds: ReadonlySet<string>;
  readonly allProposalsById: ReadonlyMap<string, ProposalSummaryView>;
  readonly myPubHex: string;
  readonly busy: boolean;
  readonly onSupport: (docIdHex: string) => void;
  readonly onOpenProposal: (docIdHex: string) => void;
}

function formatDateOnly(timestampMs: number): string {
  return new Date(timestampMs).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function getStatusLabel(proposal: ProposalSummaryView): string | null {
  if (proposal.status === 'APPROVED') {
    return 'Aprovada';
  }
  if (proposal.status === 'CONSENSUS') {
    return 'Consenso';
  }
  if (!proposal.isVotingOpen) {
    return 'Encerrada';
  }
  return null;
}

/**
 * Lista enxuta e sem bordas de propostas fechadas (.stze) com tracejado curvo para derivações.
 */
export function ProposalRankedList({
  proposals,
  templates = [],
  mySupportedProposalId,
  newProposalIds,
  allProposalsById,
  myPubHex,
  busy,
  onSupport,
  onOpenProposal,
}: ProposalRankedListProps) {
  if (proposals.length === 0) {
    return null;
  }

  const childrenByParent = new Map<string, ProposalSummaryView[]>();
  const roots: ProposalSummaryView[] = [];

  for (const prop of proposals) {
    if (prop.parentHashHex && allProposalsById.has(prop.parentHashHex)) {
      const list = childrenByParent.get(prop.parentHashHex);
      if (list) list.push(prop);
      else childrenByParent.set(prop.parentHashHex, [prop]);
    } else {
      roots.push(prop);
    }
  }

  const renderProposalNode = (prop: ProposalSummaryView) => {
    const isNew = newProposalIds.has(prop.docIdHex);
    const isSupported =
      mySupportedProposalId === prop.docIdHex || prop.supporterPubs.includes(myPubHex);
    const authorLabel = prop.authorName?.trim() || shortHex(prop.authorPubHex);
    const statusLabel = getStatusLabel(prop);
    const children = childrenByParent.get(prop.docIdHex) ?? [];
    const matchedTemplate = inferProposalTemplate(prop.fields, templates);
    const isOrphanFork = prop.parentHashHex !== null && !allProposalsById.has(prop.parentHashHex);
    const hasBadges = isNew || statusLabel !== null || matchedTemplate !== null || isOrphanFork;

    return (
      <div key={prop.docIdHex} className="proposal-tree-node">
        <article
          className="proposal-flat-row proposal-flat-row--clickable"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('button, a')) return;
            onOpenProposal(prop.docIdHex);
          }}
        >
          <div className="proposal-flat-row__main">
            {hasBadges && (
              <div className="proposal-flat-row__badges">
                {statusLabel !== null && (
                  <span className="official-proposal-doc__badge">{statusLabel}</span>
                )}
                {isNew && <span className="proposal-ranked-item__new-badge">Nova</span>}
                {isOrphanFork && (
                  <span className="proposal-origin-label proposal-origin-label--compact">
                    <MaterialIcon name="fork_right" className="gov-icon-xs" />
                    <span>Ramificação</span>
                  </span>
                )}
                {matchedTemplate && (
                  <span className="proposal-origin-label proposal-origin-label--compact proposal-origin-label--template">
                    <MaterialIcon name="edit_note" className="gov-icon-xs" />
                    <span>{matchedTemplate.title}</span>
                  </span>
                )}
              </div>
            )}

            <h3 className="proposal-flat-row__title">
              <button
                type="button"
                onClick={() => onOpenProposal(prop.docIdHex)}
                className="official-proposal-doc__open-btn"
              >
                {prop.title}
              </button>
            </h3>

            {(() => {
              const summaryField = prop.fields.find((f) => f.kind === 'SUMMARY');
              const summaryText =
                summaryField && summaryField.kind === 'SUMMARY'
                  ? summaryField.text.trim()
                  : prop.body.trim();
              return summaryText ? (
                <p className="proposal-flat-row__summary">{summaryText}</p>
              ) : null;
            })()}

            <div className="proposal-flat-row__meta">
              {authorLabel} · {formatDateOnly(prop.timestampMs)}
            </div>
          </div>

          <PickButton
            count={prop.pickCount}
            picked={isSupported}
            disabled={busy || !prop.isVotingOpen}
            size="md"
            onClick={() => onSupport(prop.docIdHex)}
            ariaLabel={isSupported ? 'Proposta já apoiada por você' : 'Dar pick nesta proposta'}
            title={isSupported ? 'Você já deu pick' : 'Dar pick nesta proposta'}
          />
        </article>

        {children.length > 0 && (
          <div className="fork-tree">
            {children.map((child) => (
              <div key={child.docIdHex} className="fork-tree__item">
                {renderProposalNode(child)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="proposal-ranked-list" aria-label="Propostas do assunto">
      {roots.map((root) => renderProposalNode(root))}
    </section>
  );
}
