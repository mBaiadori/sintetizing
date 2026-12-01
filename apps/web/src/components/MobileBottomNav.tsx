import { useEffect, useState } from 'react';
import type { AppRoute } from '../utils/router.js';
import { AppLink } from './AppLink.js';
import { MaterialIcon } from './MaterialIcon.js';
import type { AppViewMode } from './NavigationRail.js';

export interface MobileBottomNavProps {
  readonly activeView: AppViewMode;
  readonly hasCommunity: boolean;
  readonly selectedCommunityId: string | null;
  readonly pendingSupportCount: number;
  readonly invtEnabled: boolean;
  readonly pendingInvestmentCount: number;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onOpenDrawer: () => void;
}

const EXPLORE_VIEWS: ReadonlySet<AppViewMode> = new Set<AppViewMode>([
  'graph',
  'templates',
  'investments',
  'profile',
  'storage',
]);

export function MobileBottomNav({
  activeView,
  hasCommunity,
  selectedCommunityId,
  pendingSupportCount,
  invtEnabled,
  pendingInvestmentCount,
  onNavigate,
  onOpenDrawer,
}: MobileBottomNavProps) {
  const [exploreOpen, setExploreOpen] = useState(false);
  const [pillOpen, setPillOpen] = useState(false);

  useEffect(() => {
    setExploreOpen(false);
    setPillOpen(false);
  }, [activeView, selectedCommunityId]);

  useEffect(() => {
    if (!exploreOpen && !pillOpen) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExploreOpen(false);
        setPillOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [exploreOpen, pillOpen]);

  const homeRoute: AppRoute =
    hasCommunity && selectedCommunityId
      ? { kind: 'feed', communityId: selectedCommunityId }
      : { kind: 'add-community' };

  const filesRoute: AppRoute =
    hasCommunity && selectedCommunityId
      ? { kind: 'files', communityId: selectedCommunityId }
      : { kind: 'add-community' };
  const governanceRoute: AppRoute =
    hasCommunity && selectedCommunityId
      ? { kind: 'community-settings', communityId: selectedCommunityId }
      : { kind: 'add-community' };

  const isHomeActive = activeView === 'feed';
  const isWorkspaceActive = activeView === 'workspace';
  const isFilesActive = activeView === 'files';
  const isGovernanceActive = activeView === 'communities';
  const isExploreActive = EXPLORE_VIEWS.has(activeView);
  const useFloatingPill = isHomeActive;

  const handleSheetNavigate = (route: AppRoute) => {
    setExploreOpen(false);
    setPillOpen(false);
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
            aria-label="Explorar seções"
          >
            <div className="composer-card__header" style={{ marginBottom: 4 }}>
              <span className="md-title-medium">Explorar</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setExploreOpen(false)}
                aria-label="Fechar menu Explorar"
              >
                <MaterialIcon name="close" />
              </button>
            </div>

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
                      ? 'sidebar-feed-btn sidebar-feed-btn--active'
                      : 'sidebar-feed-btn'
                  }
                  aria-current={activeView === 'graph' ? 'page' : undefined}
                >
                  <MaterialIcon name="hub" filled={activeView === 'graph'} />
                  <span className="tree-channel__title">Grafo</span>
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
                      ? 'sidebar-feed-btn sidebar-feed-btn--active'
                      : 'sidebar-feed-btn'
                  }
                  aria-current={activeView === 'templates' ? 'page' : undefined}
                >
                  <MaterialIcon name="edit_note" filled={activeView === 'templates'} />
                  <span className="tree-channel__title">Modelos</span>
                </AppLink>

                {(invtEnabled || activeView === 'investments') && (
                  <AppLink
                    to={{ kind: 'investments', communityId: selectedCommunityId }}
                    onNavigate={handleSheetNavigate}
                    className={
                      activeView === 'investments'
                        ? 'sidebar-feed-btn sidebar-feed-btn--active'
                        : 'sidebar-feed-btn'
                    }
                    aria-current={activeView === 'investments' ? 'page' : undefined}
                  >
                    <MaterialIcon
                      name="account_balance_wallet"
                      filled={activeView === 'investments'}
                    />
                    <span className="tree-channel__title">Investimentos</span>
                    {pendingInvestmentCount > 0 && (
                      <span className="tree-badge gov-tabular">{pendingInvestmentCount}</span>
                    )}
                  </AppLink>
                )}
              </>
            )}

            <AppLink
              to={{ kind: 'profile' }}
              onNavigate={handleSheetNavigate}
              className={
                activeView === 'profile'
                  ? 'sidebar-feed-btn sidebar-feed-btn--active'
                  : 'sidebar-feed-btn'
              }
              aria-current={activeView === 'profile' ? 'page' : undefined}
            >
              <MaterialIcon name="person" filled={activeView === 'profile'} />
              <span className="tree-channel__title">Meu Perfil</span>
            </AppLink>

            <AppLink
              to={{ kind: 'storage' }}
              onNavigate={handleSheetNavigate}
              className={
                activeView === 'storage'
                  ? 'sidebar-feed-btn sidebar-feed-btn--active'
                  : 'sidebar-feed-btn'
              }
              aria-current={activeView === 'storage' ? 'page' : undefined}
            >
              <MaterialIcon name="dataset" filled={activeView === 'storage'} />
              <span className="tree-channel__title">Dados Locais</span>
            </AppLink>

            <AppLink
              to={{ kind: 'add-community' }}
              onNavigate={handleSheetNavigate}
              className="sidebar-feed-btn"
            >
              <MaterialIcon name="add_circle" />
              <span className="tree-channel__title">Adicionar Comunidade</span>
            </AppLink>
          </div>
        </>
      )}

      {useFloatingPill ? (
        <div className="mobile-nav-pill-wrap">
          {pillOpen && (
            <div
              className="mobile-nav-pill__backdrop"
              onClick={() => setPillOpen(false)}
              aria-hidden="true"
            />
          )}
          <nav
            className={pillOpen ? 'mobile-nav-pill mobile-nav-pill--open' : 'mobile-nav-pill'}
            aria-label="Navegação rápida"
          >
            <div className="mobile-nav-pill__items" aria-hidden={!pillOpen}>
              {!isHomeActive && (
                <AppLink
                  to={homeRoute}
                  onNavigate={handleSheetNavigate}
                  className="mobile-nav-pill__item"
                  aria-label="Home"
                  title="Home"
                  tabIndex={pillOpen ? 0 : -1}
                >
                  <MaterialIcon name="dynamic_feed" />
                </AppLink>
              )}

              <AppLink
                to={filesRoute}
                onNavigate={handleSheetNavigate}
                className="mobile-nav-pill__item"
                aria-label="Arquivos"
                title="Arquivos"
                tabIndex={pillOpen ? 0 : -1}
              >
                <MaterialIcon name="folder_open" />
              </AppLink>

              <button
                type="button"
                className={
                  isWorkspaceActive
                    ? 'mobile-nav-pill__item mobile-nav-pill__item--active'
                    : 'mobile-nav-pill__item'
                }
                aria-label={isWorkspaceActive ? 'Categorias e assuntos' : 'Assuntos'}
                title={isWorkspaceActive ? 'Categorias e assuntos' : 'Assuntos'}
                tabIndex={pillOpen ? 0 : -1}
                onClick={() => {
                  setPillOpen(false);
                  onOpenDrawer();
                }}
              >
                <MaterialIcon name="forum" filled={isWorkspaceActive} />
              </button>

              <AppLink
                to={governanceRoute}
                onNavigate={handleSheetNavigate}
                className="mobile-nav-pill__item"
                aria-label="Governança"
                title="Governança"
                tabIndex={pillOpen ? 0 : -1}
              >
                <MaterialIcon name="gavel" />
              </AppLink>

              <button
                type="button"
                className="mobile-nav-pill__item"
                aria-label="Explorar"
                title="Explorar"
                tabIndex={pillOpen ? 0 : -1}
                onClick={() => {
                  setPillOpen(false);
                  setExploreOpen(true);
                }}
              >
                <span className="material-symbols-rounded" aria-hidden="true">
                  apps
                </span>
              </button>
            </div>

            <button
              type="button"
              className="mobile-nav-pill__toggle"
              aria-expanded={pillOpen}
              aria-label={pillOpen ? 'Fechar menu' : 'Abrir menu de navegação'}
              title={pillOpen ? 'Fechar menu' : 'Menu'}
              onClick={() => setPillOpen((prev) => !prev)}
            >
              <MaterialIcon name={pillOpen ? 'close' : 'menu'} />
              {!pillOpen && pendingSupportCount > 0 && (
                <span className="mobile-bottom-nav__badge gov-tabular">
                  {pendingSupportCount > 99 ? '99+' : pendingSupportCount}
                </span>
              )}
            </button>
          </nav>
        </div>
      ) : (
        <nav className="mobile-bottom-nav" aria-label="Navegação móvel">
          <AppLink
            to={homeRoute}
            onNavigate={handleSheetNavigate}
            className={
              isHomeActive
                ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active'
                : 'mobile-bottom-nav__item'
            }
            aria-label="Home"
            title="Home"
            aria-current={isHomeActive ? 'page' : undefined}
          >
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              <MaterialIcon name="dynamic_feed" filled={isHomeActive} />
              {pendingSupportCount > 0 && (
                <span
                  className="mobile-bottom-nav__badge gov-tabular"
                  aria-label={`${pendingSupportCount} assunto(s) aguardando apoio`}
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
                ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active'
                : 'mobile-bottom-nav__item'
            }
            aria-label="Arquivos"
            title="Arquivos"
            aria-current={isFilesActive ? 'page' : undefined}
          >
            <MaterialIcon name="folder_open" filled={isFilesActive} />
          </AppLink>

          <button
            type="button"
            className={
              isWorkspaceActive
                ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active'
                : 'mobile-bottom-nav__item'
            }
            aria-label="Assuntos"
            title="Assuntos"
            onClick={() => {
              setExploreOpen(false);
              onOpenDrawer();
            }}
            aria-current={isWorkspaceActive ? 'page' : undefined}
          >
            <MaterialIcon name="forum" filled={isWorkspaceActive} />
          </button>

          <AppLink
            to={governanceRoute}
            onNavigate={handleSheetNavigate}
            className={
              isGovernanceActive
                ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active'
                : 'mobile-bottom-nav__item'
            }
            aria-label="Governança"
            title="Governança"
            aria-current={isGovernanceActive ? 'page' : undefined}
          >
            <MaterialIcon name="gavel" filled={isGovernanceActive} />
          </AppLink>

          <button
            type="button"
            className={
              isExploreActive || exploreOpen
                ? 'mobile-bottom-nav__item mobile-bottom-nav__item--active'
                : 'mobile-bottom-nav__item'
            }
            aria-label="Explorar"
            title="Explorar"
            aria-haspopup="dialog"
            aria-expanded={exploreOpen}
            onClick={() => setExploreOpen((prev) => !prev)}
          >
            <span
              className={
                isExploreActive
                  ? 'material-symbols-rounded material-symbols-rounded--filled'
                  : 'material-symbols-rounded'
              }
              aria-hidden="true"
            >
              apps
            </span>
          </button>
        </nav>
      )}
    </>
  );
}
