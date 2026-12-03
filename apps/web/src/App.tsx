import {
  BUILTIN_TEMPLATE_CATEGORIES,
  projectCommunityFiles,
  type ProposalSummaryView,
  type ProposalTemplateSummaryView,
} from '@sintetizing/domain';
import { DEFAULT_PUBLIC_NOSTR_RELAYS } from '@sintetizing/network';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppLink } from './components/AppLink.js';
import { CommunitiesTab, CommunitiesView } from './components/CommunitiesView.js';
import {
  CommunityHomeView,
  expandHomeCategory,
  saveLastCategoryId,
} from './components/CommunityHomeView.js';
import { CommunityFilesView } from './components/CommunityFilesView.js';
import { CommunityGraphView } from './components/CommunityGraphView.js';
import { CommunityTemplatesView } from './components/CommunityTemplatesView.js';
import { GovernanceStageView } from './components/GovernanceStageView.js';
import { InvestmentsView } from './components/InvestmentsView.js';
import { LocalStorageView } from './components/LocalStorageView.js';
import { MaterialIcon } from './components/MaterialIcon.js';
import { MobileBottomNav } from './components/MobileBottomNav.js';
import { AppViewMode, NavigationRail } from './components/NavigationRail.js';
import { ProfileView } from './components/ProfileView.js';
import { SelectMenu } from './components/SelectMenu.js';
import { SubjectStageView } from './components/subject/SubjectStageView.js';
import { NavigateOptions, useAppRouter } from './hooks/useAppRouter.js';
import { buildProposalShareUrl, useExplorer } from './hooks/useExplorer.js';
import { GENERAL_CATEGORY_ID } from './utils/format.js';
import {
  getMediaServerOverride,
  resolveMediaServerUrl,
  setMediaServerOverride,
} from './utils/media-client.js';
import { MediaRuntimeProvider } from './utils/media-context.js';
import { AppRoute, graphFocusToRoute, routeToGraphFocus } from './utils/router.js';
import type { GraphFocus } from './utils/sankey-graph.js';
import {
  clampSidebarWidth,
  loadSidebarPreferences,
  saveSidebarPreferences,
  type SidebarPreferences,
} from './utils/sidebar-preferences.js';

function isCompactViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth <= 900;
}

