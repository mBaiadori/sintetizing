import type {
  MemberView,
  PickHistoryEntry,
  ProposalSummaryView,
  ProposalTemplateSummaryView,
  SharedDraftView,
  SubjectSummaryView,
  SubjectWorkshopView,
  TemplateCategorySummaryView,
} from '@sintetizing/domain';
import type { StoredChatFileRecord } from '@sintetizing/storage';
import { useEffect, useMemo, useState } from 'react';
import type {
  CreateProposalInput,
  PublishSharedDraftInput,
  SendChatMessageInput,
} from '../../hooks/useExplorer.js';
import { computeHeatInfo, shortHex } from '../../utils/format.js';
import type { GraphFocus } from '../../utils/sankey-graph.js';
import {
  compareProposalsRanked,
  loadSeenSubjectsMap,
  markSubjectSeen,
} from '../../utils/subject-attention.js';
import { MaterialIcon } from '../MaterialIcon.js';
import { PickButton } from '../PickButton.js';
import { ProposalDiffPanel } from '../ProposalDiffPanel.js';
import { ProposalFieldsRenderer } from '../ProposalDocumentFields.js';
import { SubjectWorkshopPanel } from '../SubjectWorkshopPanel.js';
import { SupportersCollapsible } from '../SupportersCollapsible.js';
import { ProposalComposerDrawer } from './ProposalComposerDrawer.js';
import { ProposalRankedList } from './ProposalRankedList.js';
import { SubjectStageHeader } from './SubjectStageHeader.js';

type WorkshopDrawerMode = 'closed' | 'chat' | 'drafts';

export interface SubjectStageViewProps {
  readonly communityId: string;
  readonly myPubHex: string;
  readonly members: readonly MemberView[];
  readonly categoryId: string;
  readonly categoryTitle: string;
  readonly subject: SubjectSummaryView;
  readonly proposals: readonly ProposalSummaryView[];
  readonly selectedProposalId: string | null;
  readonly templateCategories: readonly TemplateCategorySummaryView[];
  readonly templates: readonly ProposalTemplateSummaryView[];
  readonly workshop: SubjectWorkshopView | null;
  readonly chatFileRecord: StoredChatFileRecord | null;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly hiddenDocIds?: ReadonlySet<string> | undefined;
  readonly pickHistory?: readonly PickHistoryEntry[] | undefined;
  readonly onToggleSidebar: () => void;
  readonly onBackToHome: () => void;
  readonly onSelectProposal: (docIdHex: string | null) => void;
  readonly onCreateProposal: (input: CreateProposalInput) => Promise<string | null>;
  readonly onSendChatMessage: (input: SendChatMessageInput) => Promise<string | null>;
  readonly onPublishSharedDraft: (input: PublishSharedDraftInput) => Promise<string | null>;
  readonly onDeleteSharedDraft: (subjectScope: string, draftId: string) => Promise<void>;
  readonly onPromoteSharedDraft: (params: {
    readonly draft: SharedDraftView;
  }) => Promise<string | null>;
  readonly onPickProposal: (scope: string, docIdHex: string) => Promise<void>;
  readonly onShareProposal: (proposal: ProposalSummaryView) => Promise<void>;
  readonly onOpenGraph: (focus: GraphFocus) => void;
  readonly onHideSubject: (docIdHex: string) => Promise<void>;
}

