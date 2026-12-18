import {
  BUILTIN_TEMPLATE_CATEGORIES,
  buildLexicalCorpus,
  projectCommunityFiles,
  searchLexicalCorpus,
  type ProposalSummaryView,
  type ProposalTemplateSummaryView,
} from '@sintetizing/domain';
import type { LocalIdentity } from '@sintetizing/storage';
import {
  FormEvent,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppLink } from './components/AppLink.js';
import { CommunitiesTab, CommunitiesView } from './components/CommunitiesView.js';
import {
  CommunityHomeView,
  expandHomeCategory,
  saveLastCategoryId,
} from './components/CommunityHomeView.js';
import { IdentityBackupCard } from './components/IdentityBackupCard.js';
import { MaterialIcon } from './components/MaterialIcon.js';
import type { AppViewMode } from './components/NavigationRail.js';
import { NotificationsModal } from './components/NotificationsModal.js';
import { OrgSuggestionsDialog } from './components/OrgSuggestionsDialog.js';
import { SelectMenu } from './components/SelectMenu.js';
import {
  SimilarityDetailsModal,
  SimilarityInputAlertButton,
} from './components/SimilaritySuggestionsBanner.js';
import { Badge, Button, Dialog, Field, Input, Textarea } from './components/ui/index.js';

const CommunityFilesView = lazy(() =>
  import('./components/CommunityFilesView.js').then((m) => ({ default: m.CommunityFilesView })),
);
const CommunityGraphView = lazy(() =>
  import('./components/CommunityGraphView.js').then((m) => ({ default: m.CommunityGraphView })),
);
const CommunityTemplatesView = lazy(() =>
  import('./components/CommunityTemplatesView.js').then((m) => ({
    default: m.CommunityTemplatesView,
  })),
);
const GovernanceStageView = lazy(() =>
  import('./components/GovernanceStageView.js').then((m) => ({ default: m.GovernanceStageView })),
);
const InvestmentsView = lazy(() =>
  import('./components/InvestmentsView.js').then((m) => ({ default: m.InvestmentsView })),
);
const LocalStorageView = lazy(() =>
  import('./components/LocalStorageView.js').then((m) => ({ default: m.LocalStorageView })),
);
const MembersView = lazy(() =>
  import('./components/MembersView.js').then((m) => ({ default: m.MembersView })),
);
const ProfileView = lazy(() =>
  import('./components/ProfileView.js').then((m) => ({ default: m.ProfileView })),
);
const SubjectStageView = lazy(() =>
  import('./components/subject/SubjectStageView.js').then((m) => ({ default: m.SubjectStageView })),
);
import { NavigateOptions, useAppRouter } from './hooks/useAppRouter.js';
import { useDebouncedValue } from './hooks/useDebouncedValue.js';
import {
  buildProposalShareUrl,
  getInitialDefaultRelays,
  useExplorer,
} from './hooks/useExplorer.js';
import { usePushNotifications } from './hooks/usePushNotifications.js';
import { isCompactViewport, useViewportMode } from './hooks/useViewportMode.js';
import { HIDE_TEST_TOOLS } from './utils/env.js';
import { flattenCategoryTree } from './utils/category-tree.js';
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

import { ActionToastStack } from './playground/ActionToastStack.js';
import { PLAYGROUND_DB_NAME } from './playground/bot-engine.js';
import { PlaygroundBar } from './playground/PlaygroundBar.js';
import { PlaygroundSetupDialog } from './playground/PlaygroundSetupDialog.js';
import { usePlayground } from './playground/usePlayground.js';
import './playground/playground.css';

const DesktopShell = lazy(() => import('./shells/desktop/DesktopShell.js'));
const MobileShell = lazy(() => import('./shells/mobile/MobileShell.js'));

const PLAYGROUND_SESSION_KEY = 'sintetize.playground.active';

export function App() {
  const { navigate } = useAppRouter();
  const [playgroundMode, setPlaygroundMode] = useState<boolean>(() => {
    if (HIDE_TEST_TOOLS || typeof window === 'undefined') {
      return false;
    }
    return window.sessionStorage.getItem(PLAYGROUND_SESSION_KEY) === '1';
  });

  const enterPlayground = useCallback(() => {
    if (HIDE_TEST_TOOLS) {
      return;
    }
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(PLAYGROUND_SESSION_KEY, '1');
    }
    navigate({ kind: 'root' }, { replace: true });
    setPlaygroundMode(true);
  }, [navigate]);

  const exitPlayground = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(PLAYGROUND_SESSION_KEY);
    }
    navigate({ kind: 'root' }, { replace: true });
    setPlaygroundMode(false);
  }, [navigate]);

  return (
    <ExplorerApp
      key={playgroundMode ? 'playground' : 'real'}
      playgroundMode={playgroundMode}
      onEnterPlayground={enterPlayground}
      onExitPlayground={exitPlayground}
    />
  );
}

interface ExplorerAppProps {
  readonly playgroundMode: boolean;
  readonly onEnterPlayground: () => void;
  readonly onExitPlayground: () => void;
}