export function App() {
  const explorer = useExplorer();
  const { route, navigate } = useAppRouter();

  const [displayNameInput, setDisplayNameInput] = useState('');
  const [sidebarPrefs, setSidebarPrefs] = useState<SidebarPreferences>(() =>
    loadSidebarPreferences(isCompactViewport()),
  );
  const sidebarCollapsed = sidebarPrefs.collapsed;
  const sidebarWidth = sidebarPrefs.width;

  const setSidebarCollapsed = useCallback((updater: boolean | ((prev: boolean) => boolean)) => {
    setSidebarPrefs((prev) => {
      const nextCollapsed = typeof updater === 'function' ? updater(prev.collapsed) : updater;
      return nextCollapsed === prev.collapsed ? prev : { ...prev, collapsed: nextCollapsed };
    });
  }, []);

  const handleSidebarWidthChange = useCallback((nextWidth: number) => {
    const clamped = clampSidebarWidth(nextWidth);
    setSidebarPrefs((prev) => (prev.width === clamped ? prev : { ...prev, width: clamped }));
  }, []);

  useEffect(() => {
    saveSidebarPreferences(sidebarPrefs);
  }, [sidebarPrefs]);

  const [showNewCategoryForm, setShowNewCategoryForm] = useState(false);
  const [confirmNewCategory, setConfirmNewCategory] = useState(false);
  const [newCatError, setNewCatError] = useState<string | null>(null);
  const [newCatTitle, setNewCatTitle] = useState('');
  const [newCatBody, setNewCatBody] = useState('');
  const [newSubjectModalCategoryId, setNewSubjectModalCategoryId] = useState<string | null>(null);
  const [newSubjectTitle, setNewSubjectTitle] = useState('');
  const [newSubjectBody, setNewSubjectBody] = useState('');
  const [newSubjectError, setNewSubjectError] = useState<string | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [relaysDraft, setRelaysDraft] = useState('');
  const [serverOverrideInput, setServerOverrideInput] = useState(() => getMediaServerOverride());
  const [dismissedStatus, setDismissedStatus] = useState(false);
  const [dismissedError, setDismissedError] = useState(false);

  const closeNewCategoryModal = useCallback(() => {
    setShowNewCategoryForm(false);
    setConfirmNewCategory(false);
    setNewCatError(null);
  }, []);

  const closeNewSubjectModal = useCallback(() => {
    setNewSubjectModalCategoryId(null);
    setNewSubjectTitle('');
    setNewSubjectBody('');
    setNewSubjectError(null);
  }, []);

  const handleCreateSubjectModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newSubjectTitle.trim();
    if (trimmedTitle.length < 5) {
      setNewSubjectError('O título do assunto precisa ter pelo menos 5 caracteres.');
      return;
    }
    const catId = newSubjectModalCategoryId;
    const createdScope = await explorer.createSubject({
      title: trimmedTitle,
      body: newSubjectBody.trim() || 'Abertura de assunto',
      categoryHashHex: catId && catId !== GENERAL_CATEGORY_ID ? catId : undefined,
      deliberationMode: 'QUORUM',
    });
    if (createdScope) {
      const resolvedCatId = catId ?? GENERAL_CATEGORY_ID;
      if (activeCommunityId) {
        saveLastCategoryId(activeCommunityId, resolvedCatId);
        expandHomeCategory(activeCommunityId, resolvedCatId);
      }
      closeNewSubjectModal();
      if (activeCommunityId) {
        navigate({
          kind: 'workspace',
          communityId: activeCommunityId,
          categoryId: resolvedCatId,
          subjectScope: createdScope,
          proposalId: null,
          newSubject: false,
        });
      }
    }
  };

  useEffect(() => {
    setDismissedStatus(false);
  }, [explorer.statusMessage]);

  useEffect(() => {
    setDismissedError(false);
  }, [explorer.errorMessage]);

  const routeCommunityId = 'communityId' in route ? route.communityId : null;
  const prevSelectedCommunityIdRef = useRef<string | null>(explorer.selectedCommunityId);

  const closeSidebarOnMobile = () => {
    if (isCompactViewport()) {
      setSidebarCollapsed(true);
    }
  };

  const navigateAndClose = (nextRoute: AppRoute, options?: NavigateOptions) => {
    navigate(nextRoute, options);
    closeSidebarOnMobile();
  };

  // Sincroniza a comunidade selecionada no explorer quando a rota especifica uma comunidade
  useEffect(() => {
    if (!routeCommunityId || explorer.loading) {
      return;
    }
    const exists = explorer.communities.some((c) => c.communityId === routeCommunityId);
    if (exists && explorer.selectedCommunityId !== routeCommunityId) {
      explorer.setSelectedCommunityId(routeCommunityId);
    }
  }, [
    explorer.communities,
    explorer.loading,
    explorer.selectedCommunityId,
    explorer.setSelectedCommunityId,
    routeCommunityId,
  ]);

  // Redireciona rota raiz e canonicaliza URLs legadas (/?c=...)
  useEffect(() => {
    if (explorer.loading || !explorer.identity) {
      return;
    }
    if (route.kind === 'root') {
      if (explorer.communities.length > 0) {
        const targetId = explorer.selectedCommunityId ?? explorer.communities[0]!.communityId;
        navigate({ kind: 'feed', communityId: targetId }, { replace: true });
      } else {
        navigate({ kind: 'add-community' }, { replace: true });
      }
      return;
    }
    if (typeof window !== 'undefined' && window.location.pathname === '/') {
      navigate(route, { replace: true });
    }
  }, [
    explorer.communities,
    explorer.identity,
    explorer.loading,
    explorer.selectedCommunityId,
    navigate,
    route,
  ]);

  // Ao criar/entrar em uma comunidade a partir de /communities/add, abre o feed dela
  useEffect(() => {
    const prevId = prevSelectedCommunityIdRef.current;
    prevSelectedCommunityIdRef.current = explorer.selectedCommunityId;
    if (
      route.kind === 'add-community' &&
      explorer.selectedCommunityId &&
      explorer.selectedCommunityId !== prevId
    ) {
      navigate({ kind: 'feed', communityId: explorer.selectedCommunityId });
    }
  }, [explorer.selectedCommunityId, navigate, route.kind]);

  // Close category modal on Escape
  useEffect(() => {
    if (!showNewCategoryForm) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeNewCategoryModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeNewCategoryModal, showNewCategoryForm]);

  const activeView: AppViewMode =
    route.kind === 'graph'
      ? 'graph'
      : route.kind === 'workspace'
        ? 'workspace'
        : route.kind === 'templates'
          ? 'templates'
          : route.kind === 'files'
            ? 'files'
            : route.kind === 'investments'
              ? 'investments'
              : route.kind === 'community-settings' || route.kind === 'add-community'
                ? 'communities'
                : route.kind === 'profile'
                  ? 'profile'
                  : route.kind === 'storage'
                    ? 'storage'
                    : 'feed';

  const communitiesTab: CommunitiesTab =
    route.kind === 'add-community'
      ? 'add'
      : route.kind === 'community-settings'
        ? (route.tab ?? 'overview')
        : 'overview';
  const selectedCategoryId = route.kind === 'workspace' ? route.categoryId : GENERAL_CATEGORY_ID;
  const selectedSubjectScope = route.kind === 'workspace' ? route.subjectScope : null;
  const selectedProposalId = route.kind === 'workspace' ? route.proposalId : null;
  const graphFocus: GraphFocus =
    route.kind === 'graph' ? routeToGraphFocus(route) : { kind: 'community' };

  const projection = explorer.projection;
  const communityTitle = explorer.selectedCommunity
    ? (projection?.activeConfig?.title ?? explorer.selectedCommunity.title)
    : null;

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const commSuffix = communityTitle ? ` · ${communityTitle}` : '';
    switch (route.kind) {
      case 'profile':
        document.title = 'Meu Perfil — Sintetize';
        break;
      case 'storage':
        document.title = 'Dados Locais (Nó) — Sintetize';
        break;
      case 'add-community':
        document.title = 'Adicionar Comunidade — Sintetize';
        break;
      case 'community-settings':
        document.title = `Governança${commSuffix} — Sintetize`;
        break;
      case 'graph':
        document.title = `Grafo${commSuffix} — Sintetize`;
        break;
      case 'workspace':
        document.title = `Assuntos${commSuffix} — Sintetize`;
        break;
      case 'templates':
        document.title = `Modelos${commSuffix} — Sintetize`;
        break;
      case 'files':
        document.title = `Arquivos${commSuffix} — Sintetize`;
        break;
      default:
        document.title = communityTitle
          ? `Início${commSuffix} — Sintetize`
          : 'Sintetize — Decisão Coletiva';
        break;
    }
  }, [communityTitle, route.kind]);

  // Redireciona rotas legadas /c/:id/subjects para a Home unificada (/c/:id/feed)
  useEffect(() => {
    if (route.kind === 'subjects') {
      navigate({ kind: 'feed', communityId: route.communityId }, { replace: true });
    }
  }, [navigate, route]);

  // Normaliza categoryId na URL caso um deep-link tenha omitido a categoria real do assunto
  useEffect(() => {
    if (
      route.kind !== 'workspace' ||
      !route.subjectScope ||
      !projection ||
      projection.communityId !== route.communityId
    ) {
      return;
    }
    const subject = projection.subjects.find((s) => s.scope === route.subjectScope);
    if (!subject) {
      return;
    }
    const knownCats = new Set(projection.categories.map((c) => c.docIdHex));
    const resolvedCategoryId =
      subject.categoryHashHex && knownCats.has(subject.categoryHashHex)
        ? subject.categoryHashHex
        : GENERAL_CATEGORY_ID;
    if (resolvedCategoryId !== route.categoryId) {
      navigate({ ...route, categoryId: resolvedCategoryId }, { replace: true });
    }
  }, [navigate, projection, route]);

  // Redireciona rotas /workspace sem assunto selecionado para a Home unificada (ou modal de novo assunto)
  useEffect(() => {
    if (
      route.kind !== 'workspace' ||
      explorer.loading ||
      !explorer.selectedCommunityId ||
      !projection ||
      projection.communityId !== explorer.selectedCommunityId
    ) {
      return;
    }
    const hasSubject =
      route.subjectScope !== null &&
      projection.subjects.some((subject) => subject.scope === route.subjectScope);
    if (!hasSubject) {
      if (route.newSubject) {
        setNewSubjectModalCategoryId(route.categoryId);
      }
      navigate({ kind: 'feed', communityId: explorer.selectedCommunityId }, { replace: true });
    }
  }, [explorer.loading, explorer.selectedCommunityId, navigate, projection, route]);

  const chatSubjectScopes = useMemo(() => {
    const scopes = new Set<string>();
    for (const [scope, workshop] of Object.entries(explorer.workshopsByScope)) {
      if (workshop.messages.length > 0) {
        scopes.add(scope);
      }
    }
    return scopes;
  }, [explorer.workshopsByScope]);

  const mediaRuntimeValue = useMemo(() => {
    const mediaServerUrl = resolveMediaServerUrl(projection?.activeConfig?.mediaServerUrl);
    const filesIndex = projectCommunityFiles(projection, explorer.workshopsByScope, {
      includeDrafts: true,
    });
    return {
      mediaServerUrl,
      communityMediaFiles: filesIndex.mediaFiles,
      onUploadMedia: explorer.uploadCommunityMedia,
      onNotifyStatus: explorer.notifyStatus,
    };
  }, [explorer.notifyStatus, explorer.uploadCommunityMedia, explorer.workshopsByScope, projection]);

  if (explorer.loading) {
    return (
      <div className="explorer-shell">
        <div className="card onboarding-card">
          <p className="md-body-medium">Carregando armazenamento local IndexedDB...</p>
        </div>
      </div>
    );
  }

  if (!explorer.identity) {
    const handleOnboard = (e: FormEvent) => {
      e.preventDefault();
      if (!displayNameInput.trim()) {
        return;
      }
      void explorer.createIdentity(displayNameInput);
    };

    return (
      <div className="explorer-shell">
        <form className="card onboarding-card" onSubmit={handleOnboard}>
          <div className="card__header">
            <div className="topbar__brand">
              <MaterialIcon name="key" filled />
              <h1 className="md-headline-small">Sintetize</h1>
            </div>
          </div>
          <p className="md-body-medium" style={{ marginBottom: 16 }}>
            Crie sua identidade para participar de comunidades, publicar propostas e registrar seus
            picks.
          </p>
          {explorer.errorMessage && (
            <div className="banner banner--error" role="alert" style={{ marginBottom: 14 }}>
              <span className="material-symbols-rounded" aria-hidden="true">
                error
              </span>
              <span>{explorer.errorMessage}</span>
            </div>
          )}
          <div className="field">
            <label htmlFor="identity-name">Seu nome de exibição</label>
            <input
              id="identity-name"
              className="input"
              placeholder="Ex.: Ana Silva"
              value={displayNameInput}
              onChange={(e) => setDisplayNameInput(e.target.value)}
              required
            />
          </div>
          <div className="btn-row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <button type="submit" className="btn btn--primary" disabled={explorer.busy}>
              <MaterialIcon name="verified_user" />
              <span>Gerar identidade local</span>
            </button>
            <button
              type="button"
              className="btn btn--tonal"
              disabled={explorer.busy}
              onClick={() =>
                void explorer.seedLargeDataset('large', displayNameInput.trim() || undefined)
              }
            >
              <MaterialIcon name="dataset" />
              <span>
                {explorer.busy && explorer.seedProgress
                  ? 'Gerando seed...'
                  : 'Popular Seed de Grande Porte'}
              </span>
            </button>
          </div>
          {explorer.seedProgress && (
            <p className="md-body-medium" style={{ marginTop: 12 }}>
              {explorer.seedProgress}
            </p>
          )}
        </form>
      </div>
    );
  }

  const myPubHex = explorer.identity.publicKeyHex;
  const categories = projection?.categories ?? [];
  const members = projection?.members ?? [];
  const allSubjects = projection?.subjects ?? [];
  const allProposals = projection?.proposals ?? [];

  const pendingSupportCount = allSubjects.filter((subj) => {
    if (explorer.hiddenDocIds.has(subj.docIdHex)) {
      return false;
    }
    const subjProps = allProposals.filter(
      (p) =>
        p.scope === subj.scope &&
        !explorer.hiddenDocIds.has(p.docIdHex) &&
        p.supersededByDocIdHex === null,
    );
    return subjProps.length > 0 && !subjProps.some((p) => p.supporterPubs.includes(myPubHex));
  }).length;

  const knownCategoryIds = new Set(categories.map((c) => c.docIdHex));
  const selectedCategoryObj =
    selectedCategoryId === GENERAL_CATEGORY_ID
      ? null
      : (categories.find((c) => c.docIdHex === selectedCategoryId) ?? null);

  const activeCategoryTitle = selectedCategoryObj ? selectedCategoryObj.title : 'Geral';

  const selectedSubject = allSubjects.find((s) => s.scope === selectedSubjectScope) ?? null;

  const activeCommunityId = routeCommunityId ?? explorer.selectedCommunityId ?? null;

  const routeCommunityMissing =
    routeCommunityId !== null &&
    !explorer.communities.some((c) => c.communityId === routeCommunityId);

  const handleSelectCategory = (categoryId: string) => {
    if (!activeCommunityId) {
      return;
    }
    navigateAndClose({
      kind: 'workspace',
      communityId: activeCommunityId,
      categoryId,
      subjectScope: null,
      proposalId: null,
      newSubject: false,
    });
  };

  const handleSelectSubjectFromTree = (categoryId: string, scope: string) => {
    if (!activeCommunityId) {
      return;
    }
    navigateAndClose({
      kind: 'workspace',
      communityId: activeCommunityId,
      categoryId,
      subjectScope: scope,
      proposalId: null,
      newSubject: false,
    });
  };

  const handleOpenGraph = (focus?: GraphFocus) => {
    if (!activeCommunityId) {
      return;
    }
    navigateAndClose(
      focus
        ? graphFocusToRoute(activeCommunityId, focus)
        : {
            kind: 'graph',
            communityId: activeCommunityId,
            categoryId: null,
            subjectScope: null,
          },
    );
  };

  const handleOpenProposalFromFeed = (categoryId: string, scope: string, proposalId: string) => {
    if (!activeCommunityId) {
      return;
    }
    navigateAndClose({
      kind: 'workspace',
      communityId: activeCommunityId,
      categoryId,
      subjectScope: scope,
      proposalId,
      newSubject: false,
    });
  };

  const handleRequestNewSubject = (categoryId: string) => {
    if (!activeCommunityId) {
      return;
    }
    navigateAndClose({
      kind: 'workspace',
      communityId: activeCommunityId,
      categoryId,
      subjectScope: null,
      proposalId: null,
      newSubject: true,
    });
  };

  const handleCreateCategorySubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newCatTitle.trim();
    if (trimmedTitle.length < 5) {
      setNewCatError('O nome da categoria deve ter pelo menos 5 caracteres.');
      return;
    }
    const duplicate = categories.some(
      (cat) => cat.title.trim().toLowerCase() === trimmedTitle.toLowerCase(),
    );
    if (duplicate) {
      setNewCatError('Já existe uma categoria com esse nome nesta comunidade.');
      return;
    }
    setNewCatError(null);
    if (!confirmNewCategory) {
      setConfirmNewCategory(true);
      return;
    }
    const createdId = await explorer.createCategory({
      title: trimmedTitle,
      body: newCatBody.trim(),
    });
    if (createdId) {
      if (activeCommunityId) {
        saveLastCategoryId(activeCommunityId, createdId);
      }
      setNewCatTitle('');
      setNewCatBody('');
      setConfirmNewCategory(false);
      setNewCatError(null);
      setShowNewCategoryForm(false);
      handleSelectCategory(createdId);
    }
  };

  const handleShareProposal = async (proposal: ProposalSummaryView) => {
    if (!explorer.selectedCommunity) {
      return;
    }
    const subj = allSubjects.find((s) => s.scope === proposal.scope);
    const resolvedCategoryId =
      subj?.categoryHashHex && knownCategoryIds.has(subj.categoryHashHex)
        ? subj.categoryHashHex
        : null;
    const url = buildProposalShareUrl({
      communityId: explorer.selectedCommunity.communityId,
      categoryId: resolvedCategoryId,
      subjectScope: proposal.scope,
      proposalId: proposal.docIdHex,
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(url);
      explorer.notifyStatus('Link da proposta copiado para a área de transferência.');
    }
  };

  const jumpToWorkspaceScope = (scope: string, proposalId: string | null) => {
    if (!explorer.selectedCommunityId) {
      return;
    }
    const subj = allSubjects.find((s) => s.scope === scope);
    const categoryId =
      subj?.categoryHashHex && knownCategoryIds.has(subj.categoryHashHex)
        ? subj.categoryHashHex
        : GENERAL_CATEGORY_ID;
    navigateAndClose({
      kind: 'workspace',
      communityId: explorer.selectedCommunityId,
      categoryId,
      subjectScope: scope,
      proposalId,
      newSubject: false,
    });
  };

  const handleJumpToProposalFromProfile = (scope: string, targetHashHex: string) => {
    jumpToWorkspaceScope(scope, targetHashHex);
  };

  const invtEnabled = Boolean(
    projection?.activeConfig?.invtEnabled ||
    (projection?.investmentLedger.investments.length ?? 0) > 0,
  );
  const pendingInvestmentCount = projection?.investmentLedger.pendingCount ?? 0;
  const visibleStatusMessage = !dismissedStatus ? explorer.statusMessage : null;
  const visibleErrorMessage = !dismissedError ? explorer.errorMessage : null;

  return (
    <MediaRuntimeProvider value={mediaRuntimeValue}>
      <div className="explorer-shell">
        <div className="app-shell">
          <NavigationRail
            activeView={activeView}
            isAddingCommunity={activeView === 'communities' && communitiesTab === 'add'}
            communities={explorer.communities}
            selectedCommunityId={explorer.selectedCommunityId}
            selectedCommunityTitle={communityTitle}
            identityName={explorer.identity.displayName}
            syncState={explorer.syncState}
            categories={categories}
            subjects={allSubjects}
            chatSubjectScopes={chatSubjectScopes}
            hiddenDocIds={explorer.hiddenDocIds}
            selectedCategoryId={selectedCategoryId}
            selectedSubjectScope={selectedSubjectScope}
            pendingSupportCount={pendingSupportCount}
            invtEnabled={invtEnabled}
            pendingInvestmentCount={pendingInvestmentCount}
            hasCommunity={explorer.selectedCommunity !== null}
            collapsed={sidebarCollapsed}
            width={sidebarWidth}
            busy={explorer.busy}
            onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
            onWidthChange={handleSidebarWidthChange}
            onResync={explorer.resync}
            onNavigate={navigateAndClose}
            onRequestNewCategory={() => {
              setShowNewCategoryForm(true);
            }}
            onSelectCommunity={(communityId) => {
              navigate({ kind: 'feed', communityId });
            }}
            onRequestNewSubject={(categoryId) => {
              setNewSubjectModalCategoryId(categoryId);
            }}
          />

          <main className="app-content">
            {(visibleStatusMessage || visibleErrorMessage) && (
              <div className="app-banners">
                {visibleStatusMessage && (
                  <div className="banner banner--info" role="status">
                    <MaterialIcon name="info" />
                    <span style={{ flex: 1 }}>{visibleStatusMessage}</span>
                    <button
                      type="button"
                      className="icon-btn icon-btn--xs"
                      onClick={() => setDismissedStatus(true)}
                      aria-label="Fechar aviso"
                      title="Fechar aviso"
                    >
                      <MaterialIcon name="close" />
                    </button>
                  </div>
                )}

                {visibleErrorMessage && (
                  <div className="banner banner--error" role="alert">
                    <span className="material-symbols-rounded" aria-hidden="true">
                      error
                    </span>
                    <span style={{ flex: 1 }}>{visibleErrorMessage}</span>
                    <button
                      type="button"
                      className="icon-btn icon-btn--xs"
                      onClick={() => setDismissedError(true)}
                      aria-label="Fechar aviso"
                      title="Fechar aviso"
                    >
                      <MaterialIcon name="close" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeView === 'communities' &&
              communitiesTab !== 'add' &&
              explorer.selectedCommunity && (
                <GovernanceStageView
                  myPubHex={myPubHex}
                  selectedCommunity={explorer.selectedCommunity}
                  projection={projection}
                  generatedInviteCode={explorer.generatedInviteCode}
                  initialTab={communitiesTab}
                  sidebarCollapsed={sidebarCollapsed}
                  busy={explorer.busy}
                  onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
                  onBackToHome={() => {
                    if (explorer.selectedCommunityId) {
                      navigate({ kind: 'feed', communityId: explorer.selectedCommunityId });
                    }
                  }}
                  onProposeConfigVersion={explorer.proposeConfigVersion}
                  onSupportConfigVersion={explorer.supportConfigVersion}
                  onGenerateInvite={() => explorer.generateInvite()}
                  onEndorseInvite={explorer.endorseInvite}
                  onLeaveCommunity={explorer.leaveCommunity}
                  onCreateSnapshot={explorer.createSnapshot}
                />
              )}

            {activeView === 'communities' &&
              (communitiesTab === 'add' || !explorer.selectedCommunity) && (
                <div className="subview-frame">
                  <header className="channel-topbar">
                    <div className="channel-topbar__left">
                      <button
                        type="button"
                        className={
                          sidebarCollapsed ? 'icon-btn' : 'icon-btn channel-topbar__menu-mobile'
                        }
                        onClick={() => setSidebarCollapsed((prev) => !prev)}
                        title="Mostrar barra lateral"
                        aria-label="Mostrar barra lateral"
                      >
                        <MaterialIcon name="menu" />
                      </button>
                      <div className="channel-title-wrap">
                        <MaterialIcon name="add" />
                        <h1 className="channel-title">Adicionar Comunidade</h1>
                      </div>
                    </div>
                  </header>
                  <div className="subview-scroll">
                    <div className="subview-container">
                      <CommunitiesView
                        myPubHex={myPubHex}
                        selectedCommunity={explorer.selectedCommunity}
                        projection={projection}
                        generatedInviteCode={explorer.generatedInviteCode}
                        activeTab={communitiesTab}
                        busy={explorer.busy}
                        seedProgress={explorer.seedProgress}
                        onChangeTab={(nextTab) => {
                          if (nextTab === 'add') {
                            navigate({ kind: 'add-community' });
                          } else if (explorer.selectedCommunityId) {
                            navigate({
                              kind: 'community-settings',
                              communityId: explorer.selectedCommunityId,
                              tab: nextTab,
                            });
                          }
                        }}
                        onGoToWorkspace={() => {
                          if (explorer.selectedCommunityId) {
                            navigate({
                              kind: 'feed',
                              communityId: explorer.selectedCommunityId,
                            });
                          }
                        }}
                        onCreateCommunity={explorer.createCommunity}
                        onJoinWithInvite={explorer.joinWithInvite}
                        onUpdateRelays={explorer.updateRelays}
                        onProposeConfigVersion={explorer.proposeConfigVersion}
                        onSupportConfigVersion={explorer.supportConfigVersion}
                        onGenerateInvite={() => explorer.generateInvite()}
                        onEndorseInvite={explorer.endorseInvite}
                        onLeaveCommunity={explorer.leaveCommunity}
                        onSeedDataset={(scale) => explorer.seedLargeDataset(scale)}
                      />
                    </div>
                  </div>
                </div>
              )}

            {activeView === 'profile' && (
              <div className="subview-frame">
                <header className="channel-topbar">
                  <div className="channel-topbar__left">
                    <button
                      type="button"
                      className={
                        sidebarCollapsed ? 'icon-btn' : 'icon-btn channel-topbar__menu-mobile'
                      }
                      onClick={() => setSidebarCollapsed((prev) => !prev)}
                      title="Mostrar barra lateral"
                      aria-label="Mostrar barra lateral"
                    >
                      <MaterialIcon name="menu" />
                    </button>
                    <div className="channel-title-wrap">
                      <MaterialIcon name="person" />
                      <h1 className="channel-title">Meu Perfil e Picks</h1>
                    </div>
                  </div>
                </header>
                <div className="subview-scroll">
                  <div className="subview-container">
                    <ProfileView
                      identity={explorer.identity}
                      selectedCommunityTitle={communityTitle}
                      projection={projection}
                      busy={explorer.busy}
                      seedProgress={explorer.seedProgress}
                      onOpenProposal={handleJumpToProposalFromProfile}
                      onSeedDataset={(scale) => explorer.seedLargeDataset(scale)}
                      onResetAllData={async () => {
                        await explorer.resetAllData();
                        navigate({ kind: 'root' }, { replace: true });
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {activeView === 'storage' && (
              <div className="subview-frame">
                <header className="channel-topbar">
                  <div className="channel-topbar__left">
                    <button
                      type="button"
                      className={
                        sidebarCollapsed ? 'icon-btn' : 'icon-btn channel-topbar__menu-mobile'
                      }
                      onClick={() => setSidebarCollapsed((prev) => !prev)}
                      title="Mostrar barra lateral"
                      aria-label="Mostrar barra lateral"
                    >
                      <MaterialIcon name="menu" />
                    </button>
                    <div className="channel-title-wrap">
                      <MaterialIcon name="dataset" />
                      <h1 className="channel-title">Dados Locais deste Nó</h1>
                    </div>
                  </div>
                </header>
                <div className="subview-scroll">
                  <div className="subview-container">
                    <LocalStorageView
                      identity={explorer.identity}
                      communities={explorer.communities}
                      loadAllPackets={explorer.listAllStoredPackets}
                      loadAllChatFiles={explorer.listAllChatFiles}
                    />
                  </div>
                </div>
              </div>
            )}

            {(activeView === 'feed' ||
              activeView === 'graph' ||
              activeView === 'workspace' ||
              activeView === 'templates' ||
              activeView === 'files' ||
              activeView === 'investments') &&
              (!explorer.selectedCommunity || routeCommunityMissing) && (
                <div className="subview-frame">
                  <header className="channel-topbar">
                    <div className="channel-topbar__left">
                      <button
                        type="button"
                        className={
                          sidebarCollapsed ? 'icon-btn' : 'icon-btn channel-topbar__menu-mobile'
                        }
                        onClick={() => setSidebarCollapsed((prev) => !prev)}
                        title="Mostrar barra lateral"
                        aria-label="Mostrar barra lateral"
                      >
                        <MaterialIcon name="menu" />
                      </button>
                      <div className="channel-title-wrap">
                        <MaterialIcon name="hub" />
                        <h1 className="channel-title">Sintetize</h1>
                      </div>
                    </div>
                  </header>
                  <div className="subview-scroll">
                    <div className="empty-state">
                      <MaterialIcon name="groups" />
                      <h2 className="md-title-medium">
                        {routeCommunityMissing
                          ? 'Comunidade não encontrada localmente'
                          : 'Nenhuma comunidade ainda'}
                      </h2>
                      <p className="md-body-medium">
                        {routeCommunityMissing
                          ? 'Você ainda não entrou nesta comunidade neste dispositivo. Use um código de convite ou selecione outra comunidade.'
                          : 'Crie sua primeira comunidade ou entre usando um código de convite para começar a debater.'}
                      </p>
                      <AppLink
                        to={{ kind: 'add-community' }}
                        onNavigate={navigateAndClose}
                        className="btn btn--primary"
                      >
                        <MaterialIcon name="add" />
                        <span>Criar ou entrar em comunidade</span>
                      </AppLink>
                    </div>
                  </div>
                </div>
              )}

            {activeView === 'feed' && explorer.selectedCommunity && !routeCommunityMissing && (
              <CommunityHomeView
                myPubHex={myPubHex}
                communities={explorer.communities}
                selectedCommunityId={explorer.selectedCommunityId}
                communityTitle={communityTitle ?? explorer.selectedCommunity.title}
                projection={projection}
                hiddenDocIds={explorer.hiddenDocIds}
                sidebarCollapsed={sidebarCollapsed}
                busy={explorer.busy}
                onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
                onSelectCommunity={(communityId) => {
                  navigate({ kind: 'feed', communityId });
                }}
                onNavigate={navigateAndClose}
                onOpenSubject={handleSelectSubjectFromTree}
                onRequestNewSubject={handleRequestNewSubject}
                onRequestNewCategory={() => setShowNewCategoryForm(true)}
                onOpenCommunitySettings={() => {
                  if (explorer.selectedCommunityId) {
                    navigateAndClose({
                      kind: 'community-settings',
                      communityId: explorer.selectedCommunityId,
                    });
                  }
                }}
              />
            )}

            {activeView === 'graph' && explorer.selectedCommunity && !routeCommunityMissing && (
              <CommunityGraphView
                myPubHex={myPubHex}
                communityTitle={communityTitle ?? explorer.selectedCommunity.title}
                projection={projection}
                focus={graphFocus}
                sidebarCollapsed={sidebarCollapsed}
                busy={explorer.busy}
                onChangeFocus={(nextFocus) => {
                  if (explorer.selectedCommunityId) {
                    navigate(graphFocusToRoute(explorer.selectedCommunityId, nextFocus));
                  }
                }}
                onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
                onOpenSubjects={() => {
                  if (explorer.selectedCommunityId) {
                    navigate({ kind: 'feed', communityId: explorer.selectedCommunityId });
                  }
                }}
                onOpenCategoryInWorkspace={handleSelectCategory}
                onOpenSubjectInWorkspace={handleSelectSubjectFromTree}
                onOpenProposalInWorkspace={handleOpenProposalFromFeed}
                onPickProposal={explorer.pickProposal}
                onShareProposal={handleShareProposal}
              />
            )}

            {activeView === 'templates' &&
              explorer.selectedCommunity &&
              !routeCommunityMissing &&
              route.kind === 'templates' && (
                <CommunityTemplatesView
                  myPubHex={myPubHex}
                  communityTitle={communityTitle ?? explorer.selectedCommunity.title}
                  projection={projection}
                  selectedCategoryId={route.categoryId}
                  selectedTemplateId={route.templateId}
                  sidebarCollapsed={sidebarCollapsed}
                  busy={explorer.busy}
                  onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
                  onSelectCategory={(categoryId) => {
                    if (explorer.selectedCommunityId) {
                      navigate({
                        kind: 'templates',
                        communityId: explorer.selectedCommunityId,
                        categoryId,
                        templateId: null,
                      });
                    }
                  }}
                  onSelectTemplate={(templateId) => {
                    if (explorer.selectedCommunityId) {
                      navigate({
                        kind: 'templates',
                        communityId: explorer.selectedCommunityId,
                        categoryId: route.categoryId,
                        templateId,
                      });
                    }
                  }}
                  onCreateTemplateCategory={explorer.createTemplateCategory}
                  onCreateProposalTemplate={explorer.createProposalTemplate}
                  onPickTemplate={explorer.pickProposalTemplate}
                  onUseTemplateInSubject={(
                    _template: ProposalTemplateSummaryView,
                    subjectScope: string,
                  ) => {
                    if (!explorer.selectedCommunityId) {
                      return;
                    }
                    const subj = allSubjects.find((s) => s.scope === subjectScope);
                    const resolvedCatId =
                      subj?.categoryHashHex && knownCategoryIds.has(subj.categoryHashHex)
                        ? subj.categoryHashHex
                        : GENERAL_CATEGORY_ID;
                    navigateAndClose({
                      kind: 'workspace',
                      communityId: explorer.selectedCommunityId,
                      categoryId: resolvedCatId,
                      subjectScope,
                      proposalId: null,
                      newSubject: false,
                    });
                  }}
                />
              )}

            {activeView === 'files' && explorer.selectedCommunity && !routeCommunityMissing && (
              <CommunityFilesView
                communityTitle={communityTitle ?? explorer.selectedCommunity.title}
                projection={projection}
                workshopsByScope={explorer.workshopsByScope}
                sidebarCollapsed={sidebarCollapsed}
                onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
                onOpenProposal={(scope, proposalDocIdHex) =>
                  jumpToWorkspaceScope(scope, proposalDocIdHex)
                }
                onOpenSubject={(scope) => jumpToWorkspaceScope(scope, null)}
                onNotifyStatus={explorer.notifyStatus}
              />
            )}

            {activeView === 'investments' &&
              explorer.selectedCommunity &&
              !routeCommunityMissing && (
                <InvestmentsView
                  myPubHex={myPubHex}
                  communityTitle={communityTitle ?? explorer.selectedCommunity.title}
                  projection={projection}
                  sidebarCollapsed={sidebarCollapsed}
                  busy={explorer.busy}
                  onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
                  onOpenCommunitySettings={() => {
                    if (explorer.selectedCommunityId) {
                      navigateAndClose({
                        kind: 'community-settings',
                        communityId: explorer.selectedCommunityId,
                      });
                    }
                  }}
                  onSubmitInvestment={explorer.submitInvestment}
                  onSupportInvestment={explorer.supportInvestment}
                  onWithdrawInvestmentSupport={explorer.withdrawInvestmentSupport}
                />
              )}

            {activeView === 'workspace' &&
              explorer.selectedCommunity &&
              !routeCommunityMissing &&
              selectedSubject && (
                <SubjectStageView
                  communityId={explorer.selectedCommunity.communityId}
                  myPubHex={myPubHex}
                  members={members}
                  categoryId={selectedCategoryId}
                  categoryTitle={activeCategoryTitle}
                  subject={selectedSubject}
                  proposals={allProposals}
                  selectedProposalId={selectedProposalId}
                  templateCategories={projection?.templateCategories ?? BUILTIN_TEMPLATE_CATEGORIES}
                  templates={projection?.templates ?? []}
                  workshop={explorer.workshopsByScope[selectedSubject.scope] ?? null}
                  chatFileRecord={
                    explorer.chatFiles.find((f) => f.subjectScope === selectedSubject.scope) ?? null
                  }
                  sidebarCollapsed={sidebarCollapsed}
                  busy={explorer.busy}
                  hiddenDocIds={explorer.hiddenDocIds}
                  pickHistory={projection?.pickHistory ?? []}
                  onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
                  onBackToHome={() => {
                    if (explorer.selectedCommunityId) {
                      navigate({ kind: 'feed', communityId: explorer.selectedCommunityId });
                    }
                  }}
                  onSelectProposal={(docIdHex) => {
                    if (explorer.selectedCommunityId) {
                      navigate({
                        kind: 'workspace',
                        communityId: explorer.selectedCommunityId,
                        categoryId: selectedCategoryId,
                        subjectScope: selectedSubjectScope,
                        proposalId: docIdHex,
                        newSubject: false,
                      });
                    }
                  }}
                  onCreateProposal={explorer.createProposal}
                  onSendChatMessage={explorer.sendChatMessage}
                  onPublishSharedDraft={explorer.publishSharedDraft}
                  onDeleteSharedDraft={explorer.deleteSharedDraft}
                  onPromoteSharedDraft={explorer.promoteSharedDraftToProposal}
                  onPickProposal={explorer.pickProposal}
                  onShareProposal={handleShareProposal}
                  onOpenGraph={(focus) => handleOpenGraph(focus)}
                  onHideSubject={(docIdHex) => explorer.hideDocument(docIdHex, 'SUBJECT')}
                />
              )}
          </main>

          <MobileBottomNav
            activeView={activeView}
            hasCommunity={explorer.selectedCommunity !== null}
            hasSelectedSubject={selectedSubject !== null}
            selectedCommunityId={explorer.selectedCommunityId}
            pendingSupportCount={pendingSupportCount}
            invtEnabled={invtEnabled}
            pendingInvestmentCount={pendingInvestmentCount}
            onNavigate={navigateAndClose}
            onOpenSettings={() => {
              setRelaysDraft(explorer.selectedCommunity?.relays.join('\n') ?? '');
              setServerOverrideInput(getMediaServerOverride());
              setShowSettingsModal(true);
            }}
          />
        </div>

        {/* Modal de Configurações (Relays + Servidor de Imagens) */}
        {showSettingsModal && explorer.selectedCommunity && (
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="community-settings-modal-heading"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowSettingsModal(false);
            }}
          >
            <div
              className="modal-card stack"
              style={{ maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto' }}
            >
              <div className="composer-card__header" style={{ marginBottom: 0 }}>
                <h2 id="community-settings-modal-heading" className="md-title-large">
                  Configurações
                </h2>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setShowSettingsModal(false)}
                  aria-label="Fechar modal"
                >
                  <MaterialIcon name="close" />
                </button>
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="settings-relays">Relays Nostr (1 por linha)</label>
                <textarea
                  id="settings-relays"
                  className="textarea mono"
                  rows={3}
                  value={relaysDraft}
                  onChange={(e) => setRelaysDraft(e.target.value)}
                  placeholder="wss://relay.damus.io"
                />
                <div className="btn-row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    disabled={explorer.busy}
                    onClick={() => {
                      const relays = relaysDraft
                        .split(/[\n,]+/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      void explorer.updateRelays(relays);
                    }}
                  >
                    <MaterialIcon name="save" />
                    <span>Salvar relays</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn--outlined btn--sm"
                    onClick={() => setRelaysDraft(DEFAULT_PUBLIC_NOSTR_RELAYS.join('\n'))}
                  >
                    Restaurar padrão
                  </button>
                </div>
              </div>

              <hr
                style={{
                  border: 0,
                  borderTop: '1px solid var(--gov-border-subtle)',
                  margin: '4px 0',
                }}
              />

              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="settings-media-server">
                  Servidor de imagens e arquivos (neste dispositivo)
                </label>
                <input
                  id="settings-media-server"
                  className="input"
                  type="url"
                  value={serverOverrideInput}
                  onChange={(e) => setServerOverrideInput(e.target.value)}
                  placeholder="https://media.suacomunidade.org"
                />
                <span className="md-body-small" style={{ marginTop: 6, display: 'block' }}>
                  {(() => {
                    const activeMediaServerUrl = resolveMediaServerUrl(
                      projection?.activeConfig?.mediaServerUrl ?? null,
                    );
                    return activeMediaServerUrl
                      ? `Servidor ativo: ${activeMediaServerUrl}`
                      : 'Nenhum servidor configurado no momento.';
                  })()}{' '}
                  Retenção de arquivos órfãos: {projection?.activeConfig?.mediaOrphanDays ?? 15}{' '}
                  dias.
                </span>
                <div className="btn-row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => {
                      setMediaServerOverride(serverOverrideInput);
                      explorer.notifyStatus(
                        serverOverrideInput.trim()
                          ? `Servidor de arquivos salvo: ${serverOverrideInput.trim()}`
                          : 'Configuração local do servidor removida.',
                      );
                      setShowSettingsModal(false);
                    }}
                  >
                    <MaterialIcon name="save" />
                    <span>Salvar servidor</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal limpo para criação de nova categoria */}
        {showNewCategoryForm && explorer.selectedCommunity && (
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-cat-heading"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                closeNewCategoryModal();
              }
            }}
          >
            <form className="modal-card" onSubmit={(e) => void handleCreateCategorySubmit(e)}>
              <div className="composer-card__header">
                <h2 id="new-cat-heading" className="md-title-large">
                  Nova Categoria
                </h2>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={closeNewCategoryModal}
                  aria-label="Fechar modal"
                >
                  <MaterialIcon name="close" />
                </button>
              </div>
              {newCatError && (
                <p className="md-body-small" style={{ color: 'var(--md-sys-color-error)' }}>
                  {newCatError}
                </p>
              )}
              {!confirmNewCategory ? (
                <>
                  <div className="field">
                    <label htmlFor="new-cat-title">Nome da categoria (mín. 5 caracteres)</label>
                    <input
                      id="new-cat-title"
                      className="input"
                      minLength={5}
                      required
                      autoFocus={!isCompactViewport()}
                      value={newCatTitle}
                      onChange={(e) => {
                        setNewCatTitle(e.target.value);
                        if (newCatError) setNewCatError(null);
                      }}
                      placeholder="Ex.: Infraestrutura"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="new-cat-body">Descrição (opcional)</label>
                    <input
                      id="new-cat-body"
                      className="input"
                      value={newCatBody}
                      onChange={(e) => setNewCatBody(e.target.value)}
                      placeholder="Ex.: Obras, iluminação e manutenção"
                    />
                  </div>
                  <div className="btn-row">
                    <button type="submit" className="btn btn--primary" disabled={explorer.busy}>
                      <MaterialIcon name="visibility" />
                      <span>Revisar categoria</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn--outlined"
                      onClick={closeNewCategoryModal}
                    >
                      Cancelar
                    </button>
                  </div>
                </>
              ) : (
                <div className="confirm-publish-box">
                  <h3 className="md-title-small">Confirmar publicação da categoria</h3>
                  <p className="md-body-small">
                    Depois de criada, a categoria permanece no histórico da comunidade.
                  </p>
                  <ul className="confirm-publish-list">
                    <li>
                      <strong>Nome:</strong> {newCatTitle.trim()}
                    </li>
                    {newCatBody.trim() && (
                      <li>
                        <strong>Descrição:</strong> {newCatBody.trim()}
                      </li>
                    )}
                  </ul>
                  <div className="btn-row">
                    <button type="submit" className="btn btn--primary" disabled={explorer.busy}>
                      <MaterialIcon name="send" />
                      <span>Confirmar e publicar</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn--outlined"
                      onClick={() => setConfirmNewCategory(false)}
                    >
                      Voltar para editar
                    </button>
                  </div>
                </div>
              )}
            </form>
          </div>
        )}

        {/* Modal para criação de novo assunto mantendo a página atual */}
        {newSubjectModalCategoryId && explorer.selectedCommunity && (
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-subj-heading"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                closeNewSubjectModal();
              }
            }}
          >
            <form className="modal-card" onSubmit={(e) => void handleCreateSubjectModalSubmit(e)}>
              <div className="composer-card__header">
                <h2 id="new-subj-heading" className="md-title-large">
                  Novo Assunto
                </h2>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={closeNewSubjectModal}
                  aria-label="Fechar modal"
                >
                  <MaterialIcon name="close" />
                </button>
              </div>
              <div className="field">
                <label>Categoria</label>
                <SelectMenu
                  value={newSubjectModalCategoryId}
                  options={[
                    { value: GENERAL_CATEGORY_ID, label: 'Geral' },
                    ...(projection?.categories.map((cat) => ({
                      value: cat.docIdHex,
                      label: cat.title,
                    })) ?? []),
                  ]}
                  onChange={(catId) => {
                    setNewSubjectModalCategoryId(catId);
                    if (activeCommunityId) {
                      saveLastCategoryId(activeCommunityId, catId);
                    }
                  }}
                  icon="category"
                  variant="pill"
                  ariaLabel="Selecionar categoria do assunto"
                />
              </div>
              {newSubjectError && (
                <p className="md-body-small" style={{ color: 'var(--md-sys-color-error)' }}>
                  {newSubjectError}
                </p>
              )}
              <div className="field">
                <label htmlFor="new-subj-title">Título do assunto (mín. 5 caracteres)</label>
                <input
                  id="new-subj-title"
                  className="input"
                  minLength={5}
                  required
                  autoFocus={!isCompactViewport()}
                  value={newSubjectTitle}
                  onChange={(e) => {
                    setNewSubjectTitle(e.target.value);
                    if (newSubjectError) setNewSubjectError(null);
                  }}
                  placeholder="Ex.: Iluminação da praça central"
                />
              </div>
              <div className="field">
                <label htmlFor="new-subj-body">Descrição (opcional)</label>
                <textarea
                  id="new-subj-body"
                  className="input"
                  rows={3}
                  value={newSubjectBody}
                  onChange={(e) => setNewSubjectBody(e.target.value)}
                  placeholder="Contexto inicial para a discussão..."
                />
              </div>
              <div className="btn-row">
                <button type="submit" className="btn btn--primary" disabled={explorer.busy}>
                  <MaterialIcon name="send" />
                  <span>Criar assunto</span>
                </button>
                <button type="button" className="btn btn--outlined" onClick={closeNewSubjectModal}>
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </MediaRuntimeProvider>
  );
}
