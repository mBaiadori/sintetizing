import {
  analyzeProposalDraftSimilarity,
  buildChatSynthesisExportMarkdown,
  buildLexicalCorpus,
  buildProposalDraftExportMarkdown,
  buildProposalToc,
  buildProposalsLexicalCorpus,
  buildSubjectSynthesisExportMarkdown,
  computeProposalContentHash,
  convertProposalFieldsToTemplateExamples,
  findProposalBacklinks,
  type ImportedProposalData,
  instantiateTemplateFields,
  type MemberView,
  type PickHistoryEntry,
  type ProposalSummaryView,
  type ProposalTemplateSummaryView,
  resolveSubjectSuggestedTemplate,
  searchLexicalCorpus,
  type SharedDraftView,
  type SubjectSummaryView,
  type SubjectWorkshopView,
  type TemplateCategorySummaryView,
} from '@sintetizing/domain';
import type { ProposalDraftRecord, StoredChatFileRecord } from '@sintetizing/storage';
import {
  FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useComposerHistory } from '../../hooks/useComposerHistory.js';
import { useDebouncedValue } from '../../hooks/useDebouncedValue.js';
import { useDrawerHistory } from '../../hooks/useDrawerHistory.js';
import type {
  CreateProposalInput,
  CreateProposalTemplateInput,
  PublishSharedDraftInput,
  SaveDraftInput,
  SendChatMessageInput,
} from '../../hooks/useExplorer.js';
import { computeHeatInfo, shortHex } from '../../utils/format.js';
import {
  cloneDraftFields,
  formatDraftUpdatedAt,
  generateLocalDraftId,
  hasDraftContent,
} from '../../utils/local-drafts.js';
import { inferProposalTemplate } from '../../utils/proposal-origin.js';
import type { GraphFocus } from '../../utils/sankey-graph.js';
import {
  compareProposalsRanked,
  loadSeenSubjectsMap,
  markSubjectSeen,
} from '../../utils/subject-attention.js';
import { MaterialIcon } from '../MaterialIcon.js';
import { PickButton } from '../PickButton.js';
import { ProposalDiffPanel } from '../ProposalDiffPanel.js';
import {
  createDefaultField,
  localInputToUnixSeconds,
  ProposalFieldsRenderer,
  unixSecondsToLocalInput,
  validateProposalDocument,
} from '../ProposalDocumentFields.js';
import { SelectMenu } from '../SelectMenu.js';
import {
  SimilarityDetailsModal,
  SimilarityInputAlertButton,
  type SimilarityNotice,
} from '../SimilaritySuggestionsBanner.js';
import { SubjectWorkshopPanel } from '../SubjectWorkshopPanel.js';
import { SupportersCollapsible } from '../SupportersCollapsible.js';
import { Button, Dialog, Drawer, Field, Input } from '../ui/index.js';
import { type AiAssistantModalMode, ProposalAiAssistantModal } from './ProposalAiAssistantModal.js';
import { loadLocalAiPromptMd } from '../../services/local-ai-prompt.js';
import { ProposalBacklinksSection } from './ProposalBacklinksSection.js';
import { ProposalDocumentEditor } from './ProposalDocumentEditor.js';
import { ProposalRankedList } from './ProposalRankedList.js';
import { ProposalTocSidebar } from './ProposalTocSidebar.js';
import { SubjectStageHeader } from './SubjectStageHeader.js';
import { TemplatePickerSheet } from './TemplatePickerSheet.js';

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
  readonly diffMode?: boolean | undefined;
  readonly diffTeseId?: string | null | undefined;
  readonly diffAntiteseId?: string | null | undefined;
  readonly templateCategories: readonly TemplateCategorySummaryView[];
  readonly templates: readonly ProposalTemplateSummaryView[];
  readonly workshop: SubjectWorkshopView | null;
  readonly chatFileRecord: StoredChatFileRecord | null;
  readonly localDrafts?: readonly ProposalDraftRecord[] | undefined;
  readonly initialDraftId?: string | null | undefined;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly hiddenDocIds?: ReadonlySet<string> | undefined;
  readonly pickHistory?: readonly PickHistoryEntry[] | undefined;
  readonly onToggleSidebar: () => void;
  readonly onBackToHome: () => void;
  readonly onClearInitialDraft?: (() => void) | undefined;
  readonly onSaveDraft?: ((input: SaveDraftInput) => Promise<void>) | undefined;
  readonly onDeleteDraft?: ((draftId: string) => Promise<void>) | undefined;
  readonly onSelectProposal: (docIdHex: string | null) => void;
  readonly onOpenDiff?:
    | ((
        proposalId: string,
        selection?: {
          readonly teseId: string | null;
          readonly antiteseId: string | null;
        },
        replace?: boolean,
      ) => void)
    | undefined;
  readonly onCloseDiff?: ((proposalId: string) => void) | undefined;
  readonly onCreateProposal: (input: CreateProposalInput) => Promise<string | null>;
  readonly onCreateProposalTemplate?:
    ((input: CreateProposalTemplateInput) => Promise<string | null>) | undefined;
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