function ExplorerApp({ playgroundMode, onEnterPlayground, onExitPlayground }: ExplorerAppProps) {
  const [activeBotIdentity, setActiveBotIdentity] = useState<LocalIdentity | null>(null);
  const [playgroundSetupOpen, setPlaygroundSetupOpen] = useState(false);

  const explorer = useExplorer(
    playgroundMode
      ? {
          dbName: PLAYGROUND_DB_NAME,
          forceOffline: true,
          identityOverride: activeBotIdentity,
        }
      : undefined,
  );
  const playground = usePlayground({
    enabled: playgroundMode,
    getLocalStore: explorer.getLocalStore,
    baseIdentity: explorer.baseIdentity,
    selectedCommunityId: explorer.selectedCommunityId,
    projection: explorer.projection,
    workshopsByScope: explorer.workshopsByScope,
    reloadFromStore: explorer.reloadFromStore,
  });

  useEffect(() => {
    setActiveBotIdentity(playgroundMode ? playground.identityOverride : null);
  }, [playground.identityOverride, playgroundMode]);

  const { route, navigate } = useAppRouter();
  const viewportMode = useViewportMode();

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
  const [newCatParentHashHex, setNewCatParentHashHex] = useState('');
  const [showOrgModal, setShowOrgModal] = useState(false);
  const [newSubjectModalCategoryId, setNewSubjectModalCategoryId] = useState<string | null>(null);
  const [confirmNewSubject, setConfirmNewSubject] = useState(false);
  const [newSubjectTitle, setNewSubjectTitle] = useState('');
  const [newSubjectBody, setNewSubjectBody] = useState('');
  const [newSubjectTemplateHashHex, setNewSubjectTemplateHashHex] = useState('');
  const [newSubjectMode, setNewSubjectMode] = useState<'QUORUM' | 'OPEN'>('QUORUM');
  const [newSubjectDeadlineInput, setNewSubjectDeadlineInput] = useState('');
  const [newSubjectError, setNewSubjectError] = useState<string | null>(null);
  const [showOnboardingRestore, setShowOnboardingRestore] = useState(false);
  const [categorySimilarityModalOpen, setCategorySimilarityModalOpen] = useState(false);
  const [subjectSimilarityModalOpen, setSubjectSimilarityModalOpen] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [openSettingsSection, setOpenSettingsSection] = useState<'relay' | 'media' | 'push' | null>(
    null,
  );
  const [relaysDraft, setRelaysDraft] = useState('');
  const [serverOverrideInput, setServerOverrideInput] = useState(() => getMediaServerOverride());
  const [pushServerDraft, setPushServerDraft] = useState('');
  const [dismissedStatus, setDismissedStatus] = useState(false);
  const [dismissedError, setDismissedError] = useState(false);
  const [pendingOpenDraftId, setPendingOpenDraftId] = useState<string | null>(null);

  useEffect(() => {
    if (route.kind !== 'workspace' && pendingOpenDraftId !== null) {
      setPendingOpenDraftId(null);
    }
  }, [pendingOpenDraftId, route.kind]);

  const closeNewCategoryModal = useCallback(() => {
    setShowNewCategoryForm(false);
    setConfirmNewCategory(false);
    setNewCatError(null);
    setCategorySimilarityModalOpen(false);
  }, []);

  const closeNewSubjectModal = useCallback(() => {
    setNewSubjectModalCategoryId(null);
    setConfirmNewSubject(false);
    setNewSubjectTitle('');
    setNewSubjectBody('');
    setNewSubjectTemplateHashHex('');
    setNewSubjectMode('QUORUM');
    setNewSubjectDeadlineInput('');
    setNewSubjectError(null);
    setSubjectSimilarityModalOpen(false);
  }, []);

  const handleCreateSubjectModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newSubjectTitle.trim();
    if (trimmedTitle.length < 5) {
      setNewSubjectError('O título do assunto precisa ter pelo menos 5 caracteres.');
      return;
    }
    let deadlineUnixSeconds: number | undefined;
    if (newSubjectDeadlineInput.trim()) {
      const parsedMs = Date.parse(newSubjectDeadlineInput);
      if (!Number.isFinite(parsedMs) || parsedMs <= Date.now() + 60_000) {
        setNewSubjectError('O prazo de encerramento deve estar no futuro.');
        return;
      }
      deadlineUnixSeconds = Math.floor(parsedMs / 1000);
    }
    setNewSubjectError(null);
    if (!confirmNewSubject) {
      setConfirmNewSubject(true);
      return;
    }
    const catId = newSubjectModalCategoryId;
    const createdScope = await explorer.createSubject({
      title: trimmedTitle,
      body: newSubjectBody.trim() || 'Abertura de assunto',
      categoryHashHex: catId && catId !== GENERAL_CATEGORY_ID ? catId : undefined,
      templateHashHex: newSubjectTemplateHashHex || undefined,
      deliberationMode: newSubjectMode,
      ...(deadlineUnixSeconds !== undefined ? { deadlineUnixSeconds } : {}),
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
              : route.kind === 'members'
                ? 'members'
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
  const selectedProposalDiffMode = route.kind === 'workspace' ? Boolean(route.diffMode) : false;
  const selectedDiffTeseId = route.kind === 'workspace' ? (route.diffTeseId ?? null) : null;
  const selectedDiffAntiteseId = route.kind === 'workspace' ? (route.diffAntiteseId ?? null) : null;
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
      case 'members':
        document.title = `Membros${commSuffix} — Sintetize`;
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

  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const push = usePushNotifications({
    identity: explorer.identity,
    communityId: explorer.selectedCommunityId,
    communityTitle:
      explorer.projection?.activeConfig?.title ?? explorer.selectedCommunity?.title ?? null,
    relays: explorer.selectedCommunity?.relays ?? [],
    onNotifyStatus: explorer.notifyStatus,
  });

  const openSettingsModal = useCallback(() => {
    const currentOverride = getMediaServerOverride();
    setRelaysDraft(explorer.selectedCommunity?.relays.join('\n') ?? '');
    setServerOverrideInput(currentOverride);
    setPushServerDraft(push.pushServerOverride);
    setOpenSettingsSection(null);
    setShowSettingsModal(true);
  }, [explorer.selectedCommunity?.relays, push.pushServerOverride]);

  const playgroundSetupDialog = playgroundMode ? (
    <PlaygroundSetupDialog
      open={playgroundSetupOpen}
      onOpenChange={setPlaygroundSetupOpen}
      hasCommunity={explorer.selectedCommunity !== null}
      bots={playground.bots}
      activePersonaPubHex={playground.activePersonaPubHex}
      intervalMs={playground.intervalMs}
      history={playground.history}
      lastInviteCode={playground.lastInviteCode}
      busy={playground.busy}
      error={playground.error}
      onCreateCommunity={async (input, opts) => {
        const createdId = await playground.createCommunity(input, opts);
        if (createdId) {
          navigate({ kind: 'feed', communityId: createdId }, { replace: true });
        }
      }}
      onAssumePersona={playground.assumePersona}
      onStepBot={(botId) => void playground.stepOnce(botId)}
      onToggleBotEnabled={playground.toggleBotEnabled}
      onInviteExtraBot={playground.inviteExtraBot}
      onGenerateInviteForUser={async () => {
        await playground.generateInviteForUser();
      }}
      onChangeIntervalMs={playground.setIntervalMs}
      onWipePlayground={async () => {
        await playground.wipePlayground();
        onExitPlayground();
      }}
      onCopyText={(text) => {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          void navigator.clipboard.writeText(text);
          explorer.notifyStatus('Código copiado para a área de transferência.');
        }
      }}
    />
  ) : null;

  const debouncedCatTitle = useDebouncedValue(newCatTitle, 250);
  const debouncedCatBody = useDebouncedValue(newCatBody, 250);
  const debouncedSubjectTitle = useDebouncedValue(newSubjectTitle, 250);
  const debouncedSubjectBody = useDebouncedValue(newSubjectBody, 250);

  const categoriesCorpus = useMemo(
    () =>
      buildLexicalCorpus(
        (projection?.categories ?? []).map((cat) => ({
          id: cat.docIdHex,
          item: cat,
          title: cat.title,
          body: cat.body,
        })),
      ),
    [projection?.categories],
  );

  const subjectsCorpus = useMemo(
    () =>
      buildLexicalCorpus(
        (projection?.subjects ?? []).map((subj) => ({
          id: subj.docIdHex,
          item: subj,
          title: subj.title,
          body: subj.body,
        })),
      ),
    [projection?.subjects],
  );

  const similarCategories = useMemo(() => {
    if (!showNewCategoryForm || debouncedCatTitle.trim().length < 4) {
      return [];
    }
    return searchLexicalCorpus(categoriesCorpus, {
      title: debouncedCatTitle,
      body: debouncedCatBody,
      minScore: 0.48,
      limit: 3,
    });
  }, [categoriesCorpus, debouncedCatBody, debouncedCatTitle, showNewCategoryForm]);

  const similarSubjects = useMemo(() => {
    if (newSubjectModalCategoryId === null || debouncedSubjectTitle.trim().length < 4) {
      return [];
    }
    return searchLexicalCorpus(subjectsCorpus, {
      title: debouncedSubjectTitle,
      body: debouncedSubjectBody,
      minScore: 0.45,
      limit: 3,
    });
  }, [debouncedSubjectBody, debouncedSubjectTitle, newSubjectModalCategoryId, subjectsCorpus]);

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
    if (playgroundMode) {
      return (
        <div className="explorer-shell explorer-shell--playground">
          <PlaygroundBar
            humanDisplayName="Você (Treino)"
            bots={playground.bots}
            activePersonaPubHex={playground.activePersonaPubHex}
            isImpersonatingBot={playground.isImpersonatingBot}
            hasCommunity={false}
            autoPlay={playground.autoPlay}
            busy={playground.busy}
            onChangePersona={playground.assumePersona}
            onToggleAutoPlay={() => playground.setAutoPlay((prev) => !prev)}
            onStepOnce={() => void playground.stepOnce()}
            onOpenSetup={() => setPlaygroundSetupOpen(true)}
            onExitPlayground={onExitPlayground}
          />
          <div className="card onboarding-card">
            <div className="card__header">
              <div className="topbar__brand">
                <MaterialIcon name="science" filled />
                <h1 className="md-headline-small">Playground Isolado</h1>
              </div>
            </div>
            <p className="md-body-medium mb-4">
              Crie uma comunidade de treino com bots para testar propostas, melhorias (diff),
              quórum, confirmação dupla de convites e oficina — tudo em um banco local separado, sem
              afetar seus dados reais.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Button type="button" variant="primary" onClick={() => setPlaygroundSetupOpen(true)}>
                <MaterialIcon name="add_circle" />
                <span>Criar comunidade com bots</span>
              </Button>
              <Button type="button" variant="outlined" onClick={onExitPlayground}>
                <MaterialIcon name="arrow_back" />
                <span>Voltar ao app real</span>
              </Button>
            </div>
          </div>

          {playgroundSetupDialog}
        </div>
      );
    }

    const handleOnboard = (e: FormEvent) => {
      e.preventDefault();
      if (!displayNameInput.trim()) {
        return;
      }
      void explorer.createIdentity(displayNameInput);
    };

    return (
      <div className="explorer-shell">
        <div className="card onboarding-card">
          <div className="card__header">
            <div className="topbar__brand">
              <MaterialIcon name="key" filled />
              <h1 className="md-headline-small">Sintetize</h1>
            </div>
          </div>
          <p className="md-body-medium mb-4">
            Crie sua identidade para participar de comunidades, publicar propostas e registrar seus
            apoios.
          </p>
          {explorer.errorMessage && (
            <div className="banner banner--error mb-3.5" role="alert">
              <MaterialIcon name="error" />
              <span>{explorer.errorMessage}</span>
            </div>
          )}
          <form onSubmit={handleOnboard}>
            <Field label="Seu nome de exibição" htmlFor="identity-name" className="mb-3">
              <Input
                id="identity-name"
                placeholder="Ex.: Ana Silva"
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                required
              />
            </Field>
            <div className="flex flex-wrap gap-2.5">
              <Button type="submit" variant="primary" disabled={explorer.busy}>
                <MaterialIcon name="verified_user" />
                <span>Gerar identidade local</span>
              </Button>
              <Button
                type="button"
                variant="outlined"
                disabled={explorer.busy}
                onClick={() => setShowOnboardingRestore((prev) => !prev)}
              >
                <MaterialIcon name="upload_file" />
                <span>{showOnboardingRestore ? 'Ocultar restauração' : 'Restaurar de backup'}</span>
              </Button>
              {!HIDE_TEST_TOOLS && (
                <button
                  type="button"
                  className="btn btn--outlined"
                  disabled={explorer.busy}
                  onClick={onEnterPlayground}
                >
                  <MaterialIcon name="science" />
                  <span>Experimentar Playground (com Bots)</span>
                </button>
              )}
            </div>
          </form>
          {showOnboardingRestore && (
            <div className="mt-4">
              <IdentityBackupCard
                mode="onboarding"
                isBusy={explorer.busy}
                onImportBackup={explorer.importIdentityBackup}
              />
            </div>
          )}
        </div>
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

  const categorySimilarityItems = similarCategories.map((match) => ({
    id: match.id,
    title: match.item.title,
    meta: `${match.item.subjectCount} ${match.item.subjectCount === 1 ? 'assunto' : 'assuntos'}`,
    percent: match.percent,
    actionLabel: 'Abrir',
    onSelect: () => {
      closeNewCategoryModal();
      handleSelectCategory(match.item.docIdHex);
    },
  }));

  const subjectSimilarityItems = similarSubjects.map((match) => {
    const catId =
      match.item.categoryHashHex && knownCategoryIds.has(match.item.categoryHashHex)
        ? match.item.categoryHashHex
        : GENERAL_CATEGORY_ID;
    const catLabel =
      catId === GENERAL_CATEGORY_ID
        ? 'Geral'
        : (categories.find((c) => c.docIdHex === catId)?.title ?? 'Geral');
    const propCountLabel = `${match.item.proposalCount} ${match.item.proposalCount === 1 ? 'proposta' : 'propostas'}`;
    return {
      id: match.id,
      title: match.item.title,
      meta: `${catLabel} · ${match.item.isExpired ? 'Encerrado' : 'Em aberto'} · ${propCountLabel}`,
      percent: match.percent,
      actionLabel: 'Ir para assunto',
      onSelect: () => {
        closeNewSubjectModal();
        handleSelectSubjectFromTree(catId, match.item.scope);
      },
    };
  });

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
    setNewSubjectTitle('');
    setNewSubjectBody('');
    setNewSubjectError(null);
    setNewSubjectModalCategoryId(categoryId);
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
      parentCategoryHashHex: newCatParentHashHex || undefined,
    });
    if (createdId) {
      if (activeCommunityId) {
        saveLastCategoryId(activeCommunityId, createdId);
      }
      setNewCatTitle('');
      setNewCatBody('');
      setNewCatParentHashHex('');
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
  const pendingGovernanceCount =
    projection?.configVersions.filter((v) => v.status === 'PENDING').length ?? 0;
  const visibleStatusMessage = !dismissedStatus ? explorer.statusMessage : null;
  const visibleErrorMessage = !dismissedError ? explorer.errorMessage : null;

  const mainContent = (
    <main className="app-content">
      <Suspense
        fallback={
          <div className="p-6 text-sm text-on-surface-variant" role="status">
            Carregando visualização...
          </div>
        }
      >
        {(visibleStatusMessage || visibleErrorMessage) && (
          <div className="app-banners">
            {visibleStatusMessage && (
              <div className="banner banner--info" role="status">
                <MaterialIcon name="info" />
                <span className="flex-1">{visibleStatusMessage}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setDismissedStatus(true)}
                  aria-label="Fechar aviso"
                  title="Fechar aviso"
                >
                  <MaterialIcon name="close" />
                </Button>
              </div>
            )}

            {visibleErrorMessage && (
              <div className="banner banner--error" role="alert">
                <MaterialIcon name="error" />
                <span className="flex-1">{visibleErrorMessage}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setDismissedError(true)}
                  aria-label="Fechar aviso"
                  title="Fechar aviso"
                >
                  <MaterialIcon name="close" />
                </Button>
              </div>
            )}
          </div>
        )}

        {activeView === 'communities' && communitiesTab !== 'add' && explorer.selectedCommunity && (
          <GovernanceStageView
            myPubHex={myPubHex}
            selectedCommunity={explorer.selectedCommunity}
            projection={projection}
            initialTab={communitiesTab}
            initialDrawer={route.kind === 'community-settings' ? route.drawer : undefined}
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
                    busy={explorer.busy}
                    seedProgress={explorer.seedProgress}
                    onCreateCommunity={explorer.createCommunity}
                    onJoinWithInvite={explorer.joinWithInvite}
                    onSeedDataset={() => explorer.seedLargeDataset()}
                    onEnterPlayground={playgroundMode ? undefined : onEnterPlayground}
                  />
                </div>
              </div>
            </div>
          )}

        {activeView === 'profile' && (
          <ProfileView
            identity={explorer.identity}
            selectedCommunityTitle={communityTitle}
            communitiesCount={explorer.communities.length}
            projection={projection}
            isBusy={explorer.busy}
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
            onUpdateProfile={explorer.updateMyProfile}
            onExportIdentityBackup={explorer.exportIdentityBackup}
            onImportIdentityBackup={explorer.importIdentityBackup}
            onOpenProposal={handleJumpToProposalFromProfile}
            onOpenTemplate={(categoryId, templateId) => {
              if (!explorer.selectedCommunityId) {
                return;
              }
              navigateAndClose({
                kind: 'templates',
                communityId: explorer.selectedCommunityId,
                categoryId,
                templateId,
              });
            }}
            onOpenInvestments={() => {
              if (!explorer.selectedCommunityId) {
                return;
              }
              navigateAndClose({
                kind: 'investments',
                communityId: explorer.selectedCommunityId,
              });
            }}
            onOpenGovernance={() => {
              if (!explorer.selectedCommunityId) {
                return;
              }
              navigateAndClose({
                kind: 'community-settings',
                communityId: explorer.selectedCommunityId,
              });
            }}
            onNotifyStatus={explorer.notifyStatus}
          />
        )}

        {activeView === 'storage' && (
          <LocalStorageView
            identity={explorer.identity}
            communities={explorer.communities}
            activeProjection={projection}
            sidebarCollapsed={sidebarCollapsed}
            busy={explorer.busy}
            seedProgress={explorer.seedProgress}
            onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
            onOpenCommunity={(communityId) => navigateAndClose({ kind: 'feed', communityId })}
            onNotifyStatus={explorer.notifyStatus}
            onSeedDataset={() => explorer.seedLargeDataset()}
            onResetAllData={async () => {
              await explorer.resetAllData();
              navigate({ kind: 'root' }, { replace: true });
            }}
            loadAllPackets={explorer.listAllStoredPackets}
            loadAllChatFiles={explorer.listAllChatFiles}
            onEnterPlayground={playgroundMode ? undefined : onEnterPlayground}
          />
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
            localDrafts={explorer.drafts}
            hiddenDocIds={explorer.hiddenDocIds}
            sidebarCollapsed={sidebarCollapsed}
            busy={explorer.busy}
            onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
            onSelectCommunity={(communityId) => {
              navigate({ kind: 'feed', communityId });
            }}
            onNavigate={navigateAndClose}
            onOpenSubject={handleSelectSubjectFromTree}
            onOpenDraft={(catId, scope, draftId) => {
              setPendingOpenDraftId(draftId);
              handleSelectSubjectFromTree(catId, scope);
            }}
            onDeleteDraft={(draftId) => {
              void explorer.deleteDraft(draftId);
            }}
            onRequestNewSubject={handleRequestNewSubject}
            onRequestNewCategory={() => setShowNewCategoryForm(true)}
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
            busy={explorer.busy}
            onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
            onOpenProposal={(scope, proposalDocIdHex) =>
              jumpToWorkspaceScope(scope, proposalDocIdHex)
            }
            onOpenSubject={(scope) => jumpToWorkspaceScope(scope, null)}
            onCreateProposal={explorer.createProposal}
            onPublishSharedDraft={explorer.publishSharedDraft}
            onNotifyStatus={explorer.notifyStatus}
          />
        )}

        {activeView === 'members' && explorer.selectedCommunity && !routeCommunityMissing && (
          <MembersView
            communityId={explorer.selectedCommunity.communityId}
            myPubHex={myPubHex}
            communityTitle={communityTitle ?? explorer.selectedCommunity.title}
            projection={projection}
            generatedInviteCode={explorer.generatedInviteCode}
            initialInvitesOpen={route.kind === 'members' && route.drawer === 'invites'}
            sidebarCollapsed={sidebarCollapsed}
            busy={explorer.busy}
            onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
            onGenerateInvite={() => explorer.generateInvite()}
            onEndorseInvite={explorer.endorseInvite}
            onCombineGeneratedInvite={explorer.combineGeneratedInvite}
          />
        )}

        {activeView === 'investments' && explorer.selectedCommunity && !routeCommunityMissing && (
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
              diffMode={selectedProposalDiffMode}
              diffTeseId={selectedDiffTeseId}
              diffAntiteseId={selectedDiffAntiteseId}
              templateCategories={projection?.templateCategories ?? BUILTIN_TEMPLATE_CATEGORIES}
              templates={projection?.templates ?? []}
              workshop={explorer.workshopsByScope[selectedSubject.scope] ?? null}
              chatFileRecord={
                explorer.chatFiles.find((f) => f.subjectScope === selectedSubject.scope) ?? null
              }
              localDrafts={explorer.drafts}
              initialDraftId={pendingOpenDraftId}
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
              onClearInitialDraft={() => setPendingOpenDraftId(null)}
              onSaveDraft={explorer.saveDraft}
              onDeleteDraft={explorer.deleteDraft}
              onSelectProposal={(docIdHex) => {
                if (explorer.selectedCommunityId) {
                  const targetProposal = docIdHex
                    ? allProposals.find((p) => p.docIdHex.toLowerCase() === docIdHex.toLowerCase())
                    : undefined;
                  navigate({
                    kind: 'workspace',
                    communityId: explorer.selectedCommunityId,
                    categoryId: selectedCategoryId,
                    subjectScope: targetProposal?.scope ?? selectedSubjectScope,
                    proposalId: targetProposal?.docIdHex ?? docIdHex,
                    newSubject: false,
                  });
                }
              }}
              onOpenDiff={(proposalId, selection, replace) => {
                if (explorer.selectedCommunityId) {
                  navigate(
                    {
                      kind: 'workspace',
                      communityId: explorer.selectedCommunityId,
                      categoryId: selectedCategoryId,
                      subjectScope: selectedSubjectScope,
                      proposalId,
                      newSubject: false,
                      diffMode: true,
                      diffTeseId: selection?.teseId ?? null,
                      diffAntiteseId: selection?.antiteseId ?? null,
                    },
                    replace ? { replace: true } : undefined,
                  );
                }
              }}
              onCloseDiff={(proposalId) => {
                if (explorer.selectedCommunityId) {
                  navigate({
                    kind: 'workspace',
                    communityId: explorer.selectedCommunityId,
                    categoryId: selectedCategoryId,
                    subjectScope: selectedSubjectScope,
                    proposalId,
                    newSubject: false,
                  });
                }
              }}
              onCreateProposal={explorer.createProposal}
              onCreateProposalTemplate={explorer.createProposalTemplate}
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
      </Suspense>
    </main>
  );

  return (
    <MediaRuntimeProvider value={mediaRuntimeValue}>
      <div
        className={playgroundMode ? 'explorer-shell explorer-shell--playground' : 'explorer-shell'}
      >
        {playgroundMode && (
          <PlaygroundBar
            humanDisplayName={explorer.baseIdentity?.displayName ?? 'Você (Treino)'}
            bots={playground.bots}
            activePersonaPubHex={playground.activePersonaPubHex}
            isImpersonatingBot={playground.isImpersonatingBot}
            hasCommunity={explorer.selectedCommunity !== null}
            autoPlay={playground.autoPlay}
            busy={playground.busy}
            onChangePersona={playground.assumePersona}
            onToggleAutoPlay={() => playground.setAutoPlay((prev) => !prev)}
            onStepOnce={() => void playground.stepOnce()}
            onOpenSetup={() => setPlaygroundSetupOpen(true)}
            onExitPlayground={onExitPlayground}
          />
        )}
        <Suspense fallback={<div className="app-shell">{mainContent}</div>}>
          {viewportMode === 'mobile' ? (
            <MobileShell
              navigation={{
                activeView,
                hasCommunity: explorer.selectedCommunity !== null,
                hasSelectedSubject: selectedSubject !== null,
                selectedCommunityId: explorer.selectedCommunityId,
                selectedCommunityTitle: communityTitle,
                identityName: explorer.identity.displayName,
                syncState: explorer.syncState,
                pendingSupportCount,
                invtEnabled,
                pendingInvestmentCount,
                pendingGovernanceCount,
                notificationsEnabled: push.isSubscribed,
                onNavigate: navigateAndClose,
                onOpenSettings: openSettingsModal,
                onOpenNotifications: () => setShowNotificationsModal(true),
              }}
            >
              {mainContent}
            </MobileShell>
          ) : (
            <DesktopShell
              navigation={{
                activeView,
                isAddingCommunity: activeView === 'communities' && communitiesTab === 'add',
                communities: explorer.communities,
                selectedCommunityId: explorer.selectedCommunityId,
                selectedCommunityTitle: communityTitle,
                identityName: explorer.identity.displayName,
                identityAvatarSha256:
                  projection?.members.find((m) => m.pubHex === explorer.identity?.publicKeyHex)
                    ?.avatarSha256 ?? explorer.identity.avatarSha256,
                syncState: explorer.syncState,
                categories,
                subjects: allSubjects,
                chatSubjectScopes,
                hiddenDocIds: explorer.hiddenDocIds,
                selectedCategoryId,
                selectedSubjectScope,
                pendingSupportCount,
                pendingOrgSuggestionsCount: (projection?.orgSuggestions ?? []).filter(
                  (s) => s.status === 'PENDING',
                ).length,
                invtEnabled,
                pendingInvestmentCount,
                hasCommunity: explorer.selectedCommunity !== null,
                collapsed: sidebarCollapsed,
                width: sidebarWidth,
                busy: explorer.busy,
                onToggleCollapse: () => setSidebarCollapsed((prev) => !prev),
                onWidthChange: handleSidebarWidthChange,
                onResync: explorer.resync,
                notificationsEnabled: push.isSubscribed,
                onOpenSettings: openSettingsModal,
                onOpenNotifications: () => setShowNotificationsModal(true),
                onNavigate: navigateAndClose,
                onRequestNewCategory: () => {
                  setNewCatParentHashHex('');
                  setShowNewCategoryForm(true);
                },
                onOpenOrgModal: () => setShowOrgModal(true),
                onSelectCommunity: (communityId) => {
                  navigate({ kind: 'feed', communityId });
                },
                onRequestNewSubject: (categoryId) => {
                  setNewSubjectModalCategoryId(categoryId);
                },
              }}
            >
              {mainContent}
            </DesktopShell>
          )}
        </Suspense>

        {/* Modal de Configurações (Relay + Imagem + Notificações) */}
        <Dialog
          open={showSettingsModal && explorer.selectedCommunity !== null}
          onOpenChange={setShowSettingsModal}
          title="Configurações"
          closeLabel="Fechar modal"
        >
          {explorer.selectedCommunity &&
            (() => {
              const activeMediaServerUrl = resolveMediaServerUrl(
                projection?.activeConfig?.mediaServerUrl ?? null,
              );
              const relayCount = explorer.selectedCommunity.relays.length;
              const primaryRelay = explorer.selectedCommunity.relays[0] ?? 'Nenhum relay';
              const toggleSection = (section: 'relay' | 'media' | 'push') => {
                setOpenSettingsSection((prev) => (prev === section ? null : section));
              };

              return (
                <div className="flex flex-col gap-3">
                  {/* Nome da comunidade em destaque + status de conexão */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface-container/50 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-base font-bold text-on-surface">
                        {communityTitle ?? explorer.selectedCommunity.title}
                      </span>
                      <div className="mt-1 flex items-center gap-2">
                        <Badge
                          variant={
                            explorer.syncState === 'live'
                              ? 'consensus'
                              : explorer.syncState === 'syncing'
                                ? 'primary'
                                : 'neutral'
                          }
                        >
                          {explorer.syncState === 'live'
                            ? 'Conectado'
                            : explorer.syncState === 'syncing'
                              ? 'Sincronizando...'
                              : 'Offline'}
                        </Badge>
                        <span className="text-xs text-on-surface-variant gov-tabular">
                          {relayCount} {relayCount === 1 ? 'relay' : 'relays'}
                        </span>
                      </div>
                    </div>
                    <Button
                      variant="outlined"
                      size="sm"
                      disabled={explorer.busy}
                      onClick={() => void explorer.resync()}
                    >
                      <MaterialIcon name="refresh" className="text-[17px]" />
                      <span>Sincronizar</span>
                    </Button>
                  </div>

                  {/* 1. Relay Nostr */}
                  <div className="overflow-hidden rounded-[var(--radius-md)] border border-border-subtle">
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-center justify-between gap-3 bg-surface-paper px-3 py-2.5 text-left transition-colors hover:bg-surface-container/50"
                      aria-expanded={openSettingsSection === 'relay'}
                      onClick={() => toggleSection('relay')}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <MaterialIcon name="hub" className="text-[20px] text-primary" />
                        <div className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-on-surface">
                            Relay Nostr
                          </span>
                          <span className="block truncate text-xs text-on-surface-variant">
                            {primaryRelay}
                          </span>
                        </div>
                      </div>
                      <MaterialIcon
                        name={openSettingsSection === 'relay' ? 'expand_less' : 'expand_more'}
                        className="text-[20px] text-on-surface-variant"
                      />
                    </button>

                    {openSettingsSection === 'relay' && (
                      <div className="border-t border-border-subtle bg-surface-container/25 p-3">
                        <Field label="Relays Nostr (1 por linha)" htmlFor="settings-relays">
                          <Textarea
                            id="settings-relays"
                            monospace
                            rows={3}
                            value={relaysDraft}
                            onChange={(e) => setRelaysDraft(e.target.value)}
                            placeholder="ws://localhost:8080"
                          />
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={explorer.busy}
                              onClick={() => {
                                const relays = relaysDraft
                                  .split(/[\n,]+/)
                                  .map((s) => s.trim())
                                  .filter(Boolean);
                                void (async () => {
                                  await explorer.updateRelays(relays);
                                  explorer.notifyStatus('Lista de relays atualizada.');
                                  setOpenSettingsSection(null);
                                })();
                              }}
                            >
                              <MaterialIcon name="save" />
                              <span>Salvar relays</span>
                            </Button>
                            <Button
                              variant="outlined"
                              size="sm"
                              onClick={() => setRelaysDraft(getInitialDefaultRelays().join('\n'))}
                            >
                              Restaurar padrão
                            </Button>
                          </div>
                        </Field>
                      </div>
                    )}
                  </div>

                  {/* 2. Servidor de imagens e arquivos */}
                  <div className="overflow-hidden rounded-[var(--radius-md)] border border-border-subtle">
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-center justify-between gap-3 bg-surface-paper px-3 py-2.5 text-left transition-colors hover:bg-surface-container/50"
                      aria-expanded={openSettingsSection === 'media'}
                      onClick={() => toggleSection('media')}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <MaterialIcon name="image" className="text-[20px] text-primary" />
                        <div className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-on-surface">
                            Servidor de imagens e arquivos
                          </span>
                          <span className="block truncate text-xs text-on-surface-variant">
                            {activeMediaServerUrl ?? 'Nenhum servidor configurado'}
                          </span>
                        </div>
                      </div>
                      <MaterialIcon
                        name={openSettingsSection === 'media' ? 'expand_less' : 'expand_more'}
                        className="text-[20px] text-on-surface-variant"
                      />
                    </button>

                    {openSettingsSection === 'media' && (
                      <div className="border-t border-border-subtle bg-surface-container/25 p-3">
                        <Field
                          label="Servidor personalizado neste dispositivo"
                          htmlFor="settings-media-server"
                          hint={`Retenção de arquivos órfãos da comunidade: ${projection?.activeConfig?.mediaOrphanDays ?? 15} dias.`}
                        >
                          <Input
                            id="settings-media-server"
                            type="url"
                            value={serverOverrideInput}
                            onChange={(e) => setServerOverrideInput(e.target.value)}
                            placeholder="https://media.suacomunidade.org"
                          />
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setMediaServerOverride(serverOverrideInput);
                                explorer.notifyStatus(
                                  serverOverrideInput.trim()
                                    ? `Servidor de arquivos salvo: ${serverOverrideInput.trim()}`
                                    : 'Configuração local do servidor removida.',
                                );
                                setOpenSettingsSection(null);
                              }}
                            >
                              <MaterialIcon name="save" />
                              <span>Salvar servidor</span>
                            </Button>
                            <Button
                              variant="outlined"
                              size="sm"
                              onClick={() => {
                                setServerOverrideInput('');
                                setMediaServerOverride('');
                                explorer.notifyStatus('Usando servidor padrão da comunidade.');
                                setOpenSettingsSection(null);
                              }}
                            >
                              Usar padrão
                            </Button>
                          </div>
                        </Field>
                      </div>
                    )}
                  </div>

                  {/* 3. Servidor de notificações (Push) */}
                  <div className="overflow-hidden rounded-[var(--radius-md)] border border-border-subtle">
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-center justify-between gap-3 bg-surface-paper px-3 py-2.5 text-left transition-colors hover:bg-surface-container/50"
                      aria-expanded={openSettingsSection === 'push'}
                      onClick={() => toggleSection('push')}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <MaterialIcon
                          name={push.isSubscribed ? 'notifications_active' : 'notifications'}
                          className="text-[20px] text-primary"
                        />
                        <div className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-on-surface">
                            Notificações (Push)
                          </span>
                          <span className="block truncate text-xs text-on-surface-variant">
                            {push.pushServerUrl ?? 'Derivado do relay ativo'}
                          </span>
                        </div>
                      </div>
                      <MaterialIcon
                        name={openSettingsSection === 'push' ? 'expand_less' : 'expand_more'}
                        className="text-[20px] text-on-surface-variant"
                      />
                    </button>

                    {openSettingsSection === 'push' && (
                      <div className="border-t border-border-subtle bg-surface-container/25 p-3">
                        <Field
                          label="URL do servidor de alertas neste dispositivo"
                          htmlFor="settings-push-server"
                          hint="Em branco usa automaticamente o servidor padrão do relay."
                        >
                          <Input
                            id="settings-push-server"
                            type="url"
                            value={pushServerDraft}
                            onChange={(e) => setPushServerDraft(e.target.value)}
                            placeholder="http://localhost:8080"
                          />
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                push.savePushServerOverride(pushServerDraft);
                                explorer.notifyStatus(
                                  pushServerDraft.trim()
                                    ? `Servidor de notificações salvo: ${pushServerDraft.trim()}`
                                    : 'Usando servidor de notificações padrão do relay.',
                                );
                                setOpenSettingsSection(null);
                              }}
                            >
                              <MaterialIcon name="save" />
                              <span>Salvar servidor</span>
                            </Button>
                            <Button
                              variant="outlined"
                              size="sm"
                              onClick={() => {
                                setPushServerDraft('');
                                push.savePushServerOverride('');
                                explorer.notifyStatus(
                                  'Usando servidor de notificações padrão do relay.',
                                );
                                setOpenSettingsSection(null);
                              }}
                            >
                              Usar padrão
                            </Button>
                          </div>
                        </Field>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
        </Dialog>

        {/* Modal de Notificações */}
        <NotificationsModal
          open={showNotificationsModal}
          onOpenChange={setShowNotificationsModal}
          communityId={explorer.selectedCommunityId}
          communityTitle={communityTitle}
          push={push}
        />

        {/* Modal limpo para criação de nova categoria */}
        <Dialog
          open={showNewCategoryForm && explorer.selectedCommunity !== null}
          onOpenChange={(open) => {
            if (!open) {
              closeNewCategoryModal();
            }
          }}
          title="Nova Categoria"
          closeLabel="Fechar modal"
        >
          {explorer.selectedCommunity && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => void handleCreateCategorySubmit(e)}
            >
              {newCatError && (
                <p className="text-xs font-medium text-removal" role="alert">
                  {newCatError}
                </p>
              )}
              {!confirmNewCategory ? (
                <>
                  <Field label="Nome da categoria (mín. 5 caracteres)" htmlFor="new-cat-title">
                    <Input
                      id="new-cat-title"
                      minLength={5}
                      required
                      autoFocus={viewportMode !== 'mobile'}
                      value={newCatTitle}
                      onChange={(e) => {
                        setNewCatTitle(e.target.value);
                        if (newCatError) setNewCatError(null);
                      }}
                      placeholder="Ex.: Infraestrutura"
                      rightAdornment={
                        categorySimilarityItems.length > 0 ? (
                          <SimilarityInputAlertButton
                            ariaLabel={`Ver ${categorySimilarityItems.length} ${categorySimilarityItems.length === 1 ? 'categoria parecida' : 'categorias parecidas'}`}
                            onClick={() => setCategorySimilarityModalOpen(true)}
                          />
                        ) : null
                      }
                    />
                  </Field>
                  <Field label="Descrição (opcional)" htmlFor="new-cat-body">
                    <Input
                      id="new-cat-body"
                      value={newCatBody}
                      onChange={(e) => setNewCatBody(e.target.value)}
                      placeholder="Ex.: Obras, iluminação e manutenção"
                    />
                  </Field>
                  {categories.length > 0 && (
                    <Field label="Pasta-pai (opcional)">
                      <SelectMenu
                        value={newCatParentHashHex}
                        options={[
                          { value: '', label: 'Raiz (nível principal)' },
                          ...flattenCategoryTree(categories)
                            .filter((n) => n.depth < 5)
                            .map((n) => ({
                              value: n.category.docIdHex,
                              label: n.indentedTitle,
                            })),
                        ]}
                        onChange={setNewCatParentHashHex}
                        icon="category"
                        variant="pill"
                        ariaLabel="Selecionar pasta-pai da categoria"
                      />
                    </Field>
                  )}
                  <div className="mt-1 flex flex-wrap gap-2">
                    <Button type="submit" variant="primary" disabled={explorer.busy}>
                      <MaterialIcon name="visibility" />
                      <span>Revisar categoria</span>
                    </Button>
                    <Button type="button" variant="outlined" onClick={closeNewCategoryModal}>
                      Cancelar
                    </Button>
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
                  {categorySimilarityItems.length > 0 && (
                    <button
                      type="button"
                      className="banner banner--warning w-full cursor-pointer justify-between border-0 text-left"
                      onClick={() => setCategorySimilarityModalOpen(true)}
                    >
                      <span className="flex items-center gap-2 text-xs font-semibold">
                        <MaterialIcon name="warning" className="shrink-0 text-[16px]" />
                        <span>
                          {categorySimilarityItems.length}{' '}
                          {categorySimilarityItems.length === 1
                            ? 'categoria parecida encontrada'
                            : 'categorias parecidas encontradas'}
                        </span>
                      </span>
                      <span className="text-xs font-semibold underline">Ver parecidas</span>
                    </button>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="primary" disabled={explorer.busy}>
                      <MaterialIcon name="send" />
                      <span>Confirmar e publicar</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outlined"
                      onClick={() => setConfirmNewCategory(false)}
                    >
                      Voltar para editar
                    </Button>
                  </div>
                </div>
              )}
            </form>
          )}
        </Dialog>

        {/* Modal para criação de novo assunto mantendo a página atual */}
        <OrgSuggestionsDialog
          open={showOrgModal && explorer.selectedCommunity !== null}
          onOpenChange={setShowOrgModal}
          myPubHex={explorer.identity?.publicKeyHex ?? ''}
          busy={explorer.busy}
          orgQuorumPct={projection?.effectiveAdvancedParams.orgQuorumPct ?? 15}
          categories={projection?.categories ?? []}
          subjects={projection?.subjects ?? []}
          orgSuggestions={projection?.orgSuggestions ?? []}
          onCreateSuggestion={explorer.createOrgSuggestion}
          onPickSuggestion={explorer.pickOrgSuggestion}
        />

        <Dialog
          open={newSubjectModalCategoryId !== null && explorer.selectedCommunity !== null}
          onOpenChange={(open) => {
            if (!open) {
              closeNewSubjectModal();
            }
          }}
          title="Novo Assunto"
          closeLabel="Fechar modal"
        >
          {newSubjectModalCategoryId && explorer.selectedCommunity && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => void handleCreateSubjectModalSubmit(e)}
            >
              {newSubjectError && (
                <p className="text-xs font-medium text-removal" role="alert">
                  {newSubjectError}
                </p>
              )}
              {!confirmNewSubject ? (
                <>
                  <Field label="Categoria">
                    <SelectMenu
                      value={newSubjectModalCategoryId}
                      options={[
                        { value: GENERAL_CATEGORY_ID, label: 'Geral' },
                        ...flattenCategoryTree(projection?.categories ?? []).map((n) => ({
                          value: n.category.docIdHex,
                          label: n.indentedTitle,
                        })),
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
                  </Field>
                  <Field label="Título do assunto (mín. 5 caracteres)" htmlFor="new-subj-title">
                    <Input
                      id="new-subj-title"
                      minLength={5}
                      required
                      autoFocus={viewportMode !== 'mobile'}
                      value={newSubjectTitle}
                      onChange={(e) => {
                        setNewSubjectTitle(e.target.value);
                        if (newSubjectError) setNewSubjectError(null);
                      }}
                      placeholder="Ex.: Iluminação da praça central"
                      rightAdornment={
                        subjectSimilarityItems.length > 0 ? (
                          <SimilarityInputAlertButton
                            ariaLabel={`Ver ${subjectSimilarityItems.length} ${subjectSimilarityItems.length === 1 ? 'assunto parecido' : 'assuntos parecidos'}`}
                            onClick={() => setSubjectSimilarityModalOpen(true)}
                          />
                        ) : null
                      }
                    />
                  </Field>
                  <Field label="Descrição (opcional)" htmlFor="new-subj-body">
                    <Textarea
                      id="new-subj-body"
                      rows={3}
                      value={newSubjectBody}
                      onChange={(e) => setNewSubjectBody(e.target.value)}
                      placeholder="Contexto inicial para a discussão..."
                    />
                  </Field>
                  <Field label="Modelo de proposta (opcional)">
                    <SelectMenu
                      value={newSubjectTemplateHashHex}
                      options={[
                        { value: '', label: 'Tema livre (sem modelo padrão)' },
                        ...(projection?.templates.map((tpl) => ({
                          value: tpl.docIdHex,
                          label: tpl.originSubjectTitle
                            ? `${tpl.title} (${tpl.originSubjectTitle})`
                            : tpl.title,
                        })) ?? []),
                      ]}
                      onChange={setNewSubjectTemplateHashHex}
                      icon="filter_list"
                      variant="pill"
                      ariaLabel="Selecionar modelo sugerido para o assunto"
                    />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Regime de decisão">
                      <SelectMenu
                        value={newSubjectMode}
                        options={[
                          { value: 'QUORUM', label: 'Decisão com quórum mínimo' },
                          { value: 'OPEN', label: 'Consulta aberta (sem quórum mínimo)' },
                        ]}
                        onChange={(v) => setNewSubjectMode(v === 'OPEN' ? 'OPEN' : 'QUORUM')}
                        icon="filter_list"
                        variant="pill"
                        ariaLabel="Selecionar regime de deliberação do assunto"
                      />
                    </Field>
                    <Field label="Prazo de encerramento (opcional)" htmlFor="new-subj-deadline">
                      <Input
                        id="new-subj-deadline"
                        type="datetime-local"
                        value={newSubjectDeadlineInput}
                        onChange={(e) => {
                          setNewSubjectDeadlineInput(e.target.value);
                          if (newSubjectError) setNewSubjectError(null);
                        }}
                      />
                    </Field>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2">
                    <Button type="submit" variant="primary" disabled={explorer.busy}>
                      <MaterialIcon name="visibility" />
                      <span>Revisar assunto</span>
                    </Button>
                    <Button type="button" variant="outlined" onClick={closeNewSubjectModal}>
                      Cancelar
                    </Button>
                  </div>
                </>
              ) : (
                <div className="confirm-publish-box">
                  <h3 className="md-title-small">Confirmar publicação do assunto</h3>
                  <p className="md-body-small">
                    Depois de criado, o assunto permanece no histórico da comunidade.
                  </p>
                  <ul className="confirm-publish-list">
                    <li>
                      <strong>Título:</strong> {newSubjectTitle.trim()}
                    </li>
                    <li>
                      <strong>Regime:</strong>{' '}
                      {newSubjectMode === 'OPEN'
                        ? 'Consulta aberta (sem quórum mínimo)'
                        : 'Decisão com quórum mínimo'}
                    </li>
                    {newSubjectDeadlineInput.trim() && (
                      <li>
                        <strong>Prazo:</strong>{' '}
                        {new Date(Date.parse(newSubjectDeadlineInput)).toLocaleString('pt-BR')}
                      </li>
                    )}
                    {newSubjectBody.trim() && (
                      <li>
                        <strong>Descrição:</strong> {newSubjectBody.trim()}
                      </li>
                    )}
                    {newSubjectTemplateHashHex && (
                      <li>
                        <strong>Modelo sugerido:</strong>{' '}
                        {projection?.templates.find((t) => t.docIdHex === newSubjectTemplateHashHex)
                          ?.title ?? 'Modelo selecionado'}
                      </li>
                    )}
                  </ul>
                  {subjectSimilarityItems.length > 0 && (
                    <button
                      type="button"
                      className="banner banner--warning w-full cursor-pointer justify-between border-0 text-left"
                      onClick={() => setSubjectSimilarityModalOpen(true)}
                    >
                      <span className="flex items-center gap-2 text-xs font-semibold">
                        <MaterialIcon name="warning" className="shrink-0 text-[16px]" />
                        <span>
                          {subjectSimilarityItems.length}{' '}
                          {subjectSimilarityItems.length === 1
                            ? 'assunto parecido na comunidade'
                            : 'assuntos parecidos na comunidade'}
                        </span>
                      </span>
                      <span className="text-xs font-semibold underline">Ver parecidos</span>
                    </button>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="primary" disabled={explorer.busy}>
                      <MaterialIcon name="send" />
                      <span>Confirmar e publicar</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outlined"
                      onClick={() => setConfirmNewSubject(false)}
                    >
                      Voltar para editar
                    </Button>
                  </div>
                </div>
              )}
            </form>
          )}
        </Dialog>

        <SimilarityDetailsModal
          open={
            categorySimilarityModalOpen && showNewCategoryForm && categorySimilarityItems.length > 0
          }
          onOpenChange={setCategorySimilarityModalOpen}
          title="Categorias parecidas já existem"
          subtitle="Você pode abrir uma categoria existente ou continuar criando a nova."
          items={categorySimilarityItems}
        />

        <SimilarityDetailsModal
          open={
            subjectSimilarityModalOpen &&
            newSubjectModalCategoryId !== null &&
            subjectSimilarityItems.length > 0
          }
          onOpenChange={setSubjectSimilarityModalOpen}
          title="Assuntos parecidos na comunidade"
          subtitle="Evite dividir apoios — confira se algum já trata do mesmo tema ou continue criando."
          items={subjectSimilarityItems}
        />

        {playgroundMode && (
          <>
            <ActionToastStack
              toasts={playground.toasts}
              activePersonaPubHex={playground.activePersonaPubHex}
              onDismiss={playground.dismissToast}
              onNavigate={navigateAndClose}
              onAssumeBot={(pubHex) => {
                playground.assumePersona(pubHex);
                const bot = playground.bots.find((b) => b.identity.publicKeyHex === pubHex);
                if (bot) {
                  explorer.notifyStatus(`Atuando agora como ${bot.identity.displayName}.`);
                }
              }}
              onPauseHover={playground.setPausedHover}
              onCopyInvite={(code) => {
                if (typeof navigator !== 'undefined' && navigator.clipboard) {
                  void navigator.clipboard.writeText(code);
                  explorer.notifyStatus('Convite do bot copiado!');
                }
              }}
            />
            {playgroundSetupDialog}
          </>
        )}
      </div>
    </MediaRuntimeProvider>
  );
}
