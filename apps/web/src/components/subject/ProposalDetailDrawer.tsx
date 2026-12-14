import {
  findProposalBacklinks,
  type MemberView,
  type ProposalSummaryView,
} from '@sintetizing/domain';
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
import { ProposalBacklinksSection } from './ProposalBacklinksSection.js';
import { Button, Drawer } from '../ui/index.js';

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
  const backlinks = findProposalBacklinks(proposal.docIdHex, allProposals);

  const supportSummary =
    proposal.quorumPct === null
      ? `${proposal.pickCount} ${proposal.pickCount === 1 ? 'apoio registrado' : 'apoios registrados'}`
      : proposal.status === 'APPROVED' || heat.quorumReached
        ? `Quórum atingido · ${proposal.pickCount} apoios`
        : `${proposal.pickCount} de ${proposal.requiredVotes} apoios necessários`;

  const footerActions = !isCompareMode ? (
    <div className="flex flex-wrap gap-2">
      <Button
        variant={isSupportedByMe ? 'outlined' : 'primary'}
        disabled={busy || !proposal.isVotingOpen || isSupportedByMe}
        onClick={() => onSupport(proposal.docIdHex)}
      >
        <MaterialIcon name={isSupportedByMe ? 'check_circle' : 'how_to_vote'} />
        <span>{isSupportedByMe ? 'Apoiada por você' : 'Apoiar proposta'}</span>
      </Button>

      <Button variant="outlined" disabled={busy} onClick={() => onProposeImprovement(proposal)}>
        <MaterialIcon name="edit_note" />
        <span>Propor melhoria</span>
      </Button>

      <Button variant="outlined" disabled={busy} onClick={() => onShare(proposal)}>
        <MaterialIcon name="share" />
        <span>Compartilhar</span>
      </Button>
    </div>
  ) : undefined;

  return (
    <Drawer
      open={true}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      size="xl"
      closeLabel="Fechar"
      title={
        <span className="inline-flex items-center gap-2">
          <MaterialIcon name={isCompareMode ? 'compare_arrows' : 'description'} />
          <span className="truncate">
            {isCompareMode ? `Comparação · ${proposal.title}` : 'Documento da proposta'}
          </span>
        </span>
      }
      headerExtra={
        isCompareMode ? (
          <Button variant="outlined" size="sm" onClick={onClearCompare}>
            <MaterialIcon name="arrow_back" />
            <span>Voltar ao documento</span>
          </Button>
        ) : undefined
      }
      footer={footerActions}
    >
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
            <div className="flex flex-wrap items-center gap-2">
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
              <Button
                variant="outlined"
                size="sm"
                className="self-start"
                onClick={() => onSelectProposal(parentProposal.docIdHex)}
              >
                <MaterialIcon name="arrow_back" />
                <span>Melhoria sobre “{parentProposal.title}”</span>
              </Button>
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

            <ProposalFieldsRenderer
              fields={proposal.fields}
              resolveProposalById={(id) =>
                allProposals.find((item) => item.docIdHex.toLowerCase() === id.toLowerCase()) ??
                null
              }
              onNavigateProposal={onSelectProposal}
            />

            <SupportersCollapsible
              supporterPubs={proposal.supporterPubs}
              members={members}
              myPubHex={myPubHex}
            />

            <ProposalBacklinksSection backlinks={backlinks} onNavigateProposal={onSelectProposal} />

            {derivedProposals.length > 0 && (
              <section className="stack-xs" aria-label="Melhorias relacionadas">
                <h2 className="md-title-medium">Melhorias propostas ({derivedProposals.length})</h2>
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
    </Drawer>
  );
}
