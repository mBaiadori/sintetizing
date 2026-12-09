import { InvitePolicy, type InvitePolicyValue } from '@sintetizing/wire';
import { type FormEvent, useState } from 'react';
import { MaterialIcon } from '../components/MaterialIcon.js';
import { Badge, Button, Dialog, Field, Input, Textarea } from '../components/ui/index.js';
import { BOT_ARCHETYPE_META, COMMUNITY_PLAYGROUND_DEFAULTS } from './bot-presets.js';
import type { BotActionToast, CreatePlaygroundCommunityInput, PlaygroundBot } from './types.js';

export interface PlaygroundSetupDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly hasCommunity: boolean;
  readonly bots: readonly PlaygroundBot[];
  readonly activePersonaPubHex: string | null;
  readonly intervalMs: number;
  readonly history: readonly BotActionToast[];
  readonly lastInviteCode: string | null;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onCreateCommunity: (
    input: CreatePlaygroundCommunityInput,
    options?: { readonly humanName?: string; readonly startAutoPlay?: boolean },
  ) => Promise<void>;
  readonly onAssumePersona: (pubHex: string | null) => void;
  readonly onStepBot: (botId: string) => void;
  readonly onToggleBotEnabled: (botId: string) => void;
  readonly onInviteExtraBot: () => Promise<void>;
  readonly onGenerateInviteForUser: () => Promise<void>;
  readonly onChangeIntervalMs: (ms: number) => void;
  readonly onWipePlayground: () => Promise<void>;
  readonly onCopyText: (text: string) => void;
}

