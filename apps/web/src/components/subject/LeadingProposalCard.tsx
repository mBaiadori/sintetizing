import type { MemberView, ProposalSummaryView } from '@sintetizing/domain';
import { computeHeatInfo, formatDeadlineShort, shortHex } from '../../utils/format.js';
import { MaterialIcon } from '../MaterialIcon.js';
import { PickButton } from '../PickButton.js';
import { ProposalFieldsRenderer } from '../ProposalDocumentFields.js';
import { SupportersCollapsible } from '../SupportersCollapsible.js';

export interface LeadingProposalCardProps {
  readonly proposal: ProposalSummaryView;
  readonly members: readonly MemberView[];
  readonly myPubHex: string;
  readonly busy: boolean;
  readonly isNewSinceSeen?: boolean | undefined;
  readonly onSupport: (docIdHex: string) => void;
  readonly onProposeImprovement: (proposal: ProposalSummaryView) => void;
  readonly onShare: (proposal: ProposalSummaryView) => void;
}

interface ProposalStatusMeta {
  readonly label: string;
  readonly icon: 'check_circle' | 'verified_user' | 'how_to_vote' | 'lock';
  readonly isHighlighted: boolean;
}

function getLeadingStatusMeta(proposal: ProposalSummaryView): ProposalStatusMeta {
  if (proposal.status === 'APPROVED') {
    return { label: 'Aprovada', icon: 'verified_user', isHighlighted: true };
  }
  if (proposal.status === 'CONSENSUS') {
    return { label: 'Consenso atingido', icon: 'check_circle', isHighlighted: true };
  }
  if (proposal.status === 'EXPIRED' || !proposal.isVotingOpen) {
    return { label: 'Mais apoiada (encerrada)', icon: 'lock', isHighlighted: false };
  }
  return { label: 'Mais apoiada', icon: 'how_to_vote', isHighlighted: true };
}

function formatSupportSummary(proposal: ProposalSummaryView): {
  readonly label: string;
  readonly progressPct: number | null;
  readonly quorumReached: boolean;
  readonly remainingText: string | null;
} {
  const hasQuorum = proposal.quorumPct !== null && proposal.requiredVotes > 0;
  if (!hasQuorum) {
    const noun = proposal.pickCount === 1 ? 'pick' : 'picks';
    return {
      label: `${proposal.pickCount} ${noun}`,
      progressPct: null,
      quorumReached: false,
      remainingText: null,
    };
  }

  const heat = computeHeatInfo(proposal.pickCount, proposal.requiredVotes);
  const remaining = Math.max(0, proposal.requiredVotes - proposal.pickCount);
  const remainingText = heat.quorumReached
    ? 'Quórum atingido'
    : `Faltam ${remaining} ${remaining === 1 ? 'pick' : 'picks'} para aprovar`;

  return {
    label: `${proposal.pickCount}/${proposal.requiredVotes} picks`,
    progressPct: heat.quorumProgressPct,
    quorumReached: heat.quorumReached,
    remainingText,
  };
}

/**
 * Documento Oficial (.stze) completo da proposta líder/vencedora exibido inline.
 */
export function LeadingProposalCard({
  proposal,
  members,
  myPubHex,
  busy,
  isNewSinceSeen = false,
  onSupport,
  onProposeImprovement,
  onShare,
}: LeadingProposalCardProps) {
  const isSupportedByMe = proposal.supporterPubs.includes(myPubHex);
  const statusMeta = getLeadingStatusMeta(proposal);
  const authorLabel = proposal.authorName?.trim() || shortHex(proposal.authorPubHex);
  const supportSummary = formatSupportSummary(proposal);
  const isLeaderStyled =
    statusMeta.isHighlighted || proposal.status === 'APPROVED' || proposal.status === 'CONSENSUS';
  const bodyText = proposal.body.trim();

  const cardClassName = isLeaderStyled
    ? 'official-proposal-doc official-proposal-doc--leader'
    : 'official-proposal-doc';

  return (
    <article className={cardClassName} aria-label={`Proposta líder: ${proposal.title}`}>
      <div
        className="btn-row"
        style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
      >
        <div className="btn-row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span className="official-proposal-doc__badge">
            <MaterialIcon name={statusMeta.icon} filled={statusMeta.isHighlighted} />
            <span>{statusMeta.label}</span>
          </span>
          {isNewSinceSeen && <span className="proposal-ranked-item__new-badge">Nova proposta</span>}
        </div>
        <PickButton
          count={proposal.pickCount}
          picked={isSupportedByMe}
          disabled={busy || !proposal.isVotingOpen}
          size="lg"
          onClick={() => onSupport(proposal.docIdHex)}
          ariaLabel={isSupportedByMe ? 'Proposta já apoiada por você' : 'Dar pick nesta proposta'}
          title={isSupportedByMe ? 'Você já deu pick' : 'Dar pick nesta proposta'}
        />
      </div>

      <h3 className="official-proposal-doc__title">{proposal.title}</h3>

      <div className="official-proposal-doc__meta">
        <span>Por {authorLabel}</span>
        {proposal.deadlineUnixSeconds !== null && (
          <span>
            {' · '}
            {proposal.isVotingOpen ? 'Prazo: ' : 'Encerrado em '}
            {formatDeadlineShort(proposal.deadlineUnixSeconds)}
          </span>
        )}
      </div>

      {bodyText.length > 0 && (
        <div className="official-proposal-doc__fields" style={{ whiteSpace: 'pre-wrap' }}>
          {bodyText}
        </div>
      )}

      {proposal.fields.length > 0 && <ProposalFieldsRenderer fields={proposal.fields} />}

      <div className="official-proposal-doc__progress">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <strong className="gov-tabular">{supportSummary.label}</strong>
          {supportSummary.remainingText !== null && <span>{supportSummary.remainingText}</span>}
        </div>
        {supportSummary.progressPct !== null && (
          <div
            className="progress-track"
            role="progressbar"
            aria-valuenow={supportSummary.progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Progresso de picks: ${supportSummary.label}`}
          >
            <div
              className={
                supportSummary.quorumReached ||
                proposal.status === 'APPROVED' ||
                proposal.status === 'CONSENSUS'
                  ? 'progress-fill progress-fill--consensus'
                  : 'progress-fill'
              }
              style={{ width: `${supportSummary.progressPct}%` }}
            />
          </div>
        )}
      </div>

      <SupportersCollapsible
        supporterPubs={proposal.supporterPubs}
        members={members}
        myPubHex={myPubHex}
      />

      <div className="official-proposal-doc__actions">
        <button
          type="button"
          className="btn btn--outlined btn--sm gov-touch-target"
          disabled={busy}
          onClick={() => onProposeImprovement(proposal)}
        >
          <MaterialIcon name="edit_note" />
          <span>Propor melhoria</span>
        </button>

        <button
          type="button"
          className="btn btn--outlined btn--sm gov-touch-target"
          disabled={busy}
          onClick={() => onShare(proposal)}
        >
          <MaterialIcon name="share" />
          <span>Compartilhar</span>
        </button>
      </div>
    </article>
  );
}
