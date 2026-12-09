import {
  type AlertCategoryToggles,
  type MemberNotificationPreferences,
  type NotificationFrequency,
  type ProposalsAlertScope,
  resolveCommunityPushPrefs,
} from '@sintetizing/domain';
import type { UsePushNotificationsResult } from '../hooks/usePushNotifications.js';
import { MaterialIcon } from './MaterialIcon.js';
import { Badge, Button, Dialog } from './ui/index.js';

export interface NotificationsModalProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly communityId: string | null;
  readonly communityTitle: string | null;
  readonly push: UsePushNotificationsResult;
}

const FREQUENCY_OPTIONS: readonly {
  readonly value: NotificationFrequency;
  readonly label: string;
  readonly hint: string;
}[] = [
  { value: 'immediate', label: 'Imediato (urgentes)', hint: 'Alertas críticos em tempo real' },
  { value: 'daily', label: 'Resumo diário', hint: 'Um compilado por dia' },
  { value: 'weekly', label: 'Resumo semanal', hint: 'Um compilado por semana' },
  { value: 'muted', label: 'Silenciar comunidade', hint: 'Sem alertas push desta comunidade' },
];

const PROPOSAL_SCOPE_OPTIONS: readonly {
  readonly value: ProposalsAlertScope;
  readonly label: string;
}[] = [
  { value: 'followed', label: 'Só assuntos que apoio' },
  { value: 'all', label: 'Todos os assuntos' },
  { value: 'none', label: 'Não avisar' },
];