export function PlaygroundSetupDialog({
  open,
  onOpenChange,
  hasCommunity,
  bots,
  activePersonaPubHex,
  intervalMs,
  history,
  lastInviteCode,
  busy,
  error,
  onCreateCommunity,
  onAssumePersona,
  onStepBot,
  onToggleBotEnabled,
  onInviteExtraBot,
  onGenerateInviteForUser,
  onChangeIntervalMs,
  onWipePlayground,
  onCopyText,
}: PlaygroundSetupDialogProps) {
  const [tab, setTab] = useState<'create' | 'bots' | 'log'>(hasCommunity ? 'bots' : 'create');
  const [humanName, setHumanName] = useState('Você (Treino)');
  const [title, setTitle] = useState(COMMUNITY_PLAYGROUND_DEFAULTS.title);
  const [body, setBody] = useState(COMMUNITY_PLAYGROUND_DEFAULTS.body);
  const [quorumPct, setQuorumPct] = useState(COMMUNITY_PLAYGROUND_DEFAULTS.quorumPct);
  const [invitePolicy, setInvitePolicy] = useState<InvitePolicyValue>(
    InvitePolicy.ANY_ACTIVE_MEMBER,
  );
  const [botCount, setBotCount] = useState(5);
  const [includeStarterContent, setIncludeStarterContent] = useState(true);
  const [startAutoPlay, setStartAutoPlay] = useState(true);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const handleSubmitCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3) {
      return;
    }
    await onCreateCommunity(
      {
        title: title.trim(),
        body: body.trim(),
        quorumPct,
        inactivityDays: COMMUNITY_PLAYGROUND_DEFAULTS.inactivityDays,
        invitePolicy,
        botCount,
        includeStarterContent,
      },
      { humanName: humanName.trim() || 'Você (Treino)', startAutoPlay },
    );
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setConfirmWipe(false);
        onOpenChange(next);
      }}
      title="Playground Isolado (Comunidade + Bots)"
      description="Tudo aqui roda em um banco local separado (sintetize-playground-v1), sem tocar nas suas comunidades reais nem enviar dados à rede."
      className="max-w-[640px]"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2 border-b border-outline-variant/60 pb-2.5">
          <Button
            size="sm"
            variant={tab === 'bots' ? 'primary' : 'outlined'}
            disabled={!hasCommunity}
            onClick={() => setTab('bots')}
          >
            <MaterialIcon name="science" className="text-[16px]" />
            <span>Bots ({bots.length})</span>
          </Button>
          <Button
            size="sm"
            variant={tab === 'create' ? 'primary' : 'outlined'}
            onClick={() => setTab('create')}
          >
            <MaterialIcon name="add_circle" className="text-[16px]" />
            <span>{hasCommunity ? 'Nova Comunidade Sandbox' : 'Criar Comunidade'}</span>
          </Button>
          <Button
            size="sm"
            variant={tab === 'log' ? 'primary' : 'outlined'}
            disabled={!hasCommunity}
            onClick={() => setTab('log')}
          >
            <MaterialIcon name="history" className="text-[16px]" />
            <span>Histórico ({history.length})</span>
          </Button>
        </div>

        {error && (
          <div className="banner banner--error" role="alert">
            <MaterialIcon name="error" />
            <span>{error}</span>
          </div>
        )}

        {tab === 'create' && (
          <form onSubmit={handleSubmitCreate} className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Seu nome no treino" htmlFor="pg-human-name">
                <Input
                  id="pg-human-name"
                  value={humanName}
                  onChange={(e) => setHumanName(e.target.value)}
                  required
                />
              </Field>
              <Field label="Nome da comunidade sandbox" htmlFor="pg-comm-title">
                <Input
                  id="pg-comm-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  minLength={3}
                  required
                />
              </Field>
            </div>

            <Field label="Descrição / Estatuto inicial" htmlFor="pg-comm-body">
              <Textarea
                id="pg-comm-body"
                rows={2}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Quórum (%)" htmlFor="pg-quorum">
                <Input
                  id="pg-quorum"
                  type="number"
                  min={1}
                  max={100}
                  value={quorumPct}
                  onChange={(e) =>
                    setQuorumPct(Math.max(1, Math.min(100, Number(e.target.value) || 51)))
                  }
                />
              </Field>

              <Field label="Quantidade de bots" htmlFor="pg-bot-count">
                <Input
                  id="pg-bot-count"
                  type="number"
                  min={1}
                  max={6}
                  value={botCount}
                  onChange={(e) =>
                    setBotCount(Math.max(1, Math.min(6, Number(e.target.value) || 4)))
                  }
                />
              </Field>

              <Field label="Política de convites" htmlFor="pg-invite-policy">
                <select
                  id="pg-invite-policy"
                  className="select"
                  value={invitePolicy}
                  onChange={(e) => setInvitePolicy(Number(e.target.value) as InvitePolicyValue)}
                >
                  <option value={InvitePolicy.ANY_ACTIVE_MEMBER}>Qualquer membro ativo</option>
                  <option value={InvitePolicy.FOUNDER_ONLY}>Somente fundador</option>
                </select>
              </Field>
            </div>

            <div className="flex flex-col gap-2 rounded-lg border border-outline-variant/60 bg-surface-subtle p-3 text-sm">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeStarterContent}
                  onChange={(e) => setIncludeStarterContent(e.target.checked)}
                />
                <span>Criar 2 categorias e 2 assuntos iniciais com propostas para explorar já</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={startAutoPlay}
                  onChange={(e) => setStartAutoPlay(e.target.checked)}
                />
                <span>
                  Iniciar bots automaticamente após criar (você pode pausar a qualquer hora)
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button type="submit" variant="primary" disabled={busy}>
                <MaterialIcon name="add_circle" className="text-[17px]" />
                <span>{busy ? 'Preparando...' : 'Criar Comunidade Playground'}</span>
              </Button>
            </div>
          </form>
        )}

        {tab === 'bots' && hasCommunity && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-outline-variant/60 bg-surface-subtle p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-on-surface">Ritmo automático:</span>
                {[
                  { ms: 2500, label: 'Rápido (2.5s)' },
                  { ms: 4500, label: 'Normal (4.5s)' },
                  { ms: 8000, label: 'Lento (8s)' },
                ].map((opt) => (
                  <button
                    key={opt.ms}
                    type="button"
                    className={
                      intervalMs === opt.ms
                        ? 'rounded-md bg-gov-primary px-2 py-1 font-semibold text-white'
                        : 'rounded-md border border-outline-variant bg-surface-paper px-2 py-1 text-on-surface-variant'
                    }
                    onClick={() => onChangeIntervalMs(opt.ms)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outlined"
                  disabled={busy}
                  onClick={() => void onInviteExtraBot()}
                >
                  <MaterialIcon name="person_add" className="text-[16px]" />
                  <span>+1 bot entra por convite</span>
                </Button>
                <Button
                  size="sm"
                  variant="outlined"
                  disabled={busy}
                  onClick={() => void onGenerateInviteForUser()}
                >
                  <MaterialIcon name="verified_user" className="text-[16px]" />
                  <span>Bot gera convite (testar endosso)</span>
                </Button>
              </div>
            </div>

            {lastInviteCode && (
              <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">Código de convite gerado pelo bot:</span>
                  <Button size="sm" variant="outlined" onClick={() => onCopyText(lastInviteCode)}>
                    <MaterialIcon name="content_copy" className="text-[14px]" />
                    <span>Copiar</span>
                  </Button>
                </div>
                <code className="break-all rounded bg-white/80 p-1.5 text-[11px]">
                  {lastInviteCode}
                </code>
              </div>
            )}

            <div className="flex flex-col gap-2">
              {bots.map((bot) => {
                const meta = BOT_ARCHETYPE_META[bot.archetype];
                const isAssumed = activePersonaPubHex === bot.identity.publicKeyHex;
                return (
                  <div
                    key={bot.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-outline-variant/70 bg-surface-paper p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <MaterialIcon name={meta.icon} className="text-[18px] text-gov-primary" />
                        <span className="text-sm font-semibold text-on-surface">
                          {bot.identity.displayName}
                        </span>
                        <Badge variant="neutral">{bot.roleLabel}</Badge>
                        {isAssumed && <Badge variant="primary">Assumido</Badge>}
                      </div>
                      <p className="mt-0.5 text-xs text-on-surface-variant">{bot.bio}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="mr-1 flex cursor-pointer items-center gap-1 text-xs text-on-surface-variant">
                        <input
                          type="checkbox"
                          checked={bot.enabled}
                          onChange={() => onToggleBotEnabled(bot.id)}
                        />
                        <span>Auto</span>
                      </label>

                      <Button
                        size="sm"
                        variant="outlined"
                        disabled={busy}
                        onClick={() => onStepBot(bot.id)}
                        title="Fazer este bot executar uma ação agora"
                      >
                        <MaterialIcon name="send" className="text-[15px]" />
                        <span>Agir</span>
                      </Button>

                      <Button
                        size="sm"
                        variant={isAssumed ? 'primary' : 'outlined'}
                        onClick={() => {
                          onAssumePersona(isAssumed ? null : bot.identity.publicKeyHex);
                          onOpenChange(false);
                        }}
                      >
                        <MaterialIcon name="published_with_changes" className="text-[15px]" />
                        <span>{isAssumed ? 'Voltar p/ Você' : 'Assumir'}</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'log' && (
          <div className="flex flex-col gap-2">
            {history.length === 0 ? (
              <p className="py-6 text-center text-sm text-on-surface-variant">
                Nenhuma ação executada pelos bots ainda. Clique em &ldquo;+1 ação&rdquo; ou ligue os
                bots na barra superior.
              </p>
            ) : (
              history.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-outline-variant/60 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-on-surface">{item.title}</div>
                    <div className="mt-0.5 text-on-surface-variant">{item.detail}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="outlined"
                    onClick={() => {
                      onAssumePersona(item.botPubHex);
                      onOpenChange(false);
                    }}
                  >
                    <span>Assumir</span>
                  </Button>
                </div>
              ))
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/60 pt-3">
          {!confirmWipe ? (
            <Button
              size="sm"
              variant="outlined"
              disabled={busy}
              onClick={() => setConfirmWipe(true)}
            >
              <MaterialIcon name="delete_forever" className="text-[16px]" />
              <span>Apagar dados do Playground</span>
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-red-700">
                Apagar comunidade sandbox e bots? (Não afeta o app real)
              </span>
              <Button
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={async () => {
                  await onWipePlayground();
                  setConfirmWipe(false);
                  onOpenChange(false);
                }}
              >
                <span>Confirmar exclusão</span>
              </Button>
              <Button size="sm" variant="outlined" onClick={() => setConfirmWipe(false)}>
                <span>Cancelar</span>
              </Button>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
