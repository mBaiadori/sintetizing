import type { CommunityRecord } from '@sintetizing/storage';
import { useEffect, useState } from 'react';
import { cn } from '../utils/cn.js';
import { getInitials } from '../utils/format.js';
import type { AppRoute } from '../utils/router.js';
import { AppLink } from './AppLink.js';
import { MaterialIcon } from './MaterialIcon.js';
import { Button, Dialog } from './ui/index.js';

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
 * sheet/modal acessível para alternar entre comunidades ou entrar/criar uma nova.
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
        className={cn('community-switcher-btn gov-touch-target', className)}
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

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Comunidades"
        closeLabel="Fechar seletor de comunidade"
        className="md:max-w-[440px]"
      >
        <div className="flex flex-col gap-3">
          <ul className="m-0 flex max-h-[55dvh] list-none flex-col overflow-y-auto p-0">
            {communities.length === 0 ? (
              <li className="p-4 text-sm text-on-surface-variant">
                Nenhuma comunidade salva neste dispositivo.
              </li>
            ) : (
              communities.map((comm) => {
                const isActive = comm.communityId === selectedCommunityId && !isAddingCommunity;
                return (
                  <li key={comm.communityId}>
                    <button
                      type="button"
                      className={cn(
                        'gov-touch-target flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-sm)] px-3 py-2.5 text-left text-[0.9375rem] transition-colors',
                        isActive
                          ? 'bg-surface-container font-semibold text-primary'
                          : 'bg-transparent font-normal text-on-surface hover:bg-surface-container',
                      )}
                      aria-current={isActive ? 'true' : undefined}
                      onClick={() => handleSelectCommunity(comm.communityId)}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-container text-xs font-semibold text-on-primary-container"
                          aria-hidden="true"
                        >
                          {getInitials(comm.title)}
                        </span>
                        <span className="truncate">{comm.title}</span>
                      </span>
                      {isActive && <MaterialIcon name="check_circle" filled />}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          <div className="border-t border-border-subtle pt-3">
            {onAddCommunity ? (
              <Button
                variant="primary"
                className="gov-touch-target w-full"
                onClick={handleAddCommunity}
              >
                <MaterialIcon name="add" />
                <span>Entrar ou criar comunidade</span>
              </Button>
            ) : (
              <AppLink
                to={{ kind: 'add-community' }}
                onNavigate={handleAddRoute}
                className="btn btn--primary gov-touch-target w-full"
              >
                <MaterialIcon name="add" />
                <span>Entrar ou criar comunidade</span>
              </AppLink>
            )}
          </div>
        </div>
      </Dialog>
    </>
  );
}