function formatDateOnly(timestampMs: number): string {
  return new Date(timestampMs).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/** Palco do assunto: propostas fechadas com página dedicada + botões de Chat e Rascunhos. */
export function SubjectStageView(props: SubjectStageViewProps) {
  const {
    communityId,
    myPubHex,
    members,
    subject,
    proposals,
    selectedProposalId,
    busy,
    hiddenDocIds,
    pickHistory,
  } = props;
  const [workshopDrawer, setWorkshopDrawer] = useState<WorkshopDrawerMode>('closed');
  const [showDiff, setShowDiff] = useState(false);
  const [composer, setComposer] = useState<{ open: boolean; base: ProposalSummaryView | null }>({
    open: false,
    base: null,
  });
  const [visitNew, setVisitNew] = useState<{ key: string; ids: ReadonlySet<string> }>(() => ({
    key: '',
    ids: new Set(),
  }));

  const subjectProposals = useMemo(
    () =>
      proposals
        .filter(
          (p) =>
            p.scope === subject.scope &&
            !(hiddenDocIds?.has(p.docIdHex) ?? false) &&
            p.supersededByDocIdHex === null,
        )
        .sort(compareProposalsRanked),
    [hiddenDocIds, proposals, subject.scope],
  );
  const allProposalsById = useMemo(
    () => new Map(subjectProposals.map((p) => [p.docIdHex, p])),
    [subjectProposals],
  );
  const leading = subjectProposals[0] ?? null;
  const mySupported = useMemo(
    () =>
      myPubHex ? (subjectProposals.find((p) => p.supporterPubs.includes(myPubHex)) ?? null) : null,
    [myPubHex, subjectProposals],
  );
  const visitKey = `${communityId}:${subject.scope}`;

  // "Abriu, Viu, Está Visto": captura novidades na entrada e limpa o não-lido automaticamente
  useEffect(() => {
    const myLastPickMs = (pickHistory ?? []).reduce(
      (max, e) =>
        e.kind === 'PROPOSAL' &&
        e.authorPubHex === myPubHex &&
        e.scope === subject.scope &&
        e.timestampMs > max
          ? e.timestampMs
          : max,
      0,
    );
    const baseline = Math.max(myLastPickMs, loadSeenSubjectsMap(communityId)[subject.scope] ?? 0);
    setVisitNew((prev) => {
      if (prev.key === visitKey) return prev;
      const ids = new Set<string>();
      if (mySupported !== null) {
        for (const p of subjectProposals) {
          if (p.isVotingOpen && p.docIdHex !== mySupported.docIdHex && p.timestampMs > baseline) {
            ids.add(p.docIdHex);
          }
        }
      }
      return { key: visitKey, ids };
    });
    const maxTs = subjectProposals.reduce(
      (acc, p) => Math.max(acc, p.timestampMs),
      subject.timestampMs,
    );
    markSubjectSeen(communityId, subject.scope, Math.max(Date.now(), maxTs));
  }, [
    communityId,
    myPubHex,
    mySupported,
    pickHistory,
    subject.scope,
    subject.timestampMs,
    subjectProposals,
    visitKey,
  ]);

  useEffect(() => {
    setWorkshopDrawer('closed');
    setShowDiff(false);
    setComposer({ open: false, base: null });
  }, [subject.scope]);

  const newProposalIds = visitNew.key === visitKey ? visitNew.ids : new Set<string>();
  const selectedProposal = selectedProposalId
    ? (allProposalsById.get(selectedProposalId) ?? null)
    : null;

  const openProposalPage = (id: string) => {
    setShowDiff(false);
    setWorkshopDrawer('closed');
    props.onSelectProposal(id);
  };
  const closeProposalPage = () => {
    setShowDiff(false);
    props.onSelectProposal(null);
  };
  const supportProposal = (id: string) => {
    void props.onPickProposal(subject.scope, id);
  };

  const chatCount = props.workshop?.messages.length ?? 0;
  const draftsCount = props.workshop?.activeDrafts.length ?? 0;
  const selectedCompareBaseId = selectedProposal
    ? mySupported && mySupported.docIdHex !== selectedProposal.docIdHex
      ? mySupported.docIdHex
      : leading && leading.docIdHex !== selectedProposal.docIdHex
        ? leading.docIdHex
        : (subjectProposals.find((p) => p.docIdHex !== selectedProposal.docIdHex)?.docIdHex ?? null)
    : null;

  const renderProposalDocumentPage = (proposal: ProposalSummaryView) => {
    const authorLabel = proposal.authorName?.trim() || shortHex(proposal.authorPubHex);
    const heat = computeHeatInfo(proposal.pickCount, proposal.requiredVotes);
    const bodyText = proposal.body.trim();
    const supportSummary =
      proposal.quorumPct === null
        ? `${proposal.pickCount} ${proposal.pickCount === 1 ? 'pick' : 'picks'}`
        : proposal.status === 'APPROVED' || heat.quorumReached
          ? `Quórum atingido · ${proposal.pickCount} picks`
          : `${proposal.pickCount}/${proposal.requiredVotes} picks`;

    return (
      <div className="stack" style={{ gap: '10px' }}>
        {showDiff && selectedCompareBaseId ? (
          <section
            className="official-proposal-doc official-proposal-doc--seamless"
            aria-label="Comparação entre propostas"
          >
            <ProposalDiffPanel
              targetProposal={proposal}
              candidates={subjectProposals}
              defaultBaseId={selectedCompareBaseId}
              myPubHex={myPubHex}
            />
          </section>
        ) : (
          <article
            className="official-proposal-doc official-proposal-doc--seamless"
            aria-label={proposal.title}
          >
            <header className="proposal-detail-header">
              <h1 className="proposal-detail-header__title">{proposal.title}</h1>
              <div className="proposal-detail-header__meta">
                <span>
                  {authorLabel} · {formatDateOnly(proposal.timestampMs)}
                </span>
                {proposal.deadlineUnixSeconds !== null && (
                  <span>
                    {' · '}
                    {proposal.isVotingOpen ? 'Prazo ' : 'Encerrado '}
                    {new Date(proposal.deadlineUnixSeconds * 1000).toLocaleDateString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                    })}
                  </span>
                )}
              </div>
            </header>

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
                <strong className="gov-tabular">{supportSummary}</strong>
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
            </div>

            <SupportersCollapsible
              supporterPubs={proposal.supporterPubs}
              members={members}
              myPubHex={myPubHex}
            />
          </article>
        )}
      </div>
    );
  };

  return (
    <div className="subject-stage">
      {!selectedProposal && (
        <SubjectStageHeader
          subject={subject}
          proposals={subjectProposals}
          categoryId={props.categoryId}
          categoryTitle={props.categoryTitle}
          sidebarCollapsed={props.sidebarCollapsed}
          busy={busy}
          onToggleSidebar={props.onToggleSidebar}
          onBackToHome={props.onBackToHome}
          onAddProposal={() => setComposer({ open: true, base: null })}
          onOpenGraph={props.onOpenGraph}
          onHideSubject={props.onHideSubject}
        />
      )}

      <div className="subject-stage-body">
        {selectedProposal ? (
          renderProposalDocumentPage(selectedProposal)
        ) : subjectProposals.length === 0 ? (
          <section className="empty-state" aria-label="Nenhuma proposta ainda">
            <MaterialIcon name="description" />
            <h2 className="md-title-medium">Sem propostas ainda</h2>
            <p className="md-body-medium">
              Publique a primeira proposta ou alinhe ideias no chat e nos rascunhos.
            </p>
            <button
              type="button"
              className="btn btn--primary gov-touch-target"
              disabled={busy}
              onClick={() => setComposer({ open: true, base: null })}
            >
              <MaterialIcon name="add" />
              <span>Propor solução</span>
            </button>
          </section>
        ) : (
          <ProposalRankedList
            proposals={subjectProposals}
            leadingProposalId={leading?.docIdHex ?? null}
            mySupportedProposalId={mySupported?.docIdHex ?? null}
            newProposalIds={newProposalIds}
            allProposalsById={allProposalsById}
            myPubHex={myPubHex}
            busy={busy}
            onSupport={supportProposal}
            onOpenProposal={openProposalPage}
          />
        )}
      </div>

      {selectedProposal ? (
        <div className="workshop-corner-docks" aria-label="Ações da proposta">
          <button
            type="button"
            className="workshop-corner-btn"
            aria-label="Voltar para propostas"
            title="Voltar para propostas"
            onClick={closeProposalPage}
          >
            <MaterialIcon name="arrow_back" />
          </button>

          {selectedCompareBaseId && (
            <button
              type="button"
              className={
                showDiff ? 'workshop-corner-btn workshop-corner-btn--active' : 'workshop-corner-btn'
              }
              aria-label={showDiff ? 'Ver documento' : 'Comparar'}
              title={showDiff ? 'Ver documento' : 'Comparar'}
              aria-pressed={showDiff}
              onClick={() => setShowDiff((prev) => !prev)}
            >
              <MaterialIcon name="compare_arrows" />
            </button>
          )}

          <button
            type="button"
            className="workshop-corner-btn"
            aria-label="Sintetizar"
            title="Sintetizar"
            disabled={busy}
            onClick={() => setComposer({ open: true, base: selectedProposal })}
          >
            <MaterialIcon name="published_with_changes" />
          </button>

          <button
            type="button"
            className="workshop-corner-btn"
            aria-label="Compartilhar"
            title="Compartilhar"
            disabled={busy}
            onClick={() => void props.onShareProposal(selectedProposal)}
          >
            <MaterialIcon name="share" />
          </button>

          <PickButton
            count={selectedProposal.pickCount}
            picked={selectedProposal.supporterPubs.includes(myPubHex)}
            disabled={busy || !selectedProposal.isVotingOpen}
            size="lg"
            onClick={() => supportProposal(selectedProposal.docIdHex)}
            ariaLabel={
              selectedProposal.supporterPubs.includes(myPubHex)
                ? 'Proposta já apoiada por você'
                : 'Dar pick nesta proposta'
            }
            title={
              selectedProposal.supporterPubs.includes(myPubHex)
                ? 'Você já deu pick'
                : 'Dar pick nesta proposta'
            }
          />
        </div>
      ) : (
        <div className="workshop-corner-docks" aria-label="Chat e rascunhos">
          <button
            type="button"
            className="workshop-corner-btn"
            aria-label={`Chat (${chatCount})`}
            title="Abrir chat"
            onClick={() => setWorkshopDrawer('chat')}
          >
            <MaterialIcon name="chat" />
            {chatCount > 0 && <span className="workshop-corner-btn__badge">{chatCount}</span>}
          </button>

          <button
            type="button"
            className="workshop-corner-btn"
            aria-label={`Rascunhos (${draftsCount})`}
            title="Abrir rascunhos"
            onClick={() => setWorkshopDrawer('drafts')}
          >
            <MaterialIcon name="edit_note" />
            {draftsCount > 0 && <span className="workshop-corner-btn__badge">{draftsCount}</span>}
          </button>
        </div>
      )}

      {workshopDrawer !== 'closed' && (
        <div
          className="detail-drawer-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWorkshopDrawer('closed');
          }}
        >
          <aside
            className="detail-drawer workshop-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={workshopDrawer === 'chat' ? 'Chat do assunto' : 'Rascunhos do assunto'}
          >
            <header className="detail-drawer__header">
              <div className="detail-drawer__context">
                <MaterialIcon name={workshopDrawer === 'chat' ? 'chat' : 'edit_note'} />
                <span className="detail-drawer__subject">
                  {workshopDrawer === 'chat' ? 'Chat' : 'Rascunhos'}
                </span>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setWorkshopDrawer('closed')}
                aria-label="Fechar"
                title="Fechar"
              >
                <MaterialIcon name="close" />
              </button>
            </header>
            <div className="workshop-sheet__body">
              <SubjectWorkshopPanel
                mode={workshopDrawer === 'chat' ? 'chat-only' : 'drafts-only'}
                myPubHex={myPubHex}
                subject={subject}
                members={members}
                workshop={props.workshop}
                chatFileRecord={props.chatFileRecord}
                templateCategories={props.templateCategories}
                templates={props.templates}
                busy={busy}
                onSendChatMessage={props.onSendChatMessage}
                onPublishSharedDraft={props.onPublishSharedDraft}
                onDeleteSharedDraft={props.onDeleteSharedDraft}
                onPromoteSharedDraft={props.onPromoteSharedDraft}
                onOpenProposal={openProposalPage}
              />
            </div>
          </aside>
        </div>
      )}

      <ProposalComposerDrawer
        open={composer.open}
        subject={subject}
        baseProposal={composer.base}
        templateCategories={props.templateCategories}
        templates={props.templates}
        busy={busy}
        onClose={() => setComposer({ open: false, base: null })}
        onSubmit={props.onCreateProposal}
      />
    </div>
  );
}