function readSavedStageScroll(key: string): number {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) {
      return 0;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeSavedStageScroll(key: string, scrollTop: number): void {
  try {
    window.sessionStorage.setItem(key, String(Math.round(scrollTop)));
  } catch {
    // Ignore storage quota errors
  }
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
  useDrawerHistory(workshopDrawer !== 'closed', () => setWorkshopDrawer('closed'));
  const showDiff = Boolean(props.diffMode && selectedProposalId);
  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollPositionsRef = useRef<Map<string, number>>(new Map());
  const [composer, setComposer] = useState<{ open: boolean; base: ProposalSummaryView | null }>({
    open: false,
    base: null,
  });
  const composerHistory = useComposerHistory({
    title: '',
    deadlineInput: '',
    fields: [createDefaultField('TEXT')],
    appliedTemplate: null,
  });
  const {
    title: composerTitle,
    deadlineInput: composerDeadlineInput,
    fields: composerFields,
    appliedTemplate,
  } = composerHistory.present;
  const [composerError, setComposerError] = useState<string | null>(null);
  const [duplicateProposalMatch, setDuplicateProposalMatch] = useState<ProposalSummaryView | null>(
    null,
  );
  const [aiModalMode, setAiModalMode] = useState<AiAssistantModalMode | null>(null);
  useDrawerHistory(aiModalMode !== null, () => setAiModalMode(null));
  const [templateSheetOpen, setTemplateSheetOpen] = useState(false);
  useDrawerHistory(templateSheetOpen, () => setTemplateSheetOpen(false));
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [templateOfferDismissed, setTemplateOfferDismissed] = useState(false);
  const [templateModalSource, setTemplateModalSource] = useState<ProposalSummaryView | null>(null);
  const [newTplTitle, setNewTplTitle] = useState('');
  const [newTplCategoryId, setNewTplCategoryId] = useState('');
  const [newTplUseExamples, setNewTplUseExamples] = useState(true);
  const [newTplError, setNewTplError] = useState<string | null>(null);
  const [proposalSimilarityModalOpen, setProposalSimilarityModalOpen] = useState(false);
  const [tplSimilarityModalOpen, setTplSimilarityModalOpen] = useState(false);
  const [draftSaveState, setDraftSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const activeDraftIdRef = useRef<string | null>(null);
  const draftWasPersistedRef = useRef(false);
  const draftHasEditedRef = useRef(false);
  const draftDiscardedRef = useRef(false);
  const lastSavedSignatureRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const [visitNew, setVisitNew] = useState<{ key: string; ids: ReadonlySet<string> }>(() => ({
    key: '',
    ids: new Set(),
  }));

  const subjectLocalDrafts = useMemo(
    () => (props.localDrafts ?? []).filter((d) => d.subjectScope === subject.scope),
    [props.localDrafts, subject.scope],
  );

  const suggestedTemplate = useMemo(
    () => resolveSubjectSuggestedTemplate(subject, props.templates),
    [props.templates, subject],
  );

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
  const communityProposalsById = useMemo(
    () => new Map(proposals.map((p) => [p.docIdHex.toLowerCase(), p])),
    [proposals],
  );
  const [tocDrawerOpen, setTocDrawerOpen] = useState(false);
  const leading = subjectProposals[0] ?? null;
  const mySupported = useMemo(
    () =>
      myPubHex ? (subjectProposals.find((p) => p.supporterPubs.includes(myPubHex)) ?? null) : null,
    [myPubHex, subjectProposals],
  );
  const proposalsCorpus = useMemo(
    () => buildProposalsLexicalCorpus(subjectProposals),
    [subjectProposals],
  );
  const templatesCorpus = useMemo(
    () =>
      buildLexicalCorpus(
        props.templates.map((tpl) => ({
          id: tpl.docIdHex,
          item: tpl,
          title: tpl.title,
          body: tpl.body,
        })),
      ),
    [props.templates],
  );
  const debouncedComposerDraft = useDebouncedValue(
    useMemo(
      () => ({
        title: composerTitle,
        deadlineInput: composerDeadlineInput,
        fields: composerFields,
      }),
      [composerDeadlineInput, composerFields, composerTitle],
    ),
    280,
  );
  const debouncedNewTplTitle = useDebouncedValue(newTplTitle, 250);

  const draftSimilarityReport = useMemo(() => {
    if (!composer.open) {
      return null;
    }
    const isFreeform = appliedTemplate === null;
    const effectiveFields = isFreeform
      ? debouncedComposerDraft.fields.filter((f) => !(f.kind === 'TEXT' && !f.text.trim()))
      : debouncedComposerDraft.fields;
    if (
      composer.base === null &&
      debouncedComposerDraft.title.trim().length < 4 &&
      effectiveFields.length === 0
    ) {
      return null;
    }
    const effectiveDeadline =
      localInputToUnixSeconds(debouncedComposerDraft.deadlineInput) ??
      subject.deadlineUnixSeconds ??
      null;
    return analyzeProposalDraftSimilarity({
      scope: subject.scope,
      title: debouncedComposerDraft.title,
      fields: effectiveFields,
      deadlineUnixSeconds: effectiveDeadline,
      baseProposal: composer.base,
      existingProposals: subjectProposals,
      corpus: proposalsCorpus,
      minSimilarityScore: 0.52,
      limit: 3,
    });
  }, [
    appliedTemplate,
    composer.base,
    composer.open,
    debouncedComposerDraft,
    proposalsCorpus,
    subject.deadlineUnixSeconds,
    subject.scope,
    subjectProposals,
  ]);

  const similarTemplates = useMemo(() => {
    if (!templateModalSource || debouncedNewTplTitle.trim().length < 4) {
      return [];
    }
    return searchLexicalCorpus(templatesCorpus, {
      title: debouncedNewTplTitle,
      minScore: 0.52,
      limit: 2,
    });
  }, [debouncedNewTplTitle, templateModalSource, templatesCorpus]);

  const activeExactDuplicate =
    duplicateProposalMatch ??
    (draftSimilarityReport && draftSimilarityReport.branchChangeKind !== 'UNCHANGED_FROM_BASE'
      ? draftSimilarityReport.exactOpenDuplicate
      : null);

  const similarProposals = draftSimilarityReport?.similarProposals ?? [];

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

  const latestDraftSnapshotRef = useRef({
    open: composer.open,
    subjectScope: subject.scope,
    parentHashHex: composer.base?.docIdHex ?? null,
    defaultDeadlineInput: unixSecondsToLocalInput(
      composer.base?.deadlineUnixSeconds ?? subject.deadlineUnixSeconds,
    ),
    title: composerTitle,
    deadlineInput: composerDeadlineInput,
    fields: composerFields,
    appliedTemplate,
    onSaveDraft: props.onSaveDraft,
    onDeleteDraft: props.onDeleteDraft,
  });
  latestDraftSnapshotRef.current = {
    open: composer.open,
    subjectScope: subject.scope,
    parentHashHex: composer.base?.docIdHex ?? null,
    defaultDeadlineInput: unixSecondsToLocalInput(
      composer.base?.deadlineUnixSeconds ?? subject.deadlineUnixSeconds,
    ),
    title: composerTitle,
    deadlineInput: composerDeadlineInput,
    fields: composerFields,
    appliedTemplate,
    onSaveDraft: props.onSaveDraft,
    onDeleteDraft: props.onDeleteDraft,
  };

  const clearScheduledDraftSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const persistDraftNow = useCallback(() => {
    clearScheduledDraftSave();
    const snap = latestDraftSnapshotRef.current;
    const draftId = activeDraftIdRef.current;
    if (!snap.open || draftDiscardedRef.current || !draftId || !snap.onSaveDraft) {
      return;
    }
    if (!draftHasEditedRef.current && !draftWasPersistedRef.current) {
      return;
    }
    const contentPresent = hasDraftContent({
      title: snap.title,
      fields: snap.fields,
      appliedTemplate: snap.appliedTemplate,
      deadlineInput: snap.deadlineInput,
      defaultDeadlineInput: snap.defaultDeadlineInput,
    });
    if (!contentPresent) {
      if (draftWasPersistedRef.current && snap.onDeleteDraft) {
        draftWasPersistedRef.current = false;
        lastSavedSignatureRef.current = null;
        setDraftSaveState('idle');
        void snap.onDeleteDraft(draftId);
      }
      return;
    }
    const signature = JSON.stringify({
      title: snap.title,
      deadlineInput: snap.deadlineInput,
      fields: snap.fields,
      parentHashHex: snap.parentHashHex,
    });
    if (signature === lastSavedSignatureRef.current) {
      return;
    }
    lastSavedSignatureRef.current = signature;
    draftWasPersistedRef.current = true;
    const summaryField = snap.fields.find((f) => f.kind === 'SUMMARY');
    const firstText = snap.fields.find((f) => f.kind === 'TEXT');
    const deadlineUnixSeconds = localInputToUnixSeconds(snap.deadlineInput) ?? null;
    setDraftSaveState('saving');
    void snap
      .onSaveDraft({
        draftId,
        subjectScope: snap.subjectScope,
        parentHashHex: snap.parentHashHex,
        title: snap.title,
        body:
          summaryField && summaryField.kind === 'SUMMARY'
            ? summaryField.text
            : firstText && firstText.kind === 'TEXT'
              ? firstText.text
              : '',
        deadlineUnixSeconds,
        fields: cloneDraftFields(snap.fields),
      })
      .then(() => {
        if (activeDraftIdRef.current === draftId && !draftDiscardedRef.current) {
          setDraftSaveState('saved');
        }
      });
  }, [clearScheduledDraftSave]);

  useEffect(() => {
    if (!composer.open || draftDiscardedRef.current || !props.onSaveDraft) {
      return;
    }
    if (!draftHasEditedRef.current && !draftWasPersistedRef.current) {
      return;
    }
    const defaultDeadline = unixSecondsToLocalInput(
      composer.base?.deadlineUnixSeconds ?? subject.deadlineUnixSeconds,
    );
    const contentPresent = hasDraftContent({
      title: composerTitle,
      fields: composerFields,
      appliedTemplate,
      deadlineInput: composerDeadlineInput,
      defaultDeadlineInput: defaultDeadline,
    });
    if (!contentPresent) {
      if (draftWasPersistedRef.current) {
        clearScheduledDraftSave();
        saveTimerRef.current = window.setTimeout(() => {
          persistDraftNow();
        }, 450);
      }
      return;
    }
    const signature = JSON.stringify({
      title: composerTitle,
      deadlineInput: composerDeadlineInput,
      fields: composerFields,
      parentHashHex: composer.base?.docIdHex ?? null,
    });
    if (signature === lastSavedSignatureRef.current) {
      return;
    }
    clearScheduledDraftSave();
    saveTimerRef.current = window.setTimeout(() => {
      persistDraftNow();
    }, 450);
    return () => clearScheduledDraftSave();
  }, [
    appliedTemplate,
    clearScheduledDraftSave,
    composer.base,
    composer.open,
    composerDeadlineInput,
    composerFields,
    composerTitle,
    persistDraftNow,
    props.onSaveDraft,
    subject.deadlineUnixSeconds,
  ]);

  useEffect(() => {
    if (!composer.open) {
      return;
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        persistDraftNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [composer.open, persistDraftNow]);

  useEffect(() => {
    setWorkshopDrawer('closed');
    setComposer({ open: false, base: null });
    setTemplateSheetOpen(false);
    setAiModalMode(null);
    setComposerError(null);
    setDuplicateProposalMatch(null);
    activeDraftIdRef.current = null;
    draftWasPersistedRef.current = false;
    draftHasEditedRef.current = false;
    draftDiscardedRef.current = false;
    lastSavedSignatureRef.current = null;
    setDraftSaveState('idle');
    return () => {
      persistDraftNow();
    };
  }, [persistDraftNow, subject.scope]);

  const currentScrollKey =
    selectedProposalId === null
      ? `sintetize:scroll:${communityId}:${subject.scope}:list`
      : showDiff
        ? `sintetize:scroll:${communityId}:${subject.scope}:diff:${selectedProposalId}`
        : `sintetize:scroll:${communityId}:${subject.scope}:p:${selectedProposalId}`;

  useLayoutEffect(() => {
    const el = stageScrollRef.current;
    if (!el || composer.open) {
      return;
    }
    const inMemory = scrollPositionsRef.current.get(currentScrollKey);
    const targetScroll = inMemory !== undefined ? inMemory : readSavedStageScroll(currentScrollKey);
    scrollPositionsRef.current.set(currentScrollKey, targetScroll);
    el.scrollTop = targetScroll;
  }, [composer.open, currentScrollKey]);

  const handleStageScroll = () => {
    const el = stageScrollRef.current;
    if (!el || composer.open) {
      return;
    }
    scrollPositionsRef.current.set(currentScrollKey, el.scrollTop);
    writeSavedStageScroll(currentScrollKey, el.scrollTop);
  };

  const newProposalIds = visitNew.key === visitKey ? visitNew.ids : new Set<string>();
  const selectedProposal = selectedProposalId
    ? (allProposalsById.get(selectedProposalId) ?? null)
    : null;

  const openProposalPage = (id: string) => {
    persistDraftNow();
    setWorkshopDrawer('closed');
    setComposer({ open: false, base: null });
    setTemplateSheetOpen(false);
    props.onSelectProposal(id);
  };
  const supportProposal = (id: string) => {
    void props.onPickProposal(subject.scope, id);
  };

  const navigateFromSimilarityModal = (id: string) => {
    setProposalSimilarityModalOpen(false);
    openProposalPage(id);
  };

  const proposalSimilarityNotice: SimilarityNotice | null = (() => {
    if (composer.base && draftSimilarityReport?.branchChangeKind === 'UNCHANGED_FROM_BASE') {
      const baseId = composer.base.docIdHex;
      const isOpen = composer.base.isVotingOpen;
      return {
        tone: duplicateProposalMatch ? 'warning' : 'info',
        title: 'Ramificação ainda idêntica à proposta original',
        description: isOpen
          ? 'Edite algum campo antes de publicar ou apoie a proposta original.'
          : 'Edite algum campo antes de publicar para diferenciar da proposta original.',
        actionLabel: isOpen ? 'Ir para original' : 'Ver original',
        onAction: () => navigateFromSimilarityModal(baseId),
      };
    }
    if (composer.base && draftSimilarityReport?.branchChangeKind === 'TITLE_ONLY_CHANGE') {
      const baseId = composer.base.docIdHex;
      return {
        tone: 'warning',
        title: 'Apenas o título mudou em relação à original',
        description:
          'Os demais campos e prazos continuam iguais. Confira se não é uma alteração apenas cosmética.',
        actionLabel: 'Ver original',
        onAction: () => navigateFromSimilarityModal(baseId),
      };
    }
    if (activeExactDuplicate) {
      const dupId = activeExactDuplicate.docIdHex;
      return {
        tone: 'warning',
        title: 'Já existe uma proposta aberta idêntica',
        description: `Proposta existente: “${activeExactDuplicate.title}”. Apoie a existente em vez de duplicar.`,
        actionLabel: 'Abrir proposta existente',
        onAction: () => navigateFromSimilarityModal(dupId),
      };
    }
    if (draftSimilarityReport?.exactClosedDuplicate) {
      const closedDup = draftSimilarityReport.exactClosedDuplicate;
      return {
        tone: 'info',
        title: 'Já existe uma proposta encerrada idêntica',
        description: `Proposta encerrada: “${closedDup.title}”.`,
        actionLabel: 'Ver encerrada',
        onAction: () => navigateFromSimilarityModal(closedDup.docIdHex),
      };
    }
    return null;
  })();

  const proposalSimilarityItems = similarProposals.map((item) => {
    const statusLabel = item.proposal.isVotingOpen
      ? `Aberta · ${item.proposal.pickCount} ${item.proposal.pickCount === 1 ? 'apoio' : 'apoios'}`
      : item.proposal.status === 'APPROVED'
        ? 'Aprovada'
        : 'Encerrada';
    return {
      id: item.proposal.docIdHex,
      title: item.proposal.title,
      meta: statusLabel,
      percent: item.percent,
      badge: item.sharedReferenceCount > 0 ? 'Referência/anexo em comum' : undefined,
      actionLabel: 'Abrir',
      onSelect: () => navigateFromSimilarityModal(item.proposal.docIdHex),
    };
  });

  const hasProposalAlert = proposalSimilarityNotice !== null || proposalSimilarityItems.length > 0;
  const proposalAlertTone =
    proposalSimilarityItems.length > 0 || proposalSimilarityNotice?.tone === 'warning'
      ? 'warning'
      : 'info';

  const templateSimilarityItems = similarTemplates.map((match) => ({
    id: match.id,
    title: match.item.title,
    meta: match.item.originSubjectTitle
      ? `Origem: ${match.item.originSubjectTitle}`
      : `${match.item.fields.length} campos`,
    percent: match.percent,
    actionLabel: 'Fechar criador',
    onSelect: () => {
      setTplSimilarityModalOpen(false);
      setTemplateModalSource(null);
    },
  }));

  const openComposer = (base: ProposalSummaryView | null) => {
    clearScheduledDraftSave();
    activeDraftIdRef.current = generateLocalDraftId(subject.scope);
    draftWasPersistedRef.current = false;
    draftHasEditedRef.current = false;
    draftDiscardedRef.current = false;
    lastSavedSignatureRef.current = null;
    setDraftSaveState('idle');
    setWorkshopDrawer('closed');
    setTemplateSheetOpen(false);
    setComposer({ open: true, base });
    composerHistory.reset({
      title: base?.title ?? '',
      deadlineInput: unixSecondsToLocalInput(
        base?.deadlineUnixSeconds ?? subject.deadlineUnixSeconds,
      ),
      fields:
        base && base.fields.length > 0
          ? instantiateTemplateFields(base.fields, false)
          : [createDefaultField('TEXT')],
      appliedTemplate: base ? inferProposalTemplate(base.fields, props.templates) : null,
    });
    setComposerError(null);
    setDuplicateProposalMatch(null);
    setConfirmPublishOpen(false);
    setTemplateOfferDismissed(false);
    setProposalSimilarityModalOpen(false);
  };

  const openDraft = useCallback(
    (draft: ProposalDraftRecord) => {
      clearScheduledDraftSave();
      const base = draft.parentHashHex
        ? (proposals.find((p) => p.docIdHex === draft.parentHashHex) ?? null)
        : null;
      const restoredFields =
        draft.fields.length > 0 ? cloneDraftFields(draft.fields) : [createDefaultField('TEXT')];
      const restoredDeadlineInput =
        draft.deadlineUnixSeconds !== null
          ? unixSecondsToLocalInput(draft.deadlineUnixSeconds)
          : unixSecondsToLocalInput(base?.deadlineUnixSeconds ?? subject.deadlineUnixSeconds);
      const restoredTemplate = inferProposalTemplate(restoredFields, props.templates);

      activeDraftIdRef.current = draft.draftId;
      draftWasPersistedRef.current = true;
      draftHasEditedRef.current = false;
      draftDiscardedRef.current = false;
      lastSavedSignatureRef.current = JSON.stringify({
        title: draft.title,
        deadlineInput: restoredDeadlineInput,
        fields: restoredFields,
        parentHashHex: base?.docIdHex ?? null,
      });
      setDraftSaveState('saved');
      setWorkshopDrawer('closed');
      setTemplateSheetOpen(false);
      setComposer({ open: true, base });
      composerHistory.reset({
        title: draft.title,
        deadlineInput: restoredDeadlineInput,
        fields: restoredFields,
        appliedTemplate: restoredTemplate,
      });
      setComposerError(null);
      setDuplicateProposalMatch(null);
      setConfirmPublishOpen(false);
      setTemplateOfferDismissed(true);
      setProposalSimilarityModalOpen(false);
    },
    [
      clearScheduledDraftSave,
      composerHistory,
      proposals,
      props.templates,
      subject.deadlineUnixSeconds,
    ],
  );

  useEffect(() => {
    const targetDraftId = props.initialDraftId;
    if (!targetDraftId) {
      return;
    }
    const matched = subjectLocalDrafts.find((d) => d.draftId === targetDraftId);
    if (matched) {
      openDraft(matched);
      props.onClearInitialDraft?.();
    }
  }, [openDraft, props.initialDraftId, props.onClearInitialDraft, subjectLocalDrafts]);

  const closeComposer = () => {
    clearScheduledDraftSave();
    setComposer({ open: false, base: null });
    setTemplateSheetOpen(false);
    setComposerError(null);
    setDuplicateProposalMatch(null);
    setConfirmPublishOpen(false);
    setTemplateOfferDismissed(false);
    setProposalSimilarityModalOpen(false);
    setDraftSaveState('idle');
  };

  const pauseComposer = () => {
    persistDraftNow();
    closeComposer();
  };

  const discardComposer = () => {
    clearScheduledDraftSave();
    draftDiscardedRef.current = true;
    const draftId = activeDraftIdRef.current;
    if (draftId && draftWasPersistedRef.current && props.onDeleteDraft) {
      void props.onDeleteDraft(draftId);
    }
    activeDraftIdRef.current = null;
    draftWasPersistedRef.current = false;
    closeComposer();
  };

  const openCreateTemplateModal = (proposal: ProposalSummaryView) => {
    setTemplateModalSource(proposal);
    setNewTplTitle(`${proposal.title} (Modelo)`);
    setNewTplCategoryId(props.templateCategories[0]?.docIdHex ?? '');
    setNewTplUseExamples(true);
    setNewTplError(null);
  };

  const handleCreateTemplateFromProposal = async (e: FormEvent) => {
    e.preventDefault();
    if (!templateModalSource || !props.onCreateProposalTemplate) {
      return;
    }
    const trimmed = newTplTitle.trim();
    if (trimmed.length < 5) {
      setNewTplError('O nome do modelo deve ter pelo menos 5 caracteres.');
      return;
    }
    if (!newTplCategoryId) {
      setNewTplError('Selecione uma categoria de modelo.');
      return;
    }
    setNewTplError(null);
    const tplFields = newTplUseExamples
      ? convertProposalFieldsToTemplateExamples(templateModalSource.fields)
      : instantiateTemplateFields(templateModalSource.fields, false);
    const createdId = await props.onCreateProposalTemplate({
      categoryId: newTplCategoryId,
      title: trimmed,
      body: `Modelo criado a partir de "${templateModalSource.title}"`,
      subjectHashHex: subject.docIdHex,
      fields: tplFields,
    });
    if (createdId) {
      setTemplateModalSource(null);
    }
  };

  const buildAiTextPrompt = () => {
    const customUserPromptMd = loadLocalAiPromptMd();
    if (aiModalMode === 'chat') {
      return buildChatSynthesisExportMarkdown({
        categoryTitle: props.categoryTitle,
        subject,
        workshop: props.workshop ?? null,
        customUserPromptMd,
      });
    }
    if (aiModalMode === 'proposal' || composer.open || subjectProposals.length === 0) {
      return buildProposalDraftExportMarkdown({
        subject,
        currentTitle: composerTitle,
        currentFields: composerFields,
        baseProposal: composer.base,
        templateTitle: appliedTemplate?.title ?? null,
        customUserPromptMd,
      });
    }
    return buildSubjectSynthesisExportMarkdown({
      categoryTitle: props.categoryTitle,
      subject,
      proposals: subjectProposals,
      workshop: props.workshop,
      includeWorkshop: true,
      customUserPromptMd,
    });
  };

  const handleApplyImportedProposal = (imported: ImportedProposalData) => {
    setWorkshopDrawer('closed');
    setTemplateSheetOpen(false);
    props.onSelectProposal(null);
    if (!composer.open) {
      clearScheduledDraftSave();
      activeDraftIdRef.current = generateLocalDraftId(subject.scope);
      draftWasPersistedRef.current = false;
      draftHasEditedRef.current = true;
      draftDiscardedRef.current = false;
      lastSavedSignatureRef.current = null;
      setComposer({ open: true, base: null });
      composerHistory.reset({
        title: imported.title,
        deadlineInput: unixSecondsToLocalInput(subject.deadlineUnixSeconds),
        fields: imported.fields,
        appliedTemplate: null,
      });
    } else {
      draftHasEditedRef.current = true;
      composerHistory.commit((prev) => ({
        ...prev,
        title: imported.title,
        fields: imported.fields,
      }));
    }
    setComposerError(null);
    setDuplicateProposalMatch(null);
  };

  const validateComposerForPublish = () => {
    const deadlineUnixSeconds = localInputToUnixSeconds(composerDeadlineInput);
    const isFreeform = appliedTemplate === null;
    const effectiveFields = isFreeform
      ? composerFields.filter((f) => !(f.kind === 'TEXT' && !f.text.trim()))
      : composerFields;

    const validationErr = validateProposalDocument({
      title: composerTitle,
      fields: effectiveFields,
      deadlineUnixSeconds,
      checkFutureDeadline: true,
      allowTitleOnly: isFreeform,
    });
    if (validationErr) {
      setComposerError(validationErr);
      setDuplicateProposalMatch(null);
      return null;
    }

    const effectiveDeadline = deadlineUnixSeconds ?? subject.deadlineUnixSeconds ?? null;
    const candidateHash = computeProposalContentHash({
      scope: subject.scope,
      title: composerTitle.trim(),
      fields: effectiveFields,
      deadlineUnixSeconds: effectiveDeadline,
    });
    const existingDup =
      subjectProposals.find((p) => p.isVotingOpen && p.contentHashHex === candidateHash) ?? null;
    if (existingDup) {
      setDuplicateProposalMatch(existingDup);
      setComposerError(
        'Já existe uma proposta idêntica aberta neste assunto. Apoie a proposta existente em vez de duplicar.',
      );
      setProposalSimilarityModalOpen(true);
      return null;
    }

    setComposerError(null);
    setDuplicateProposalMatch(null);
    return { deadlineUnixSeconds, effectiveFields };
  };

  const handleRequestPublishComposer = () => {
    if (!validateComposerForPublish()) {
      return;
    }
    setConfirmPublishOpen(true);
  };

  const handlePublishComposer = async () => {
    const validated = validateComposerForPublish();
    if (!validated) {
      setConfirmPublishOpen(false);
      return;
    }
    const { deadlineUnixSeconds, effectiveFields } = validated;
    const summaryField = effectiveFields.find((f) => f.kind === 'SUMMARY');
    const firstText = effectiveFields.find((f) => f.kind === 'TEXT');
    const summaryBody =
      summaryField && summaryField.kind === 'SUMMARY'
        ? summaryField.text.slice(0, 320)
        : firstText && firstText.kind === 'TEXT'
          ? firstText.text.slice(0, 300)
          : '';

    const createdId = await props.onCreateProposal({
      subjectScope: subject.scope,
      title: composerTitle.trim(),
      body: summaryBody,
      ...(composer.base ? { parentHashHex: composer.base.docIdHex } : {}),
      ...(deadlineUnixSeconds !== undefined ? { deadlineUnixSeconds } : {}),
      fields: effectiveFields,
    });

    if (!createdId) {
      setConfirmPublishOpen(false);
      setComposerError('Não foi possível publicar a proposta. Tente novamente.');
      return;
    }

    draftDiscardedRef.current = true;
    const publishedDraftId = activeDraftIdRef.current;
    if (publishedDraftId && draftWasPersistedRef.current && props.onDeleteDraft) {
      void props.onDeleteDraft(publishedDraftId);
    }
    activeDraftIdRef.current = null;
    draftWasPersistedRef.current = false;
    closeComposer();
    props.onSelectProposal(createdId);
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

  const selectedProposalBacklinks = useMemo(
    () => (selectedProposal ? findProposalBacklinks(selectedProposal.docIdHex, proposals) : []),
    [proposals, selectedProposal],
  );
  const selectedProposalToc = useMemo(
    () =>
      selectedProposal
        ? buildProposalToc(selectedProposal.fields, {
            hasBacklinks: selectedProposalBacklinks.length > 0,
          })
        : [],
    [selectedProposal, selectedProposalBacklinks.length],
  );
  const showProposalToc =
    Boolean(selectedProposal) && !showDiff && !composer.open && selectedProposalToc.length >= 2;

  useEffect(() => {
    setTocDrawerOpen(false);
  }, [selectedProposal?.docIdHex, showDiff]);

  const renderProposalDocumentPage = (proposal: ProposalSummaryView) => {
    const authorLabel = proposal.authorName?.trim() || shortHex(proposal.authorPubHex);
    const heat = computeHeatInfo(proposal.pickCount, proposal.requiredVotes);
    const bodyText = proposal.body.trim();
    const parentProposal = proposal.parentHashHex
      ? (allProposalsById.get(proposal.parentHashHex) ?? null)
      : null;
    const matchedTemplate = inferProposalTemplate(proposal.fields, props.templates);
    const hasOriginLabels = proposal.parentHashHex !== null || matchedTemplate !== null;
    const supportSummary =
      proposal.quorumPct === null
        ? `${proposal.pickCount} ${proposal.pickCount === 1 ? 'pick' : 'picks'}`
        : proposal.status === 'APPROVED' || heat.quorumReached
          ? `Quórum atingido · ${proposal.pickCount} picks`
          : `${proposal.pickCount}/${proposal.requiredVotes} picks`;

    return (
      <div className="stack gap-2.5">
        {selectedCompareBaseId && (
          <section
            hidden={!showDiff}
            className="official-proposal-doc official-proposal-doc--seamless"
            aria-label="Comparação entre propostas"
          >
            <ProposalDiffPanel
              targetProposal={proposal}
              candidates={subjectProposals}
              defaultBaseId={selectedCompareBaseId}
              initialTeseId={props.diffTeseId}
              initialAntiteseId={props.diffAntiteseId}
              floatingControls={true}
              busy={busy}
              myPubHex={myPubHex}
              onPickAntitese={(docIdHex) => supportProposal(docIdHex)}
              onOpenAntitese={(docIdHex) => openProposalPage(docIdHex)}
              onSelectionChange={(teseId, antiteseId) =>
                props.onOpenDiff?.(proposal.docIdHex, { teseId, antiteseId }, true)
              }
              onExit={() => props.onCloseDiff?.(proposal.docIdHex)}
            />
          </section>
        )}

        <div className={showProposalToc ? 'proposal-reading-layout' : undefined}>
          <article
            hidden={Boolean(showDiff && selectedCompareBaseId)}
            className="official-proposal-doc official-proposal-doc--seamless"
            aria-label={proposal.title}
          >
            <header className="proposal-detail-header">
              {hasOriginLabels && (
                <div className="proposal-origin-labels">
                  {proposal.parentHashHex !== null &&
                    (parentProposal ? (
                      <button
                        type="button"
                        className="proposal-origin-label proposal-origin-label--clickable"
                        onClick={() => openProposalPage(parentProposal.docIdHex)}
                        title={`Abrir proposta original: ${parentProposal.title}`}
                      >
                        <MaterialIcon name="fork_right" className="gov-icon-xs" />
                        <span>Ramificação de “{parentProposal.title}”</span>
                      </button>
                    ) : (
                      <span className="proposal-origin-label">
                        <MaterialIcon name="fork_right" className="gov-icon-xs" />
                        <span>Ramificação</span>
                      </span>
                    ))}
                  {matchedTemplate && (
                    <span className="proposal-origin-label proposal-origin-label--template">
                      <MaterialIcon name="edit_note" className="gov-icon-xs" />
                      <span>Modelo: {matchedTemplate.title}</span>
                    </span>
                  )}
                </div>
              )}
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

            {proposal.fields.length > 0 ? (
              <ProposalFieldsRenderer
                fields={proposal.fields}
                resolveProposalById={(id) => communityProposalsById.get(id.toLowerCase()) ?? null}
                onNavigateProposal={(docIdHex) => openProposalPage(docIdHex)}
              />
            ) : (
              bodyText.length > 0 && (
                <div className="official-proposal-doc__fields whitespace-pre-wrap">{bodyText}</div>
              )
            )}

            <div className="official-proposal-doc__progress">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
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

            <ProposalBacklinksSection
              backlinks={selectedProposalBacklinks}
              onNavigateProposal={(docIdHex) => openProposalPage(docIdHex)}
            />
          </article>

          {showProposalToc && (
            <aside className="proposal-toc-desktop" aria-label="Sumário da proposta">
              <ProposalTocSidebar entries={selectedProposalToc} />
            </aside>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="subject-stage" ref={stageScrollRef} onScroll={handleStageScroll}>
      {!selectedProposal && !composer.open && (
        <SubjectStageHeader
          subject={subject}
          proposals={subjectProposals}
          categoryId={props.categoryId}
          categoryTitle={props.categoryTitle}
          sidebarCollapsed={props.sidebarCollapsed}
          onToggleSidebar={props.onToggleSidebar}
          onBackToHome={props.onBackToHome}
          onOpenGraph={props.onOpenGraph}
          onHideSubject={props.onHideSubject}
        />
      )}

      <div
        className={
          showProposalToc ? 'subject-stage-body subject-stage-body--with-toc' : 'subject-stage-body'
        }
      >
        {composer.open ? (
          <div className="stack gap-2.5">
            <ProposalDocumentEditor
              subject={subject}
              baseProposal={composer.base}
              appliedTemplate={appliedTemplate}
              suggestedTemplate={!templateOfferDismissed ? suggestedTemplate : null}
              title={composerTitle}
              titleAdornment={
                hasProposalAlert ? (
                  <SimilarityInputAlertButton
                    tone={proposalAlertTone}
                    ariaLabel={
                      proposalSimilarityItems.length > 0
                        ? `Ver ${proposalSimilarityItems.length} ${proposalSimilarityItems.length === 1 ? 'proposta parecida' : 'propostas parecidas'}`
                        : (proposalSimilarityNotice?.title ?? 'Ver alerta de similaridade')
                    }
                    onClick={() => setProposalSimilarityModalOpen(true)}
                  />
                ) : undefined
              }
              deadlineInput={composerDeadlineInput}
              fields={composerFields}
              error={composerError}
              busy={busy}
              draftSaveState={draftSaveState}
              onBack={pauseComposer}
              onAcceptSuggestedTemplate={
                suggestedTemplate
                  ? () => {
                      draftHasEditedRef.current = true;
                      composerHistory.commit((prev) => ({
                        ...prev,
                        fields: instantiateTemplateFields(suggestedTemplate.fields, true),
                        appliedTemplate: suggestedTemplate,
                      }));
                      setTemplateOfferDismissed(true);
                      setComposerError(null);
                    }
                  : undefined
              }
              onDismissSuggestedTemplate={() => setTemplateOfferDismissed(true)}
              onClearTemplate={() => {
                draftHasEditedRef.current = true;
                composerHistory.commit((prev) => ({
                  ...prev,
                  fields: [createDefaultField('TEXT')],
                  appliedTemplate: null,
                }));
                setComposerError(null);
              }}
              onChangeTitle={(next) => {
                draftHasEditedRef.current = true;
                composerHistory.commit((prev) => ({ ...prev, title: next }), 'title');
                if (composerError) setComposerError(null);
                if (duplicateProposalMatch) setDuplicateProposalMatch(null);
              }}
              onChangeDeadlineInput={(next) => {
                draftHasEditedRef.current = true;
                composerHistory.commit((prev) => ({ ...prev, deadlineInput: next }));
                if (composerError) setComposerError(null);
                if (duplicateProposalMatch) setDuplicateProposalMatch(null);
              }}
              onChangeFields={(next) => {
                draftHasEditedRef.current = true;
                const sameStructure =
                  next.length === composerFields.length &&
                  next.every((f, i) => f.fieldId === composerFields[i]?.fieldId);
                composerHistory.commit(
                  (prev) => ({ ...prev, fields: next }),
                  sameStructure ? 'field-edit' : undefined,
                );
                if (composerError) setComposerError(null);
                if (duplicateProposalMatch) setDuplicateProposalMatch(null);
              }}
            />
          </div>
        ) : selectedProposal ? (
          renderProposalDocumentPage(selectedProposal)
        ) : (
          <>
            {subjectLocalDrafts.length > 0 && (
              <section className="local-drafts-block" aria-label="Meus Rascunhos">
                <div className="local-drafts-block__label">Meus Rascunhos</div>
                {subjectLocalDrafts.map((draft) => {
                  const parentTitle = draft.parentHashHex
                    ? proposals.find((p) => p.docIdHex === draft.parentHashHex)?.title
                    : undefined;
                  return (
                    <div key={draft.draftId} className="local-draft-row">
                      <button
                        type="button"
                        className="local-draft-row__main"
                        disabled={busy}
                        onClick={() => openDraft(draft)}
                      >
                        <MaterialIcon name="edit_note" className="local-draft-row__icon" />
                        <span className="local-draft-row__body">
                          <span className="local-draft-row__title">
                            {draft.title.trim() || 'Rascunho sem título'}
                          </span>
                          <span className="local-draft-row__meta">
                            {parentTitle ? `Ramificação de “${parentTitle}” · ` : ''}
                            Salvo {formatDraftUpdatedAt(draft.updatedAtMs)}
                          </span>
                        </span>
                      </button>
                      {props.onDeleteDraft && (
                        <button
                          type="button"
                          className="icon-btn local-draft-row__delete"
                          disabled={busy}
                          aria-label="Descartar rascunho"
                          title="Descartar rascunho"
                          onClick={() => void props.onDeleteDraft!(draft.draftId)}
                        >
                          <MaterialIcon name="delete" className="gov-icon-xs" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </section>
            )}

            {subjectProposals.length === 0 ? (
              subjectLocalDrafts.length === 0 ? (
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
                    onClick={() => openComposer(null)}
                  >
                    <MaterialIcon name="add" />
                    <span>Propor solução</span>
                  </button>
                </section>
              ) : (
                <div className="local-drafts-empty-action">
                  <button
                    type="button"
                    className="btn btn--outlined gov-touch-target"
                    disabled={busy}
                    onClick={() => openComposer(null)}
                  >
                    <MaterialIcon name="add" />
                    <span>Nova proposta</span>
                  </button>
                </div>
              )
            ) : (
              <ProposalRankedList
                proposals={subjectProposals}
                templates={props.templates}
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
          </>
        )}
      </div>

      {composer.open ? (
        <>
          <div
            className="workshop-corner-docks workshop-corner-docks--left"
            aria-label="Desfazer e refazer"
          >
            <button
              type="button"
              className="workshop-corner-btn"
              disabled={busy || !composerHistory.canUndo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                draftHasEditedRef.current = true;
                composerHistory.undo();
              }}
              aria-label="Desfazer"
              title="Desfazer"
            >
              <MaterialIcon name="undo" />
            </button>
            <button
              type="button"
              className="workshop-corner-btn"
              disabled={busy || !composerHistory.canRedo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                draftHasEditedRef.current = true;
                composerHistory.redo();
              }}
              aria-label="Refazer"
              title="Refazer"
            >
              <MaterialIcon name="redo" />
            </button>
          </div>

          <div className="workshop-corner-docks" aria-label="Ações da nova proposta">
            <button
              type="button"
              className="workshop-corner-btn workshop-corner-btn--danger"
              disabled={busy}
              aria-label="Descartar rascunho"
              title="Descartar"
              onClick={discardComposer}
            >
              <MaterialIcon name="delete" />
            </button>

            {!composer.base && props.templates.length > 0 && (
              <button
                type="button"
                className={
                  templateSheetOpen
                    ? 'workshop-corner-btn workshop-corner-btn--active'
                    : 'workshop-corner-btn'
                }
                disabled={busy}
                aria-label="Modelos de proposta"
                aria-expanded={templateSheetOpen}
                title="Modelos"
                onClick={() => setTemplateSheetOpen((prev) => !prev)}
              >
                <MaterialIcon name="edit_note" />
              </button>
            )}

            <button
              type="button"
              className={
                aiModalMode === 'proposal'
                  ? 'workshop-corner-btn workshop-corner-btn--active'
                  : 'workshop-corner-btn'
              }
              disabled={busy}
              aria-label="Usar IA"
              title="Usar IA"
              onClick={() => setAiModalMode('proposal')}
            >
              <MaterialIcon name="auto_awesome" />
            </button>

            <button
              type="button"
              className="workshop-corner-btn workshop-corner-btn--primary"
              disabled={busy}
              aria-label="Publicar proposta"
              title="Publicar proposta"
              onClick={handleRequestPublishComposer}
            >
              <MaterialIcon name="send" />
            </button>
          </div>
        </>
      ) : selectedProposal && showDiff ? null : selectedProposal ? (
        <div className="workshop-corner-docks" aria-label="Ações da proposta">
          {props.onCreateProposalTemplate && selectedProposal.fields.length > 0 && (
            <button
              type="button"
              className="workshop-corner-btn"
              aria-label="Criar modelo a partir desta proposta"
              title="Criar modelo desta proposta"
              disabled={busy}
              onClick={() => openCreateTemplateModal(selectedProposal)}
            >
              <MaterialIcon name="edit_note" />
            </button>
          )}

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

          {showProposalToc && (
            <button
              type="button"
              className={
                tocDrawerOpen
                  ? 'workshop-corner-btn proposal-toc-mobile-btn workshop-corner-btn--active'
                  : 'workshop-corner-btn proposal-toc-mobile-btn'
              }
              aria-label="Índice da proposta"
              aria-expanded={tocDrawerOpen}
              title="Índice da proposta"
              onClick={() => setTocDrawerOpen((prev) => !prev)}
            >
              <MaterialIcon name="list" />
            </button>
          )}

          {selectedCompareBaseId && (
            <button
              type="button"
              className={
                showDiff ? 'workshop-corner-btn workshop-corner-btn--active' : 'workshop-corner-btn'
              }
              aria-label={showDiff ? 'Voltar ao documento' : 'Comparar'}
              title={showDiff ? 'Voltar ao documento' : 'Comparar'}
              aria-pressed={showDiff}
              onClick={() => {
                if (showDiff) {
                  props.onCloseDiff?.(selectedProposal.docIdHex);
                } else {
                  props.onOpenDiff?.(selectedProposal.docIdHex);
                }
              }}
            >
              <MaterialIcon name="compare_arrows" />
            </button>
          )}

          <button
            type="button"
            className="workshop-corner-btn"
            aria-label="Criar ramificação"
            title="Criar ramificação"
            disabled={busy}
            onClick={() => openComposer(selectedProposal)}
          >
            <MaterialIcon name="fork_right" />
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
        <div className="workshop-corner-docks" aria-label="Chat, rascunhos e nova proposta">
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

          <button
            type="button"
            className={
              aiModalMode === 'subject' || (aiModalMode === 'proposal' && !composer.open)
                ? 'workshop-corner-btn workshop-corner-btn--active'
                : 'workshop-corner-btn'
            }
            disabled={busy}
            aria-label="Usar IA"
            title="Usar IA"
            onClick={() => setAiModalMode(subjectProposals.length === 0 ? 'proposal' : 'subject')}
          >
            <MaterialIcon name="auto_awesome" />
          </button>

          <button
            type="button"
            className="workshop-corner-btn workshop-corner-btn--primary"
            disabled={busy}
            onClick={() => openComposer(null)}
            title="Nova proposta"
            aria-label="Nova proposta"
          >
            <MaterialIcon name="add" />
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
              <div className="flex items-center gap-1">
                {workshopDrawer === 'chat' && (
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy || chatCount === 0}
                    onClick={() => setAiModalMode('chat')}
                    aria-label="Usar IA neste chat"
                    title={
                      chatCount === 0 ? 'Envie mensagens no chat primeiro' : 'Usar IA neste chat'
                    }
                  >
                    <MaterialIcon name="auto_awesome" />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setWorkshopDrawer('closed')}
                  aria-label="Fechar"
                  title="Fechar"
                >
                  <MaterialIcon name="close" />
                </button>
              </div>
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

      <ProposalAiAssistantModal
        open={aiModalMode !== null}
        mode={aiModalMode ?? 'subject'}
        subject={subject}
        existingProposals={subjectProposals}
        onClose={() => setAiModalMode(null)}
        onBuildTextPrompt={buildAiTextPrompt}
        onApplyImported={handleApplyImportedProposal}
        onOpenExistingProposal={(docIdHex) => {
          closeComposer();
          openProposalPage(docIdHex);
        }}
      />

      <TemplatePickerSheet
        open={composer.open && !composer.base && templateSheetOpen}
        templateCategories={props.templateCategories}
        templates={props.templates}
        appliedTemplateId={appliedTemplate?.docIdHex ?? null}
        subjectDocIdHex={subject.docIdHex}
        onClose={() => setTemplateSheetOpen(false)}
        onApplyTemplate={(template, clearExamples) => {
          draftHasEditedRef.current = true;
          composerHistory.commit((prev) => ({
            ...prev,
            fields: instantiateTemplateFields(template.fields, clearExamples),
            appliedTemplate: template,
          }));
          setComposerError(null);
        }}
        onClearTemplate={() => {
          draftHasEditedRef.current = true;
          composerHistory.commit((prev) => ({
            ...prev,
            fields: [createDefaultField('TEXT')],
            appliedTemplate: null,
          }));
          setComposerError(null);
        }}
      />

      <Dialog
        open={templateModalSource !== null}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setTemplateModalSource(null);
            setNewTplError(null);
          }
        }}
        title="Criar modelo desta proposta"
        closeLabel="Fechar modal"
      >
        {templateModalSource && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => void handleCreateTemplateFromProposal(e)}
          >
            <p className="m-0 text-xs text-on-surface-variant">
              Estrutura com {templateModalSource.fields.length}{' '}
              {templateModalSource.fields.length === 1 ? 'campo' : 'campos'} · Vinculado ao assunto
              “{subject.title}”
            </p>
            {newTplError && (
              <p className="text-xs font-medium text-removal" role="alert">
                {newTplError}
              </p>
            )}
            <Field label="Nome do modelo (mín. 5 caracteres)" htmlFor="proposal-to-tpl-title">
              <Input
                id="proposal-to-tpl-title"
                minLength={5}
                required
                value={newTplTitle}
                onChange={(e) => {
                  setNewTplTitle(e.target.value);
                  if (newTplError) setNewTplError(null);
                }}
                rightAdornment={
                  templateSimilarityItems.length > 0 ? (
                    <SimilarityInputAlertButton
                      ariaLabel={`Ver ${templateSimilarityItems.length} ${templateSimilarityItems.length === 1 ? 'modelo parecido' : 'modelos parecidos'}`}
                      onClick={() => setTplSimilarityModalOpen(true)}
                    />
                  ) : null
                }
              />
            </Field>
            <Field label="Categoria de modelos">
              <SelectMenu
                value={newTplCategoryId}
                options={props.templateCategories.map((c) => ({
                  value: c.docIdHex,
                  label: c.title,
                }))}
                onChange={setNewTplCategoryId}
                icon="category"
                variant="pill"
                ariaLabel="Selecionar categoria do modelo"
              />
            </Field>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-on-surface">
              <input
                type="checkbox"
                checked={newTplUseExamples}
                onChange={(e) => setNewTplUseExamples(e.target.checked)}
              />
              <span>Substituir valores preenchidos por exemplos didáticos</span>
            </label>
            <div className="mt-1 flex flex-wrap gap-2">
              <Button type="submit" variant="primary" disabled={busy}>
                <MaterialIcon name="send" />
                <span>Publicar modelo</span>
              </Button>
              <Button
                type="button"
                variant="outlined"
                disabled={busy}
                onClick={() => setTemplateModalSource(null)}
              >
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog
        open={confirmPublishOpen}
        onOpenChange={(open) => {
          if (!busy) {
            setConfirmPublishOpen(open);
          }
        }}
        title="Confirmar publicação da proposta"
        closeLabel="Fechar modal"
      >
        <div className="flex flex-col gap-3">
          <p className="m-0 text-sm text-on-surface-variant">
            Depois de publicada, a proposta entra em votação e permanece no histórico do assunto.
          </p>
          {composerTitle.trim() && (
            <p className="m-0 text-sm text-on-surface">
              <strong>Título:</strong> {composerTitle.trim()}
            </p>
          )}
          <div className="mt-1 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              disabled={busy}
              onClick={() => void handlePublishComposer()}
            >
              <MaterialIcon name="send" />
              <span>Confirmar e publicar</span>
            </Button>
            <Button
              type="button"
              variant="outlined"
              disabled={busy}
              onClick={() => setConfirmPublishOpen(false)}
            >
              Voltar para editar
            </Button>
          </div>
        </div>
      </Dialog>

      <SimilarityDetailsModal
        open={proposalSimilarityModalOpen && composer.open && hasProposalAlert}
        onOpenChange={setProposalSimilarityModalOpen}
        title={
          proposalSimilarityItems.length > 0
            ? 'Propostas parecidas neste assunto'
            : (proposalSimilarityNotice?.title ?? 'Aviso sobre a proposta')
        }
        subtitle="Compare com o que já existe neste assunto ou continue editando sua proposta."
        notice={proposalSimilarityNotice}
        items={proposalSimilarityItems}
      />

      <SimilarityDetailsModal
        open={
          tplSimilarityModalOpen &&
          templateModalSource !== null &&
          templateSimilarityItems.length > 0
        }
        onOpenChange={setTplSimilarityModalOpen}
        title="Modelos parecidos já existem"
        subtitle="Você pode conferir os modelos existentes ou continuar criando este modelo."
        items={templateSimilarityItems}
      />

      <Drawer
        open={tocDrawerOpen && showProposalToc}
        onOpenChange={setTocDrawerOpen}
        size="md"
        closeLabel="Fechar índice"
        title={
          <span className="inline-flex items-center gap-2">
            <MaterialIcon name="list" />
            <span>Índice da proposta</span>
          </span>
        }
      >
        <ProposalTocSidebar
          entries={selectedProposalToc}
          bare={true}
          onSelectEntry={() => setTocDrawerOpen(false)}
        />
      </Drawer>
    </div>
  );
}
