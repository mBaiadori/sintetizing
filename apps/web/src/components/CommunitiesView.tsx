import { extractInviteCodesFromText, mergeInviteCodes } from '@sintetizing/network';
import { InvitePolicy, InvitePolicyValue } from '@sintetizing/wire';
import { FormEvent, useState } from 'react';
import type { CreateCommunityInput } from '../hooks/useExplorer.js';
import { getInitialDefaultRelays } from '../hooks/useExplorer.js';
import { HIDE_TEST_TOOLS, SEED_VALIDATION_INFO, SHOW_SEED_TOOLS } from '../utils/env.js';
import { MaterialIcon } from './MaterialIcon.js';
import { Field, Input } from './ui/index.js';

export type CommunitiesTab = 'overview' | 'members' | 'relays' | 'add';

export interface CommunitiesViewProps {
  readonly busy: boolean;
  readonly seedProgress: string | null;
  readonly onCreateCommunity: (input: CreateCommunityInput) => Promise<void>;
  readonly onJoinWithInvite: (inviteCodes: string | readonly string[]) => Promise<void>;
  readonly onSeedDataset: () => Promise<void>;
  readonly onEnterPlayground?: (() => void) | undefined;
}

export function CommunitiesView({
  busy,
  seedProgress,
  onCreateCommunity,
  onJoinWithInvite,
  onSeedDataset,
  onEnterPlayground,
}: CommunitiesViewProps) {
  const [addMode, setAddMode] = useState<'create' | 'join'>('create');
  const [createAdvancedOpen, setCreateAdvancedOpen] = useState(false);
  const [seedToolsOpen, setSeedToolsOpen] = useState(false);

  const [newCommTitle, setNewCommTitle] = useState('');
  const [newCommBody, setNewCommBody] = useState('');
  const [newCommQuorum, setNewCommQuorum] = useState(51);
  const [newCommInactivity, setNewCommInactivity] = useState(30);
  const [newCommPolicy, setNewCommPolicy] = useState<InvitePolicyValue>(
    InvitePolicy.ANY_ACTIVE_MEMBER,
  );
  const [newCommEndorsements, setNewCommEndorsements] = useState(1);
  const [newCommBootstrapMax, setNewCommBootstrapMax] = useState(10);
  const [newCommInvtEnabled, setNewCommInvtEnabled] = useState(false);
  const [newCommInvtQuorum, setNewCommInvtQuorum] = useState('');
  const [newCommMediaUrl, setNewCommMediaUrl] = useState('');
  const [newCommMediaOrphanDays, setNewCommMediaOrphanDays] = useState(15);

  const [inviteInputs, setInviteInputs] = useState<string[]>(['']);

  const parseOptionalQuorum = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      return null;
    }
    return parsed;
  };

  const handleCreateCommunity = async (e: FormEvent) => {
    e.preventDefault();
    if (newCommTitle.trim().length < 5) {
      return;
    }
    await onCreateCommunity({
      title: newCommTitle,
      body: newCommBody,
      quorumPct: newCommQuorum,
      inactivityDays: newCommInactivity,
      invitePolicy: newCommPolicy,
      ...(newCommPolicy !== InvitePolicy.FOUNDER_ONLY
        ? {
            inviteEndorsements: newCommEndorsements,
            bootstrapMaxMembers: newCommBootstrapMax,
          }
        : {}),
      invtEnabled: newCommInvtEnabled,
      invtQuorumPct: newCommInvtEnabled ? parseOptionalQuorum(newCommInvtQuorum) : null,
      mediaServerUrl: newCommMediaUrl.trim() || null,
      mediaOrphanDays: newCommMediaOrphanDays,
      relays: getInitialDefaultRelays(),
    });
    setNewCommTitle('');
    setNewCommBody('');
    setNewCommEndorsements(1);
    setNewCommBootstrapMax(10);
    setNewCommInvtEnabled(false);
    setNewCommInvtQuorum('');
    setNewCommMediaUrl('');
    setNewCommMediaOrphanDays(15);
  };

  const handleJoinInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (inviteInputs.every((v) => !v.trim())) {
      return;
    }
    await onJoinWithInvite(inviteInputs);
    setInviteInputs(['']);
  };

  const invitePreview:
    | { valid: true; communityId: string; endorsementCount: number }
    | { valid: false; error: string }
    | null = (() => {
    const hasAnyInput = inviteInputs.some((v) => v.trim().length > 0);
    if (!hasAnyInput) {
      return null;
    }
    try {
      const extracted = inviteInputs.flatMap((v) => extractInviteCodesFromText(v));
      const fallback = inviteInputs.map((v) => v.trim()).filter(Boolean);
      const parsed = mergeInviteCodes(extracted.length > 0 ? extracted : fallback);
      return {
        valid: true,
        communityId: parsed.communityId,
        endorsementCount: parsed.endorsements?.length ?? 0,
      };
    } catch (err: unknown) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Código de convite inválido.',
      };
    }
  })();

  return (
    <div className="add-server-wrap">
      <section className="card add-server-card">
        <div className="card__header">
          <p className="md-body-medium">
            Crie um espaço coletivo novo ou participe usando um convite assinado.
          </p>
        </div>

        <div className="segmented-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={addMode === 'create'}
            className={
              addMode === 'create' ? 'segmented-tab segmented-tab--active' : 'segmented-tab'
            }
            onClick={() => setAddMode('create')}
          >
            <MaterialIcon name="add" />
            <span>Criar comunidade</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={addMode === 'join'}
            className={addMode === 'join' ? 'segmented-tab segmented-tab--active' : 'segmented-tab'}
            onClick={() => setAddMode('join')}
          >
            <MaterialIcon name="person_add" />
            <span>Entrar com convite</span>
          </button>
        </div>

        {addMode === 'create' ? (
          <form onSubmit={(e) => void handleCreateCommunity(e)}>
            <div className="field">
              <label htmlFor="comm-title">Nome da comunidade (mín. 5 caracteres)</label>
              <input
                id="comm-title"
                className="input"
                minLength={5}
                required
                value={newCommTitle}
                onChange={(e) => setNewCommTitle(e.target.value)}
                placeholder="Ex.: Bairro Centro"
              />
            </div>
            <div className="field">
              <label htmlFor="comm-body">Estatuto / Descrição</label>
              <textarea
                id="comm-body"
                className="textarea"
                value={newCommBody}
                onChange={(e) => setNewCommBody(e.target.value)}
                placeholder="Regras iniciais e propósito"
              />
            </div>
            <div className="row-2">
              <div className="field">
                <label htmlFor="comm-quorum">Quórum (%)</label>
                <input
                  id="comm-quorum"
                  className="input"
                  type="number"
                  min={1}
                  max={100}
                  value={newCommQuorum}
                  onChange={(e) => setNewCommQuorum(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label htmlFor="comm-inactivity">Inatividade (dias)</label>
                <input
                  id="comm-inactivity"
                  className="input"
                  type="number"
                  min={1}
                  max={3650}
                  value={newCommInactivity}
                  onChange={(e) => setNewCommInactivity(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="comm-policy">Quem pode convidar</label>
              <select
                id="comm-policy"
                className="select"
                value={newCommPolicy}
                onChange={(e) => setNewCommPolicy(Number(e.target.value) as InvitePolicyValue)}
              >
                <option value={InvitePolicy.ANY_ACTIVE_MEMBER}>Qualquer membro ativo</option>
                <option value={InvitePolicy.FOUNDER_ONLY}>Somente fundador</option>
              </select>
            </div>
            {newCommPolicy !== InvitePolicy.FOUNDER_ONLY && (
              <div className="row-2">
                <div className="field">
                  <label htmlFor="comm-endorsements">
                    Endossos por convite (padrão 1 · 0 = livre)
                  </label>
                  <input
                    id="comm-endorsements"
                    className="input"
                    type="number"
                    min={0}
                    value={newCommEndorsements}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      setNewCommEndorsements(Number.isNaN(parsed) ? 0 : Math.max(0, parsed));
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="comm-bootstrap-max">
                    Fase inicial livre até (membros ativos)
                  </label>
                  <input
                    id="comm-bootstrap-max"
                    className="input"
                    type="number"
                    min={1}
                    max={100}
                    value={newCommBootstrapMax}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      setNewCommBootstrapMax(
                        Number.isNaN(parsed) ? 10 : Math.min(100, Math.max(1, parsed)),
                      );
                    }}
                  />
                </div>
              </div>
            )}
            <details
              className="progressive-details mb-3.5"
              onToggle={(e) => setCreateAdvancedOpen(e.currentTarget.open)}
            >
              <summary>
                <span className="btn-row">
                  <MaterialIcon name="tune" />
                  <span>Configurações avançadas</span>
                </span>
                <MaterialIcon name={createAdvancedOpen ? 'expand_less' : 'expand_more'} />
              </summary>
              <div className="progressive-details__body">
                <div className="row-2">
                  <div className="field">
                    <label htmlFor="comm-media-url">Mídia (servidor opcional)</label>
                    <input
                      id="comm-media-url"
                      className="input"
                      type="url"
                      placeholder="Padrão da plataforma"
                      value={newCommMediaUrl}
                      onChange={(e) => setNewCommMediaUrl(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="comm-media-days">Retenção de arquivos (dias)</label>
                    <input
                      id="comm-media-days"
                      className="input"
                      type="number"
                      min={1}
                      max={365}
                      value={newCommMediaOrphanDays}
                      onChange={(e) => setNewCommMediaOrphanDays(Number(e.target.value))}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="comm-invt-enabled"
                    className="flex cursor-pointer items-center gap-2 font-medium text-on-surface"
                  >
                    <input
                      id="comm-invt-enabled"
                      type="checkbox"
                      checked={newCommInvtEnabled}
                      onChange={(e) => setNewCommInvtEnabled(e.target.checked)}
                    />
                    <span>Habilitar registro opcional de investimentos</span>
                  </label>
                  <span className="md-label-medium mt-1 block">
                    Permite registrar aportes e resgates em unidades inteiras validados por quórum.
                    Defina no estatuto acima o significado da unidade e regras de saída/sucessão.
                  </span>
                  {newCommInvtEnabled && (
                    <Field
                      label={`Quórum específico para investimentos (%, opcional — padrão: ${newCommQuorum}%)`}
                      htmlFor="comm-invt-quorum"
                      className="mt-2.5"
                    >
                      <Input
                        id="comm-invt-quorum"
                        type="number"
                        min={1}
                        max={100}
                        placeholder={`Padrão (${newCommQuorum}%)`}
                        value={newCommInvtQuorum}
                        onChange={(e) => setNewCommInvtQuorum(e.target.value)}
                      />
                    </Field>
                  )}
                </div>
              </div>
            </details>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              <MaterialIcon name="send" />
              <span>Criar comunidade</span>
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleJoinInvite(e)}>
            <div className="flex flex-col gap-2.5">
              {inviteInputs.map((val, idx) => (
                <div key={idx} className="field m-0">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor={`invite-code-${idx}`}>
                      {idx === 0 ? 'Código de convite' : `Código endossado #${idx + 1} (opcional)`}
                    </label>
                    {idx > 0 && (
                      <button
                        type="button"
                        className="icon-btn icon-btn--xs"
                        onClick={() => setInviteInputs((prev) => prev.filter((_, i) => i !== idx))}
                        title="Remover código"
                        aria-label={`Remover código ${idx + 1}`}
                      >
                        <MaterialIcon name="close" />
                      </button>
                    )}
                  </div>
                  <textarea
                    id={`invite-code-${idx}`}
                    className="textarea mono"
                    required={idx === 0}
                    value={val}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setInviteInputs((prev) =>
                        prev.map((item, i) => (i === idx ? nextVal : item)),
                      );
                    }}
                    placeholder={
                      idx === 0
                        ? 'Cole aqui o código de convite recebido (ou vários códigos separados por linha)'
                        : 'Cole outro código endossado do mesmo convite para somar assinaturas'
                    }
                  />
                </div>
              ))}
              <div>
                <button
                  type="button"
                  className="btn btn--xs btn--outlined"
                  onClick={() => setInviteInputs((prev) => [...prev, ''])}
                >
                  <MaterialIcon name="add" />
                  <span>Adicionar outro código endossado</span>
                </button>
              </div>
            </div>

            {invitePreview && (
              <div
                className={
                  invitePreview.valid ? 'banner banner--info my-3.5' : 'banner banner--error my-3.5'
                }
                role="status"
              >
                <MaterialIcon name={invitePreview.valid ? 'verified_user' : 'warning'} />
                <span>
                  {invitePreview.valid
                    ? invitePreview.endorsementCount > 0
                      ? `Comunidade "${invitePreview.communityId}" · Padrinho + ${invitePreview.endorsementCount} endosso(s) verificado(s).`
                      : `Comunidade "${invitePreview.communityId}" · 1 assinatura (Padrinho). Se a comunidade exigir endossos, adicione ou cole o código endossado.`
                    : invitePreview.error}
                </span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn--primary mt-3"
              disabled={busy || (invitePreview !== null && !invitePreview.valid)}
            >
              <MaterialIcon name="person_add" />
              <span>Entrar na comunidade</span>
            </button>
          </form>
        )}
      </section>

      {(SHOW_SEED_TOOLS || (!HIDE_TEST_TOOLS && onEnterPlayground)) && (
        <details
          className="progressive-details"
          onToggle={(e) => setSeedToolsOpen(e.currentTarget.open)}
        >
          <summary>
            <span className="btn-row">
              <MaterialIcon name="science" />
              <span>
                {SHOW_SEED_TOOLS ? 'Ferramentas de teste / Seed' : 'Ferramentas de teste'}
              </span>
            </span>
            <MaterialIcon name={seedToolsOpen ? 'expand_less' : 'expand_more'} />
          </summary>
          <div className="progressive-details__body">
            {SHOW_SEED_TOOLS && (
              <>
                <p className="md-body-medium">{SEED_VALIDATION_INFO.description}</p>
                {seedProgress && <p className="md-body-medium">{seedProgress}</p>}
              </>
            )}
            <div className="btn-row">
              {SHOW_SEED_TOOLS && (
                <button
                  type="button"
                  className="btn btn--tonal"
                  disabled={busy}
                  onClick={() => void onSeedDataset()}
                >
                  <MaterialIcon name="dataset" />
                  <span>
                    {busy && seedProgress
                      ? 'Gerando seed...'
                      : `Gerar ${SEED_VALIDATION_INFO.label}`}
                  </span>
                </button>
              )}
              {onEnterPlayground && (
                <button
                  type="button"
                  className="btn btn--outlined"
                  disabled={busy}
                  onClick={onEnterPlayground}
                >
                  <MaterialIcon name="science" />
                  <span>Abrir Playground com Bots</span>
                </button>
              )}
            </div>
          </div>
        </details>
      )}
    </div>
  );
}
