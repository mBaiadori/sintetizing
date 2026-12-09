import { useEffect, useState } from 'react';
import type { AppRoute } from '../utils/router.js';
import { AppLink } from './AppLink.js';
import { MaterialIcon } from './MaterialIcon.js';
import type { AppViewMode } from './NavigationRail.js';

export interface MobileBottomNavProps {
  readonly activeView: AppViewMode;
  readonly hasCommunity: boolean;
  readonly selectedCommunityId: string | null;
  readonly selectedCommunityTitle?: string | null | undefined;
  readonly identityName?: string | undefined;
  readonly syncState?: 'idle' | 'syncing' | 'live' | undefined;
  readonly hasSelectedSubject?: boolean | undefined;
  readonly pendingSupportCount: number;
  readonly invtEnabled: boolean;
  readonly pendingInvestmentCount: number;
  readonly pendingGovernanceCount?: number;
  readonly notificationsEnabled?: boolean | undefined;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onOpenSettings?: (() => void) | undefined;
  readonly onOpenNotifications?: (() => void) | undefined;
}

const EXPLORE_VIEWS: ReadonlySet<AppViewMode> = new Set<AppViewMode>([
  'graph',
  'templates',
  'profile',
  'storage',
]);

export function MobileBottomNav({
  activeView,
  hasCommunity,
  selectedCommunityId,
  identityName,
  syncState,
  pendingSupportCount,
  invtEnabled,
  pendingInvestmentCount,
  pendingGovernanceCount = 0,
  notificationsEnabled = false,
  onNavigate,
  onOpenSettings,
  onOpenNotifications,
}: MobileBottomNavProps) {
  const [exploreOpen, setExploreOpen] = useState(false);

  useEffect(() => {
    setExploreOpen(false);
  }, [activeView, selectedCommunityId]);

  useEffect(() => {
    if (!exploreOpen) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExploreOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [exploreOpen]);

  const homeRoute: AppRoute =
    hasCommunity && selectedCommunityId
      ? { kind: 'feed', communityId: selectedCommunityId }
      : { kind: 'add-community' };

  const filesRoute: AppRoute =
    hasCommunity && selectedCommunityId
      ? { kind: 'files', communityId: selectedCommunityId }
      : { kind: 'add-community' };

  const investmentsRoute: AppRoute =
    hasCommunity && selectedCommunityId
      ? { kind: 'investments', communityId: selectedCommunityId }
      : { kind: 'add-community' };

  const membersRoute: AppRoute =
    hasCommunity && selectedCommunityId
      ? { kind: 'members', communityId: selectedCommunityId }
      : { kind: 'add-community' };

  const governanceRoute: AppRoute =
    hasCommunity && selectedCommunityId
      ? { kind: 'community-settings', communityId: selectedCommunityId }
      : { kind: 'add-community' };

  const isHomeActive =
    activeView === 'feed' || activeView === 'subjects' || activeView === 'workspace';
  const isFilesActive = activeView === 'files';
  const isInvestmentsActive = activeView === 'investments';
  const isMembersActive = activeView === 'members';
  const isGovernanceActive = activeView === 'communities';
  const showInvestmentsTab =
    Boolean(hasCommunity && selectedCommunityId) && (invtEnabled || isInvestmentsActive);
  const isExploreActive = EXPLORE_VIEWS.has(activeView);

  const handleSheetNavigate = (route: AppRoute) => {
    setExploreOpen(false);
    onNavigate(route);
  };

  return (
    <>
      {exploreOpen && (
        <>
          <div
            className="mobile-bottom-nav__sheet-backdrop"
            onClick={() => setExploreOpen(false)}
            aria-hidden="true"
          />
          <div
            className="mobile-bottom-nav__sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Mais seções"
          >
            <div className="mobile-bottom-nav__sheet-list">
              {hasCommunity && selectedCommunityId && (
                <>
                  <AppLink
                    to={{
                      kind: 'graph',
                      communityId: selectedCommunityId,
                      categoryId: null,
                      subjectScope: null,
                    }}
                    onNavigate={handleSheetNavigate}
                    className={
                      activeView === 'graph'
                        ? 'mobile-bottom-nav__sheet-item mobile-bottom-nav__sheet-item--active gov-touch-target'
                        : 'mobile-bottom-nav__sheet-item gov-touch-target'
                    }
                    aria-current={activeView === 'graph' ? 'page' : undefined}
                  >
                    <MaterialIcon name="hub" filled={activeView === 'graph'} />
                    <span className="mobile-bottom-nav__sheet-item-label">Grafo</span>
                  </AppLink>

                  <AppLink
                    to={{
                      kind: 'templates',
                      communityId: selectedCommunityId,
                      categoryId: null,
                      templateId: null,
                    }}
                    onNavigate={handleSheetNavigate}
                    className={
                      activeView === 'templates'
                        ? 'mobile-bottom-nav__sheet-item mobile-bottom-nav__sheet-item--active gov-touch-target'
                        : 'mobile-bottom-nav__sheet-item gov-touch-target'
                    }
                    aria-current={activeView === 'templates' ? 'page' : undefined}
                  >
                    <MaterialIcon name="edit_note" filled={activeView === 'templates'} />
                    <span className="mobile-bottom-nav__sheet-item-label">Modelos</span>
                  </AppLink>
                </>
              )}

              <AppLink
                to={{ kind: 'profile' }}
                onNavigate={handleSheetNavigate}
                className={
                  activeView === 'profile'
                    ? 'mobile-bottom-nav__sheet-item mobile-bottom-nav__sheet-item--active gov-touch-target'
                    : 'mobile-bottom-nav__sheet-item gov-touch-target'
                }
                aria-current={activeView === 'profile' ? 'page' : undefined}
              >
                <MaterialIcon name="person" filled={activeView === 'profile'} />
                <span className="mobile-bottom-nav__sheet-item-label">Meu Perfil</span>
                {identityName && (
                  <span className="mobile-bottom-nav__sheet-item-meta">{identityName}</span>
                )}
              </AppLink>

              <AppLink
                to={{ kind: 'storage' }}
                onNavigate={handleSheetNavigate}
                className={
                  activeView === 'storage'
                    ? 'mobile-bottom-nav__sheet-item mobile-bottom-nav__sheet-item--active gov-touch-target'
                    : 'mobile-bottom-nav__sheet-item gov-touch-target'
                }
                aria-current={activeView === 'storage' ? 'page' : undefined}
              >
                <MaterialIcon name="dataset" filled={activeView === 'storage'} />
                <span className="mobile-bottom-nav__sheet-item-label">Dados Locais</span>
              </AppLink>

              {onOpenNotifications && (
                <button
                  type="button"
                  className="mobile-bottom-nav__sheet-item gov-touch-target"
                  onClick={() => {
                    setExploreOpen(false);
                    onOpenNotifications();
                  }}
                >
                  <MaterialIcon
                    name={notificationsEnabled ? 'notifications_active' : 'notifications'}
                  />
                  <span className="mobile-bottom-nav__sheet-item-label">Notificações</span>
                  <span className="mobile-bottom-nav__sheet-item-meta">
                    {notificationsEnabled ? 'Ativas' : 'Desativadas'}
                  </span>
                </button>
              )}

              {hasCommunity && selectedCommunityId && onOpenSettings && (
                <button
                  type="button"
                  className="mobile-bottom-nav__sheet-item gov-touch-target"
                  onClick={() => {
                    setExploreOpen(false);
                    onOpenSettings();
                  }}
                >
                  <MaterialIcon name="tune" />
                  <span className="mobile-bottom-nav__sheet-item-label">Configurações</span>
                  {syncState && (
                    <span className="mobile-bottom-nav__sheet-item-meta inline-flex items-center gap-1.5">
                      <span
                        className={
                          syncState === 'live'
                            ? 'h-2 w-2 rounded-full bg-consensus'
                            : syncState === 'syncing'
                              ? 'h-2 w-2 rounded-full bg-primary'
                              : 'h-2 w-2 rounded-full bg-outline-variant'
                        }
                        aria-hidden="true"
                      />
                      <span>
                        {syncState === 'live'
                          ? 'Conectado'
                          : syncState === 'syncing'
                            ? 'Sincronizando'
                            : 'Offline'}
                      </span>
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      <nav className="mobile-bottom-nav" aria-label="Navegação móvel">
        <AppLink
          to={homeRoute}
          onNavigate={handleSheetNavigate}
          className={
            isHomeActive
              ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active gov-touch-target'
              : 'mobile-bottom-nav__item gov-touch-target'
          }
          aria-label="Início"
          title="Início"
          aria-current={isHomeActive ? 'page' : undefined}
        >
          <span className="mobile-bottom-nav__icon-wrap">
            <span
              className={
                isHomeActive
                  ? 'material-symbols-rounded material-symbols-rounded--filled'
                  : 'material-symbols-rounded'
              }
              aria-hidden="true"
            >
              home
            </span>
            {pendingSupportCount > 0 && (
              <span
                className="mobile-bottom-nav__badge gov-tabular"
                aria-label={`${pendingSupportCount} assunto(s) aguardando seu pick`}
              >
                {pendingSupportCount > 99 ? '99+' : pendingSupportCount}
              </span>
            )}
          </span>
        </AppLink>

        <AppLink
          to={filesRoute}
          onNavigate={handleSheetNavigate}
          className={
            isFilesActive
              ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active gov-touch-target'
              : 'mobile-bottom-nav__item gov-touch-target'
          }
          aria-label="Arquivos"
          title="Arquivos"
          aria-current={isFilesActive ? 'page' : undefined}
        >
          <MaterialIcon name="folder_open" filled={isFilesActive} />
        </AppLink>

        {showInvestmentsTab && (
          <AppLink
            to={investmentsRoute}
            onNavigate={handleSheetNavigate}
            className={
              isInvestmentsActive
                ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active gov-touch-target'
                : 'mobile-bottom-nav__item gov-touch-target'
            }
            aria-label="Investimentos"
            title="Investimentos"
            aria-current={isInvestmentsActive ? 'page' : undefined}
          >
            <span className="mobile-bottom-nav__icon-wrap">
              <MaterialIcon name="account_balance_wallet" filled={isInvestmentsActive} />
              {pendingInvestmentCount > 0 && (
                <span
                  className="mobile-bottom-nav__badge gov-tabular"
                  aria-label={`${pendingInvestmentCount} registro(s) de investimento pendente(s)`}
                >
                  {pendingInvestmentCount > 99 ? '99+' : pendingInvestmentCount}
                </span>
              )}
            </span>
          </AppLink>
        )}

        <AppLink
          to={membersRoute}
          onNavigate={handleSheetNavigate}
          className={
            isMembersActive
              ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active gov-touch-target'
              : 'mobile-bottom-nav__item gov-touch-target'
          }
          aria-label="Membros"
          title="Membros"
          aria-current={isMembersActive ? 'page' : undefined}
        >
          <MaterialIcon name="groups" filled={isMembersActive} />
        </AppLink>

        <AppLink
          to={governanceRoute}
          onNavigate={handleSheetNavigate}
          className={
            isGovernanceActive
              ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active gov-touch-target'
              : 'mobile-bottom-nav__item gov-touch-target'
          }
          aria-label="Governança"
          title="Governança"
          aria-current={isGovernanceActive ? 'page' : undefined}
        >
          <span className="mobile-bottom-nav__icon-wrap">
            <MaterialIcon name="gavel" filled={isGovernanceActive} />
            {pendingGovernanceCount > 0 && (
              <span
                className="mobile-bottom-nav__badge gov-tabular"
                aria-label={`${pendingGovernanceCount} alteração(ões) de regra pendente(s)`}
              >
                {pendingGovernanceCount > 99 ? '99+' : pendingGovernanceCount}
              </span>
            )}
          </span>
        </AppLink>

        <button
          type="button"
          className={
            isExploreActive || exploreOpen
              ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active gov-touch-target'
              : 'mobile-bottom-nav__item gov-touch-target'
          }
          aria-label="Mais"
          title="Mais"
          aria-haspopup="dialog"
          aria-expanded={exploreOpen}
          onClick={() => setExploreOpen((prev) => !prev)}
        >
          <span
            className={
              isExploreActive || exploreOpen
                ? 'material-symbols-rounded material-symbols-rounded--filled'
                : 'material-symbols-rounded'
            }
            aria-hidden="true"
          >
            more_horiz
          </span>
        </button>
      </nav>
    </>
  );
}