function formatHourOption(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function NotificationsModal({
  open,
  onOpenChange,
  communityId,
  communityTitle,
  push,
}: NotificationsModalProps) {
  const effective = communityId
    ? resolveCommunityPushPrefs(push.prefs, communityId)
    : {
        frequency: push.prefs.defaultFrequency,
        categories: push.prefs.defaultCategories,
        quietHours: push.prefs.quietHours,
        mutedUntilMs: null,
      };

  const updateCommunityPrefs = (
    updater: (current: { frequency: NotificationFrequency; categories: AlertCategoryToggles }) => {
      frequency?: NotificationFrequency;
      categories?: Partial<AlertCategoryToggles>;
    },
  ) => {
    const patch = updater({
      frequency: effective.frequency,
      categories: effective.categories,
    });
    if (!communityId) {
      const next: MemberNotificationPreferences = {
        ...push.prefs,
        defaultFrequency: patch.frequency ?? push.prefs.defaultFrequency,
        defaultCategories: patch.categories
          ? { ...push.prefs.defaultCategories, ...patch.categories }
          : push.prefs.defaultCategories,
      };
      void push.updatePreferences(next);
      return;
    }

    const existingOverride = push.prefs.byCommunity[communityId];
    const nextOverride = {
      ...existingOverride,
      ...(patch.frequency !== undefined ? { frequency: patch.frequency } : {}),
      ...(patch.categories !== undefined
        ? {
            categories: {
              ...existingOverride?.categories,
              ...patch.categories,
            },
          }
        : {}),
    };

    void push.updatePreferences({
      ...push.prefs,
      byCommunity: {
        ...push.prefs.byCommunity,
        [communityId]: nextOverride,
      },
    });
  };

  const statusBadge = !push.isSupported
    ? { variant: 'neutral' as const, label: 'Indisponível neste navegador' }
    : push.isSubscribed
      ? { variant: 'consensus' as const, label: 'Ativas neste aparelho' }
      : push.permission === 'denied'
        ? { variant: 'danger' as const, label: 'Bloqueadas no navegador' }
        : { variant: 'warning' as const, label: 'Desativadas neste aparelho' };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Notificações"
      description={
        communityTitle ? `Preferências para: ${communityTitle}` : 'Preferências de alerta da conta'
      }
      closeLabel="Fechar notificações"
    >
      <div className="flex flex-col gap-4">
        {/* Status e ativação do aparelho */}
        <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-border-subtle bg-surface-container/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MaterialIcon
                name={push.isSubscribed ? 'notifications_active' : 'notifications_off'}
                className="text-[20px] text-primary"
              />
              <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
            </div>
            {(push.isSubscribed || push.permission === 'granted') && communityId && (
              <Button
                variant="outlined"
                size="sm"
                disabled={push.busy}
                onClick={() => void push.sendTestNotification()}
              >
                <MaterialIcon name="send" className="text-[16px]" />
                <span>Testar envio</span>
              </Button>
            )}
          </div>

          {push.isIosNeedsInstall && (
            <p className="m-0 text-xs text-on-surface-variant">
              No iPhone/iPad, toque em Compartilhar e escolha{' '}
              <strong>Adicionar à Tela de Início</strong> para liberar notificações push.
            </p>
          )}

          {push.error && <p className="m-0 text-xs font-medium text-removal">{push.error}</p>}

          <div className="flex flex-wrap items-center gap-2">
            {push.isSubscribed ? (
              <Button
                variant="outlined"
                size="sm"
                disabled={push.busy}
                onClick={() => void push.disableOnDevice()}
              >
                <MaterialIcon name="notifications_off" className="text-[17px]" />
                <span>Desativar neste aparelho</span>
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={push.busy || !push.isSupported || push.isIosNeedsInstall || !communityId}
                onClick={() => void push.enableOnDevice()}
              >
                <MaterialIcon name="notifications_active" className="text-[17px]" />
                <span>Ativar neste aparelho</span>
              </Button>
            )}
          </div>
        </div>

        {/* Frequência */}
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-on-surface">Frequência de entrega</span>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {FREQUENCY_OPTIONS.map((opt) => {
              const selected = effective.frequency === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={push.busy}
                  onClick={() => updateCommunityPrefs(() => ({ frequency: opt.value }))}
                  className={
                    selected
                      ? 'flex flex-col items-start rounded-[var(--radius-sm)] border border-primary bg-primary-container/40 px-3 py-2 text-left transition-colors'
                      : 'flex flex-col items-start rounded-[var(--radius-sm)] border border-border-subtle bg-surface-paper px-3 py-2 text-left transition-colors hover:bg-surface-container/60'
                  }
                >
                  <span className="text-xs font-semibold text-on-surface">{opt.label}</span>
                  <span className="text-[11px] text-on-surface-variant">{opt.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Categorias importantes */}
        <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
          <span className="text-sm font-medium text-on-surface">O que deve alertar</span>

          <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm text-on-surface">
            <span>Prazos encerrando (24h e 2h antes)</span>
            <input
              type="checkbox"
              checked={effective.categories.deadlines}
              onChange={(e) =>
                updateCommunityPrefs(() => ({ categories: { deadlines: e.target.checked } }))
              }
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm text-on-surface">
            <span>Mudanças de regras e governança</span>
            <input
              type="checkbox"
              checked={effective.categories.governanceRules}
              onChange={(e) =>
                updateCommunityPrefs(() => ({
                  categories: { governanceRules: e.target.checked },
                }))
              }
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm text-on-surface">
            <span>Decisões e comprovações de execução</span>
            <input
              type="checkbox"
              checked={effective.categories.executionProofs}
              onChange={(e) =>
                updateCommunityPrefs(() => ({
                  categories: { executionProofs: e.target.checked },
                }))
              }
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm text-on-surface">
            <span>Investimentos e aprovações (.invt)</span>
            <input
              type="checkbox"
              checked={effective.categories.investments}
              onChange={(e) =>
                updateCommunityPrefs(() => ({ categories: { investments: e.target.checked } }))
              }
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm text-on-surface">
            <span>Novos assuntos abertos</span>
            <input
              type="checkbox"
              checked={effective.categories.newSubjects}
              onChange={(e) =>
                updateCommunityPrefs(() => ({ categories: { newSubjects: e.target.checked } }))
              }
            />
          </label>

          <div className="flex items-center justify-between gap-3 py-1">
            <label htmlFor="push-proposals-scope" className="text-sm text-on-surface">
              Novas propostas e sínteses
            </label>
            <select
              id="push-proposals-scope"
              value={effective.categories.proposalsScope}
              onChange={(e) => {
                const val = e.target.value as ProposalsAlertScope;
                updateCommunityPrefs(() => ({ categories: { proposalsScope: val } }));
              }}
              className="rounded-[var(--radius-sm)] border border-outline-variant bg-surface-paper px-2 py-1 text-xs text-on-surface"
            >
              {PROPOSAL_SCOPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm text-on-surface">
            <span>Mensagens de debate (Chat)</span>
            <input
              type="checkbox"
              checked={effective.categories.chatDigest}
              onChange={(e) =>
                updateCommunityPrefs(() => ({ categories: { chatDigest: e.target.checked } }))
              }
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm text-on-surface">
            <span>Entrada e saída de membros</span>
            <input
              type="checkbox"
              checked={effective.categories.membershipChanges}
              onChange={(e) =>
                updateCommunityPrefs(() => ({
                  categories: { membershipChanges: e.target.checked },
                }))
              }
            />
          </label>
        </div>

        {/* Horário silencioso */}
        <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
          <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium text-on-surface">
            <span>Horário silencioso (global)</span>
            <input
              type="checkbox"
              checked={push.prefs.quietHours.enabled}
              onChange={(e) =>
                void push.updatePreferences({
                  ...push.prefs,
                  quietHours: { ...push.prefs.quietHours, enabled: e.target.checked },
                })
              }
            />
          </label>

          {push.prefs.quietHours.enabled && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
              <span>De</span>
              <select
                aria-label="Hora de início do silêncio"
                value={push.prefs.quietHours.startHour}
                onChange={(e) =>
                  void push.updatePreferences({
                    ...push.prefs,
                    quietHours: {
                      ...push.prefs.quietHours,
                      startHour: Number(e.target.value),
                    },
                  })
                }
                className="rounded-[var(--radius-sm)] border border-outline-variant bg-surface-paper px-2 py-1 text-xs text-on-surface"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {formatHourOption(h)}
                  </option>
                ))}
              </select>
              <span>até</span>
              <select
                aria-label="Hora de término do silêncio"
                value={push.prefs.quietHours.endHour}
                onChange={(e) =>
                  void push.updatePreferences({
                    ...push.prefs,
                    quietHours: {
                      ...push.prefs.quietHours,
                      endHour: Number(e.target.value),
                    },
                  })
                }
                className="rounded-[var(--radius-sm)] border border-outline-variant bg-surface-paper px-2 py-1 text-xs text-on-surface"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {formatHourOption(h)}
                  </option>
                ))}
              </select>
              <span className="text-[11px]">({push.prefs.quietHours.timezone})</span>
            </div>
          )}
        </div>

        <p className="m-0 text-[11px] text-on-surface-variant">
          Suas preferências são criptografadas com sua identidade e sincronizadas pela rede para
          outros dispositivos.
        </p>
      </div>
    </Dialog>
  );
}
