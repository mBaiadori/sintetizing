import { MaterialIcon } from '../components/MaterialIcon.js';
import { GENERAL_CATEGORY_ID } from '../utils/format.js';
import type { AppRoute } from '../utils/router.js';
import { BOT_ARCHETYPE_META } from './bot-presets.js';
import type { BotActionToast } from './types.js';

export interface ActionToastStackProps {
  readonly toasts: readonly BotActionToast[];
  readonly activePersonaPubHex: string | null;
  readonly onDismiss: (toastId: string) => void;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onAssumeBot: (pubHex: string) => void;
  readonly onPauseHover: (hovered: boolean) => void;
  readonly onCopyInvite?: ((code: string) => void) | undefined;
}

function buildToastTargetRoute(toast: BotActionToast): AppRoute {
  if (toast.kind === 'invite' || toast.kind === 'endorse') {
    return {
      kind: 'members',
      communityId: toast.communityId,
      ...(toast.inviteCode ? { drawer: 'invites' as const } : {}),
    };
  }
  if (toast.subjectScope) {
    return {
      kind: 'workspace',
      communityId: toast.communityId,
      categoryId: toast.categoryId ?? GENERAL_CATEGORY_ID,
      subjectScope: toast.subjectScope,
      proposalId: toast.proposalId ?? null,
      newSubject: false,
    };
  }
  return { kind: 'feed', communityId: toast.communityId };
}

export function ActionToastStack({
  toasts,
  activePersonaPubHex,
  onDismiss,
  onNavigate,
  onAssumeBot,
  onPauseHover,
  onCopyInvite,
}: ActionToastStackProps) {
  if (toasts.length === 0) {
    return null;
  }

  return (
    <aside
      className="pg-toast-stack"
      aria-label="Ações recentes dos bots"
      onMouseEnter={() => onPauseHover(true)}
      onMouseLeave={() => onPauseHover(false)}
    >
      {toasts.map((toast) => {
        const meta = BOT_ARCHETYPE_META[toast.archetype];
        const isCurrentBot = activePersonaPubHex === toast.botPubHex;
        return (
          <div key={toast.id} className={`pg-toast pg-toast--${toast.kind}`} role="status">
            <div className="pg-toast__header">
              <div className="pg-toast__title-row">
                <MaterialIcon name={meta.icon} className="pg-toast__icon" />
                <span className="pg-toast__title">{toast.title}</span>
              </div>
              <button
                type="button"
                className="pg-toast__close"
                onClick={() => onDismiss(toast.id)}
                aria-label="Fechar notificação de bot"
                title="Fechar"
              >
                <MaterialIcon name="close" className="text-[16px]" />
              </button>
            </div>

            <p className="pg-toast__detail m-0">{toast.detail}</p>

            <div className="pg-toast__actions">
              <button
                type="button"
                className="pg-toast__action-btn"
                onClick={() => onNavigate(buildToastTargetRoute(toast))}
              >
                <MaterialIcon name="open_in_new" className="text-[14px]" />
                <span>Ver</span>
              </button>

              {!isCurrentBot && (
                <button
                  type="button"
                  className="pg-toast__action-btn"
                  onClick={() => onAssumeBot(toast.botPubHex)}
                  title={`Passar a agir como ${toast.botName}`}
                >
                  <MaterialIcon name="published_with_changes" className="text-[14px]" />
                  <span>Assumir {toast.botName.split(' ')[0]}</span>
                </button>
              )}

              {toast.inviteCode && onCopyInvite && (
                <button
                  type="button"
                  className="pg-toast__action-btn"
                  onClick={() => onCopyInvite(toast.inviteCode!)}
                >
                  <MaterialIcon name="content_copy" className="text-[14px]" />
                  <span>Copiar convite</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
    </aside>
  );
}
