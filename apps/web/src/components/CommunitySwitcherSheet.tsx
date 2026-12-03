import type { CommunityRecord } from '@sintetizing/storage';
import { useEffect, useState } from 'react';
import { getInitials } from '../utils/format.js';
import type { AppRoute } from '../utils/router.js';
import { AppLink } from './AppLink.js';
import { MaterialIcon } from './MaterialIcon.js';

export interface CommunitySwitcherSheetProps {
  readonly communities: readonly CommunityRecord[];
  readonly selectedCommunityId: string | null;
  readonly selectedCommunityTitle: string | null;
  readonly isAddingCommunity?: boolean | undefined;
  readonly onSelectCommunity?: ((communityId: string) => void) | undefined;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onAddCommunity?: (() => void) | undefined;
  readonly className?: string | undefined;
}

/**
 * Seletor compacto de comunidade estilo Slack: botão de cabeçalho que abre um
 * sheet para alternar entre comunidades ou entrar/criar uma nova.
 */
export function CommunitySwitcherSheet({
  communities,
  selectedCommunityId,
  selectedCommunityTitle,
  isAddingCommunity = false,
  onSelectCommunity,
  onNavigate,
  onAddCommunity,
  className,
}: CommunitySwitcherSheetProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [selectedCommunityId, isAddingCommunity]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const triggerLabel =
    selectedCommunityTitle && selectedCommunityTitle.trim().length > 0
      ? selectedCommunityTitle
      : communities.length > 0
        ? 'Selecionar comunidade'
        : 'Sintetize';

  const handleSelectCommunity = (communityId: string) => {
    setOpen(false);
    if (onSelectCommunity) {
      onSelectCommunity(communityId);
    } else {
      onNavigate({ kind: 'feed', communityId });
    }
  };

  const handleAddCommunity = () => {
    setOpen(false);
    onAddCommunity?.();
  };

  const handleAddRoute = (route: AppRoute) => {
    setOpen(false);
    onNavigate(route);
  };

  return (
    <>
      <button
        type="button"
        className={
          className
            ? `community-switcher-btn gov-touch-target ${className}`
            : 'community-switcher-btn gov-touch-target'
        }
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Trocar comunidade: ${triggerLabel}`}
        title={triggerLabel}
      >
        <span className="community-switcher-btn__name">{triggerLabel}</span>
        <span className="community-switcher-btn__chevron" aria-hidden="true">
          <MaterialIcon name="expand_more" />
        </span>
      </button>

      {open && (
        <div
          className="community-switcher-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setOpen(false);
            }
          }}
        >
          <div
            className="community-switcher-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="community-switcher-heading"
          >
            <div className="community-switcher-sheet__header">
              <h2 id="community-switcher-heading" className="community-switcher-sheet__title">
                Comunidades
              </h2>
              <button
                type="button"
                className="icon-btn gov-touch-target"
                onClick={() => setOpen(false)}
                aria-label="Fechar seletor de comunidade"
              >
                <MaterialIcon name="close" />
              </button>
            </div>

            <ul className="community-switcher-sheet__list">
              {communities.length === 0 ? (
                <li style={{ padding: '16px', color: 'var(--md-sys-color-on-surface-variant)' }}>
                  Nenhuma comunidade salva neste dispositivo.
                </li>
              ) : (
                communities.map((comm) => {
                  const isActive = comm.communityId === selectedCommunityId && !isAddingCommunity;
                  return (
                    <li key={comm.communityId}>
                      <button
                        type="button"
                        className={
                          isActive
                            ? 'community-switcher-item community-switcher-item--active gov-touch-target'
                            : 'community-switcher-item gov-touch-target'
                        }
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => handleSelectCommunity(comm.communityId)}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 10,
                            minWidth: 0,
                            flex: 1,
                          }}
                        >
                          <span className="sidebar-user__avatar" aria-hidden="true">
                            {getInitials(comm.title)}
                          </span>
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {comm.title}
                          </span>
                        </span>
                        {isActive && <MaterialIcon name="check_circle" filled />}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>

            <div className="community-switcher-sheet__footer">
              {onAddCommunity ? (
                <button
                  type="button"
                  className="btn btn--primary gov-touch-target"
                  style={{ width: '100%' }}
                  onClick={handleAddCommunity}
                >
                  <MaterialIcon name="add" />
                  <span>Entrar ou criar comunidade</span>
                </button>
              ) : (
                <AppLink
                  to={{ kind: 'add-community' }}
                  onNavigate={handleAddRoute}
                  className="btn btn--primary gov-touch-target"
                  style={{ width: '100%' }}
                >
                  <MaterialIcon name="add" />
                  <span>Entrar ou criar comunidade</span>
                </AppLink>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
