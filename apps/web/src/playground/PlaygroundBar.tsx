import { MaterialIcon } from '../components/MaterialIcon.js';
import type { PlaygroundBot } from './types.js';

export interface PlaygroundBarProps {
  readonly humanDisplayName: string;
  readonly bots: readonly PlaygroundBot[];
  readonly activePersonaPubHex: string | null;
  readonly isImpersonatingBot: boolean;
  readonly hasCommunity: boolean;
  readonly autoPlay: boolean;
  readonly busy: boolean;
  readonly onChangePersona: (pubHex: string | null) => void;
  readonly onToggleAutoPlay: () => void;
  readonly onStepOnce: () => void;
  readonly onOpenSetup: () => void;
  readonly onExitPlayground: () => void;
}

export function PlaygroundBar({
  humanDisplayName,
  bots,
  activePersonaPubHex,
  isImpersonatingBot,
  hasCommunity,
  autoPlay,
  busy,
  onChangePersona,
  onToggleAutoPlay,
  onStepOnce,
  onOpenSetup,
  onExitPlayground,
}: PlaygroundBarProps) {
  return (
    <div className="pg-bar" role="region" aria-label="Controles do Playground">
      <div className="pg-bar__group">
        <span
          className={isImpersonatingBot ? 'pg-badge pg-badge--impersonating' : 'pg-badge'}
          title="Banco local isolado (sintetize-playground-v1) — não envia nada para relays reais"
        >
          <MaterialIcon name="science" className="text-[14px]" />
          <span>{isImpersonatingBot ? 'Atuando como Bot' : 'Sandbox · Playground'}</span>
        </span>

        {bots.length > 0 && (
          <label className="flex items-center gap-1.5 text-xs text-slate-200">
            <span className="hidden sm:inline">Atuar como:</span>
            <select
              className="pg-persona-select"
              aria-label="Selecionar conta para atuar no Playground"
              value={activePersonaPubHex ?? '__human__'}
              onChange={(e) => {
                const val = e.target.value;
                onChangePersona(val === '__human__' ? null : val);
              }}
            >
              <option value="__human__">👤 {humanDisplayName} (Você)</option>
              {bots.map((bot) => (
                <option key={bot.id} value={bot.identity.publicKeyHex}>
                  🤖 {bot.identity.displayName} ({bot.roleLabel})
                </option>
              ))}
            </select>
          </label>
        )}

        {isImpersonatingBot && (
          <button
            type="button"
            className="pg-btn"
            onClick={() => onChangePersona(null)}
            title="Voltar para a sua conta de treino"
          >
            <MaterialIcon name="person" />
            <span>Voltar para Você</span>
          </button>
        )}
      </div>

      <div className="pg-bar__group">
        {hasCommunity && bots.length > 0 && (
          <>
            <button
              type="button"
              className={autoPlay ? 'pg-btn pg-btn--active' : 'pg-btn'}
              onClick={onToggleAutoPlay}
              title={autoPlay ? 'Pausar ações automáticas' : 'Ativar bots automáticos'}
            >
              <MaterialIcon name={autoPlay ? 'sync' : 'schedule'} />
              <span>{autoPlay ? 'Bots ativos' : 'Ligar bots'}</span>
            </button>

            <button
              type="button"
              className="pg-btn"
              disabled={busy}
              onClick={onStepOnce}
              title="Executar 1 ação de bot agora"
            >
              <MaterialIcon name="send" />
              <span>+1 ação</span>
            </button>
          </>
        )}

        <button type="button" className="pg-btn" onClick={onOpenSetup}>
          <MaterialIcon name="tune" />
          <span>Bots & Comunidade</span>
        </button>

        <button
          type="button"
          className="pg-btn pg-btn--danger"
          onClick={onExitPlayground}
          title="Voltar para suas comunidades reais (o sandbox fica salvo até você apagar)"
        >
          <MaterialIcon name="logout" />
          <span>Sair do Playground</span>
        </button>
      </div>
    </div>
  );
}
