import type { CommunityProjection } from '@sintetizing/domain';
import { decodeInviteCode, DEFAULT_PUBLIC_NOSTR_RELAYS } from '@sintetizing/network';
import type { CommunityRecord } from '@sintetizing/storage';
import { InvitePolicy, InvitePolicyValue } from '@sintetizing/wire';
import { FormEvent, useEffect, useState } from 'react';
import type { CreateCommunityInput, ProposeConfigVersionInput } from '../hooks/useExplorer.js';
import { getInitialDefaultRelays } from '../hooks/useExplorer.js';
import type { SeedScale } from '../utils/seed-generator.js';
import { formatDateMs, getInitials, shortHex } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';

export type CommunitiesTab = 'overview' | 'members' | 'relays' | 'add';

export interface CommunitiesViewProps {
  readonly myPubHex: string;
  readonly selectedCommunity: CommunityRecord | null;
  readonly projection: CommunityProjection | null;
  readonly generatedInviteCode: string | null;
  readonly activeTab: CommunitiesTab;
  readonly busy: boolean;
  readonly seedProgress: string | null;
  readonly onChangeTab: (tab: CommunitiesTab) => void;
  readonly onGoToWorkspace: () => void;
  readonly onCreateCommunity: (input: CreateCommunityInput) => Promise<void>;
  readonly onJoinWithInvite: (inviteCode: string) => Promise<void>;
  readonly onUpdateRelays: (relays: readonly string[]) => Promise<void>;
  readonly onProposeConfigVersion: (input: ProposeConfigVersionInput) => Promise<void>;
  readonly onSupportConfigVersion: (targetDocIdHex: string) => Promise<void>;
  readonly onGenerateInvite: () => Promise<void>;
  readonly onEndorseInvite: (inviteCode: string) => Promise<void>;
  readonly onLeaveCommunity: () => Promise<void>;
  readonly onSeedDataset: (scale: SeedScale) => Promise<void>;
}

export function CommunitiesView({
  myPubHex,
  selectedCommunity,
  projection,
  generatedInviteCode,
  activeTab,
  busy,
  seedProgress,
  onChangeTab,
  onGoToWorkspace,
  onCreateCommunity,
  onJoinWithInvite,
  onUpdateRelays,
  onProposeConfigVersion,
  onSupportConfigVersion,
  onGenerateInvite,
  onEndorseInvite,
  onLeaveCommunity,
  onSeedDataset,
}: CommunitiesViewProps) {
  const [addMode, setAddMode] = useState<'create' | 'join'>('create');
  const [showProposeV2Form, setShowProposeV2Form] = useState(false);
  const [createAdvancedOpen, setCreateAdvancedOpen] = useState(false);
  const [v2AdvancedOpen, setV2AdvancedOpen] = useState(false);
  const [seedToolsOpen, setSeedToolsOpen] = useState(false);

  const [newCommTitle, setNewCommTitle] = useState('');
  const [newCommBody, setNewCommBody] = useState('');
  const [newCommQuorum, setNewCommQuorum] = useState(51);
  const [newCommInactivity, setNewCommInactivity] = useState(30);
  const [newCommPolicy, setNewCommPolicy] = useState<InvitePolicyValue>(
    InvitePolicy.ANY_ACTIVE_MEMBER,
  );
  const [newCommInvtEnabled, setNewCommInvtEnabled] = useState(false);
  const [newCommInvtQuorum, setNewCommInvtQuorum] = useState('');
  const [newCommMediaUrl, setNewCommMediaUrl] = useState('');
  const [newCommMediaOrphanDays, setNewCommMediaOrphanDays] = useState(15);

  const [inviteInput, setInviteInput] = useState('');
  const [endorseInput, setEndorseInput] = useState('');
  const [relaysDraft, setRelaysDraft] = useState('');
  const [memberSearchQuery, setMemberSearchQuery] = useState('');

  const [v2Title, setV2Title] = useState('');
  const [v2Body, setV2Body] = useState('');
  const [v2Quorum, setV2Quorum] = useState(51);
  const [v2Inactivity, setV2Inactivity] = useState(30);
  const [v2Policy, setV2Policy] = useState<InvitePolicyValue>(InvitePolicy.ANY_ACTIVE_MEMBER);
  const [v2InvtEnabled, setV2InvtEnabled] = useState(false);
  const [v2InvtQuorum, setV2InvtQuorum] = useState('');
  const [v2MediaUrl, setV2MediaUrl] = useState('');
  const [v2MediaOrphanDays, setV2MediaOrphanDays] = useState(15);

  useEffect(() => {
    setRelaysDraft(selectedCommunity ? selectedCommunity.relays.join('\n') : '');
    setShowProposeV2Form(false);
    setMemberSearchQuery('');
  }, [selectedCommunity]);

  useEffect(() => {
    const active = projection?.activeConfig;
    if (active) {
      setV2Title(active.title);
      setV2Body(active.body);
      setV2Quorum(active.quorumPct);
      setV2Inactivity(active.inactivityDays);
      setV2Policy(active.invitePolicy);
      setV2InvtEnabled(active.invtEnabled);
      setV2InvtQuorum(active.invtQuorumPct !== null ? String(active.invtQuorumPct) : '');
      setV2MediaUrl(active.mediaServerUrl ?? '');
      setV2MediaOrphanDays(active.mediaOrphanDays);
    }
  }, [projection?.activeConfig?.docIdHex]);

  const activeMembersCount = projection?.activeMemberCount ?? 0;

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
      invtEnabled: newCommInvtEnabled,
      invtQuorumPct: newCommInvtEnabled ? parseOptionalQuorum(newCommInvtQuorum) : null,
      mediaServerUrl: newCommMediaUrl.trim() || null,
      mediaOrphanDays: newCommMediaOrphanDays,
      relays: getInitialDefaultRelays(),
    });
    setNewCommTitle('');
    setNewCommBody('');
    setNewCommInvtEnabled(false);
    setNewCommInvtQuorum('');
    setNewCommMediaUrl('');
    setNewCommMediaOrphanDays(15);
  };

  const handleJoinInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!inviteInput.trim()) {
      return;
    }
    await onJoinWithInvite(inviteInput);
    setInviteInput('');
  };

  const handleEndorseInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!endorseInput.trim()) {
      return;
    }
    await onEndorseInvite(endorseInput);
    setEndorseInput('');
  };

  const invitePreview:
    | { valid: true; communityId: string; hasEndorsement: boolean }
    | { valid: false; error: string }
    | null = (() => {
    if (inviteInput.trim().length === 0) {
      return null;
    }
    try {
      const parsed = decodeInviteCode(inviteInput);
      return {
        valid: true,
        communityId: parsed.communityId,
        hasEndorsement: parsed.endorsementBytes !== undefined,
      };
    } catch (err: unknown) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Código de convite inválido.',
      };
    }
  })();

  const handleSaveRelays = async (e: FormEvent) => {
    e.preventDefault();
    const list = relaysDraft
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    await onUpdateRelays(list);
  };

  const appendRelayPreset = (url: string) => {
    const existing = relaysDraft
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!existing.includes(url)) {
      setRelaysDraft([...existing, url].join('\n'));
    }
  };

  const copyText = (value: string) => {
    void navigator.clipboard?.writeText(value);
  };

  // Modo Adicionar Comunidade (estilo modal/tela "Add a Server" do Discord)
  if (activeTab === 'add' || !selectedCommunity) {
    return (
      <div className="add-server-wrap">
        <section className="card add-server-card">
          <div className="card__header">
            <p className="md-body-medium">
              Crie um espaço coletivo novo ou participe usando um convite assinado.
            </p>
            {selectedCommunity && (
              <button
                type="button"
                className="btn btn--sm btn--outlined"
                onClick={() => onChangeTab('overview')}
              >
                <MaterialIcon name="arrow_back" />
                <span>Voltar</span>
              </button>
            )}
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
              className={
                addMode === 'join' ? 'segmented-tab segmented-tab--active' : 'segmented-tab'
              }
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
              <details
                className="progressive-details"
                style={{ marginBottom: 14 }}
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
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label
                      htmlFor="comm-invt-enabled"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        cursor: 'pointer',
                        fontWeight: 500,
                      }}
                    >
                      <input
                        id="comm-invt-enabled"
                        type="checkbox"
                        checked={newCommInvtEnabled}
                        onChange={(e) => setNewCommInvtEnabled(e.target.checked)}
                      />
                      <span>Habilitar registro opcional de investimentos</span>
                    </label>
                    <span className="md-label-medium" style={{ display: 'block', marginTop: 4 }}>
                      Permite registrar aportes e resgates em unidades inteiras validados por
                      quórum. Defina no estatuto acima o significado da unidade e regras de
                      saída/sucessão.
                    </span>
                    {newCommInvtEnabled && (
                      <div className="field" style={{ marginTop: 10, marginBottom: 0 }}>
                        <label htmlFor="comm-invt-quorum">
                          Quórum específico para investimentos (%, opcional — padrão:{' '}
                          {newCommQuorum}%)
                        </label>
                        <input
                          id="comm-invt-quorum"
                          className="input"
                          type="number"
                          min={1}
                          max={100}
                          placeholder={`Padrão (${newCommQuorum}%)`}
                          value={newCommInvtQuorum}
                          onChange={(e) => setNewCommInvtQuorum(e.target.value)}
                        />
                      </div>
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
              <div className="field">
                <label htmlFor="invite-code">Código de convite</label>
                <textarea
                  id="invite-code"
                  className="textarea mono"
                  required
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="Cole aqui o código de convite recebido"
                />
              </div>

              {invitePreview && (
                <div
                  className={invitePreview.valid ? 'banner banner--info' : 'banner banner--error'}
                  role="status"
                  style={{ marginBottom: 14 }}
                >
                  <MaterialIcon name={invitePreview.valid ? 'verified_user' : 'warning'} />
                  <span>
                    {invitePreview.valid
                      ? invitePreview.hasEndorsement
                        ? `Comunidade "${invitePreview.communityId}" · 2 assinaturas verificadas (Padrinho + Endossante).`
                        : `Comunidade "${invitePreview.communityId}" · 1 assinatura (Padrinho). Se a comunidade tiver mais de 5 membros ativos, peça o endosso de outro membro.`
                      : invitePreview.error}
                  </span>
                </div>
              )}

              <button
                type="submit"
                className="btn btn--primary"
                disabled={busy || (invitePreview !== null && !invitePreview.valid)}
              >
                <MaterialIcon name="person_add" />
                <span>Entrar na comunidade</span>
              </button>
            </form>
          )}
        </section>

        <details
          className="progressive-details"
          onToggle={(e) => setSeedToolsOpen(e.currentTarget.open)}
        >
          <summary>
            <span className="btn-row">
              <MaterialIcon name="science" />
              <span>Ferramentas de teste / Seed</span>
            </span>
            <MaterialIcon name={seedToolsOpen ? 'expand_less' : 'expand_more'} />
          </summary>
          <div className="progressive-details__body">
            <p className="md-body-medium">
              Popule rapidamente 4 comunidades, 140 membros, 24 categorias, 96 assuntos e ~320
              propostas locais sem enviar dados para a rede.
            </p>
            {seedProgress && <p className="md-body-medium">{seedProgress}</p>}
            <div>
              <button
                type="button"
                className="btn btn--tonal"
                disabled={busy}
                onClick={() => void onSeedDataset('large')}
              >
                <MaterialIcon name="dataset" />
                <span>
                  {busy && seedProgress ? 'Gerando seed...' : 'Gerar Seed de Grande Porte'}
                </span>
              </button>
            </div>
          </div>
        </details>
      </div>
    );
  }

  return (
    <div className="stack">
      {/* Cabeçalho e Abas estilo Server Settings do Discord */}
      <div className="server-settings-header">
        <div
          className="discord-tabs tabs-scroll"
          role="tablist"
          aria-label="Seções da comunidade"
          style={{ minWidth: 0, maxWidth: '100%' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            className={activeTab === 'overview' ? 'discord-tab discord-tab--active' : 'discord-tab'}
            style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
            onClick={() => onChangeTab('overview')}
          >
            <MaterialIcon name="description" />
            <span>Regras e Estatuto</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'members'}
            className={activeTab === 'members' ? 'discord-tab discord-tab--active' : 'discord-tab'}
            style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
            onClick={() => onChangeTab('members')}
          >
            <MaterialIcon name="groups" />
            <span>Membros ({projection?.members.length ?? 0})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'relays'}
            className={activeTab === 'relays' ? 'discord-tab discord-tab--active' : 'discord-tab'}
            style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
            onClick={() => onChangeTab('relays')}
          >
            <MaterialIcon name="sync" />
            <span>Sincronização ({selectedCommunity.relays.length})</span>
          </button>
        </div>

        <button type="button" className="btn btn--sm btn--tonal" onClick={onGoToWorkspace}>
          <MaterialIcon name="category" />
          <span>Ir para categorias</span>
        </button>
      </div>

      {/* Aba 1: Regras e Estatuto */}
      {activeTab === 'overview' && (
        <section className="card">
          <div className="card__header">
            <div>
              <h2 className="md-title-large">Estatuto vigente</h2>
              {projection?.activeConfig && (
                <p className="md-body-medium">Versão v{projection.activeConfig.versionIndex}</p>
              )}
            </div>

            {projection?.activeConfig && (
              <button
                type="button"
                className="btn btn--sm btn--tonal"
                onClick={() => setShowProposeV2Form((prev) => !prev)}
              >
                <MaterialIcon name={showProposeV2Form ? 'close' : 'edit'} />
                <span>{showProposeV2Form ? 'Cancelar' : 'Propor alteração'}</span>
              </button>
            )}
          </div>

          {!projection?.activeConfig ? (
            <p className="md-body-medium">Sincronizando regras da comunidade...</p>
          ) : (
            <>
              <div className="kv-strip" style={{ marginBottom: 14, alignItems: 'flex-start' }}>
                <div className="kv-box">
                  <span className="md-label-medium">Quórum para mudar regras</span>
                  <strong className="md-title-medium gov-tabular">
                    {projection.activeConfig.quorumPct}% ({projection.activeConfig.requiredSupports}{' '}
                    de {activeMembersCount})
                  </strong>
                </div>
                <div className="kv-box">
                  <span className="md-label-medium">Prazo de inatividade</span>
                  <strong className="md-title-medium gov-tabular">
                    {projection.activeConfig.inactivityDays} dias
                  </strong>
                </div>
                <div className="kv-box">
                  <span className="md-label-medium">Política de convites</span>
                  <strong className="md-title-medium">
                    {projection.activeConfig.invitePolicy === InvitePolicy.FOUNDER_ONLY
                      ? 'Somente fundador'
                      : 'Qualquer membro ativo'}
                  </strong>
                </div>
                <div className="kv-box">
                  <span className="md-label-medium">Investimentos</span>
                  <strong className="md-title-medium">
                    {projection.activeConfig.invtEnabled
                      ? `Habilitado (quórum ${projection.activeConfig.invtQuorumPct ?? projection.activeConfig.quorumPct}%)`
                      : 'Desabilitado'}
                  </strong>
                </div>
                <div className="kv-box">
                  <span className="md-label-medium">Mídia &amp; Retenção de arquivos</span>
                  <strong className="md-title-medium gov-tabular">
                    {projection.activeConfig.mediaOrphanDays} dias
                    {projection.activeConfig.mediaServerUrl
                      ? ` · ${projection.activeConfig.mediaServerUrl}`
                      : ' · Padrão da plataforma'}
                  </strong>
                </div>
              </div>

              <p className="detail-body">{projection.activeConfig.body}</p>

              {showProposeV2Form && (
                <form
                  className="inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void (async () => {
                      await onProposeConfigVersion({
                        title: v2Title,
                        body: v2Body,
                        quorumPct: v2Quorum,
                        inactivityDays: v2Inactivity,
                        invitePolicy: v2Policy,
                        invtEnabled: v2InvtEnabled,
                        invtQuorumPct: v2InvtEnabled ? parseOptionalQuorum(v2InvtQuorum) : null,
                        mediaServerUrl: v2MediaUrl.trim() || null,
                        mediaOrphanDays: v2MediaOrphanDays,
                      });
                      setShowProposeV2Form(false);
                    })();
                  }}
                >
                  <div className="field">
                    <label htmlFor="v2-title">Nome da comunidade</label>
                    <input
                      id="v2-title"
                      className="input"
                      minLength={5}
                      required
                      value={v2Title}
                      onChange={(e) => setV2Title(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="v2-body">Estatuto / Motivo da alteração</label>
                    <textarea
                      id="v2-body"
                      className="textarea"
                      value={v2Body}
                      onChange={(e) => setV2Body(e.target.value)}
                    />
                  </div>
                  <div className="row-2">
                    <div className="field">
                      <label htmlFor="v2-quorum">Novo quórum (%)</label>
                      <input
                        id="v2-quorum"
                        className="input"
                        type="number"
                        min={1}
                        max={100}
                        value={v2Quorum}
                        onChange={(e) => setV2Quorum(Number(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="v2-inactivity">Nova inatividade (dias)</label>
                      <input
                        id="v2-inactivity"
                        className="input"
                        type="number"
                        min={1}
                        max={3650}
                        value={v2Inactivity}
                        onChange={(e) => setV2Inactivity(Number(e.target.value))}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="v2-policy">Política de convite</label>
                    <select
                      id="v2-policy"
                      className="select"
                      value={v2Policy}
                      onChange={(e) => setV2Policy(Number(e.target.value) as InvitePolicyValue)}
                    >
                      <option value={InvitePolicy.ANY_ACTIVE_MEMBER}>Qualquer membro ativo</option>
                      <option value={InvitePolicy.FOUNDER_ONLY}>Somente fundador</option>
                    </select>
                  </div>
                  <details
                    className="progressive-details"
                    style={{ marginBottom: 14 }}
                    onToggle={(e) => setV2AdvancedOpen(e.currentTarget.open)}
                  >
                    <summary>
                      <span className="btn-row">
                        <MaterialIcon name="tune" />
                        <span>Configurações avançadas</span>
                      </span>
                      <MaterialIcon name={v2AdvancedOpen ? 'expand_less' : 'expand_more'} />
                    </summary>
                    <div className="progressive-details__body">
                      <div className="row-2">
                        <div className="field">
                          <label htmlFor="v2-media-url">Mídia (servidor opcional)</label>
                          <input
                            id="v2-media-url"
                            className="input"
                            type="url"
                            placeholder="Padrão da plataforma"
                            value={v2MediaUrl}
                            onChange={(e) => setV2MediaUrl(e.target.value)}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="v2-media-days">Retenção de arquivos (dias)</label>
                          <input
                            id="v2-media-days"
                            className="input"
                            type="number"
                            min={1}
                            max={365}
                            value={v2MediaOrphanDays}
                            onChange={(e) => setV2MediaOrphanDays(Number(e.target.value))}
                          />
                        </div>
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label
                          htmlFor="v2-invt-enabled"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            cursor: 'pointer',
                            fontWeight: 500,
                          }}
                        >
                          <input
                            id="v2-invt-enabled"
                            type="checkbox"
                            checked={v2InvtEnabled}
                            onChange={(e) => setV2InvtEnabled(e.target.checked)}
                          />
                          <span>Habilitar registro de investimentos</span>
                        </label>
                        {v2InvtEnabled && (
                          <div className="field" style={{ marginTop: 10, marginBottom: 0 }}>
                            <label htmlFor="v2-invt-quorum">
                              Quórum específico para investimentos (%, opcional — padrão: {v2Quorum}
                              %)
                            </label>
                            <input
                              id="v2-invt-quorum"
                              className="input"
                              type="number"
                              min={1}
                              max={100}
                              placeholder={`Padrão (${v2Quorum}%)`}
                              value={v2InvtQuorum}
                              onChange={(e) => setV2InvtQuorum(e.target.value)}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </details>
                  <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>
                    <MaterialIcon name="send" />
                    <span>Publicar proposta de regra</span>
                  </button>
                </form>
              )}

              {projection.configVersions.filter((v) => v.status !== 'ACTIVE').length > 0 && (
                <div className="doc-list" style={{ marginTop: 18 }}>
                  <h3 className="md-title-medium">Versões propostas / anteriores</h3>
                  {projection.configVersions
                    .filter((v) => v.status !== 'ACTIVE')
                    .map((ver) => {
                      const supportedByMe = ver.supporterPubs.includes(myPubHex);
                      return (
                        <article
                          key={ver.docIdHex}
                          className={
                            supportedByMe ? 'proposal-row proposal-row--picked' : 'proposal-row'
                          }
                        >
                          <div className="proposal-row__top">
                            <div>
                              <div className="btn-row">
                                <span className="chip chip--cmnt">
                                  {ver.status === 'SUPERSEDED'
                                    ? `Superada (v${ver.versionIndex})`
                                    : 'Pendente de quórum'}
                                </span>
                                <strong className="md-title-medium">{ver.title}</strong>
                              </div>
                              <p className="md-body-medium" style={{ marginTop: 4 }}>
                                Quórum {ver.quorumPct}% · Inatividade {ver.inactivityDays} dias —{' '}
                                {ver.body}
                              </p>
                            </div>

                            {ver.status === 'PENDING' &&
                              (supportedByMe ? (
                                <button
                                  type="button"
                                  className="btn btn--sm btn--consensus"
                                  disabled
                                >
                                  <MaterialIcon name="check_circle" filled />
                                  <span className="gov-tabular">
                                    Apoiado ({ver.supportCount}/{ver.requiredSupports})
                                  </span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn--sm btn--primary"
                                  disabled={busy}
                                  onClick={() => void onSupportConfigVersion(ver.docIdHex)}
                                >
                                  <MaterialIcon name="how_to_vote" />
                                  <span className="gov-tabular">
                                    Apoiar ({ver.supportCount}/{ver.requiredSupports})
                                  </span>
                                </button>
                              ))}
                          </div>
                        </article>
                      );
                    })}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Aba 2: Membros & Convites */}
      {activeTab === 'members' &&
        (() => {
          const inviteRules = projection?.inviteRules;
          const myMember = projection?.members.find((m) => m.pubHex === myPubHex) ?? null;
          const isMyMemberActive = myMember?.status === 'ACTIVE';
          const isFounderOnly =
            projection?.activeConfig?.invitePolicy === InvitePolicy.FOUNDER_ONLY;
          const isFounderBlocked = Boolean(isFounderOnly && !myMember?.isFounder);
          const isInCooldown = inviteRules?.cooldownInviterPubs.includes(myPubHex) ?? false;
          const canGenerateInvite = Boolean(
            projection && isMyMemberActive && !isFounderBlocked && !isInCooldown,
          );
          const cooldownNames = (inviteRules?.cooldownInviterPubs ?? []).map(
            (hex) =>
              projection?.members.find((m) => m.pubHex === hex)?.displayName ?? shortHex(hex),
          );
          const generatedHasEndorsement = (() => {
            if (!generatedInviteCode) {
              return false;
            }
            try {
              return decodeInviteCode(generatedInviteCode).endorsementBytes !== undefined;
            } catch {
              return false;
            }
          })();

          return (
            <section className="card">
              <div className="card__header">
                <div>
                  <h2 className="md-title-large">Membros ({projection?.members.length ?? 0})</h2>
                  <p className="md-body-medium">
                    {activeMembersCount} ativo(s) contabilizado(s) para quórum
                  </p>
                </div>

                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn--sm btn--primary"
                    onClick={() => void onGenerateInvite()}
                    disabled={busy || !canGenerateInvite}
                    title={
                      isInCooldown
                        ? 'Aguardando rotação: outro membro precisa convidar antes de você.'
                        : isFounderBlocked
                          ? 'A política atual permite convites somente do fundador.'
                          : undefined
                    }
                  >
                    <MaterialIcon name="link" />
                    <span>Gerar convite</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm btn--danger"
                    onClick={() => void onLeaveCommunity()}
                    disabled={busy}
                  >
                    <MaterialIcon name="logout" />
                    <span>Sair da comunidade</span>
                  </button>
                </div>
              </div>

              {projection && inviteRules && (
                <div className="kv-strip" style={{ marginBottom: 16, alignItems: 'flex-start' }}>
                  <div className="kv-box">
                    <span className="md-label-medium">Segurança de convites</span>
                    <strong className="md-title-medium">
                      {isFounderOnly
                        ? 'Somente fundador'
                        : inviteRules.requiresEndorsement
                          ? `Dupla confirmação (acima de ${inviteRules.bootstrapMaxMembers} membros)`
                          : `Fase inicial (${activeMembersCount} de ${inviteRules.bootstrapMaxMembers} membros) · 1 assinatura`}
                    </strong>
                    {inviteRules.requiresEndorsement && (
                      <span className="md-label-medium" style={{ marginTop: 4 }}>
                        Janela de rotação: {inviteRules.rotationWindowSize} ingresso(s)
                        {cooldownNames.length > 0
                          ? ` · Em espera: ${cooldownNames.join(', ')}`
                          : ''}
                      </span>
                    )}
                  </div>

                  <div className="kv-box">
                    <span className="md-label-medium">Sua elegibilidade</span>
                    <strong className="md-title-medium">
                      {!isMyMemberActive
                        ? 'Apenas membros ativos podem convidar'
                        : isFounderBlocked
                          ? 'Restrito ao fundador'
                          : isInCooldown
                            ? 'Em espera na rotação'
                            : 'Elegível para apadrinhar'}
                    </strong>
                    <span className="md-label-medium" style={{ marginTop: 4 }}>
                      {isInCooldown
                        ? 'Aguarde outro membro convidar ou co-assine um convite abaixo.'
                        : inviteRules.requiresEndorsement
                          ? 'Após gerar, outro membro ativo deve co-assinar o código.'
                          : 'Convite pronto após 1 assinatura.'}
                    </span>
                  </div>
                </div>
              )}

              {generatedInviteCode && (
                <div className="inline-form" style={{ marginTop: 0, marginBottom: 16 }}>
                  <div className="card__header">
                    <span className="md-title-medium">
                      {generatedHasEndorsement
                        ? 'Convite endossado (2 assinaturas) pronto'
                        : inviteRules?.requiresEndorsement
                          ? 'Convite gerado (1 de 2 assinaturas) — envie para outro membro endossar'
                          : 'Convite assinado pronto'}
                    </span>
                    <button
                      type="button"
                      className="btn btn--sm btn--tonal"
                      onClick={() => copyText(generatedInviteCode)}
                    >
                      <MaterialIcon name="content_copy" />
                      <span>Copiar convite</span>
                    </button>
                  </div>
                  <p
                    className="mono"
                    style={{
                      margin: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      wordBreak: 'break-all',
                    }}
                  >
                    {generatedInviteCode}
                  </p>
                </div>
              )}

              {projection && isMyMemberActive && !isFounderOnly && (
                <form
                  className="inline-form"
                  style={{ marginTop: 0, marginBottom: 16 }}
                  onSubmit={(e) => void handleEndorseInvite(e)}
                >
                  <div className="field" style={{ marginBottom: 10 }}>
                    <label htmlFor="endorse-invite-code">Endossar convite de outro membro</label>
                    <p className="md-label-medium" style={{ marginBottom: 6 }}>
                      Quando a comunidade passa de 5 membros ativos, cole o código de convite gerado
                      pelo padrinho para co-assiná-lo.
                    </p>
                    <textarea
                      id="endorse-invite-code"
                      className="textarea mono"
                      value={endorseInput}
                      onChange={(e) => setEndorseInput(e.target.value)}
                      placeholder="Cole aqui o código de convite enviado pelo padrinho"
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn--sm btn--tonal"
                    disabled={busy || !endorseInput.trim()}
                  >
                    <MaterialIcon name="verified_user" />
                    <span>Co-assinar convite</span>
                  </button>
                </form>
              )}

              {!projection || projection.members.length === 0 ? (
                <p className="md-body-medium">Nenhum membro registrado ainda.</p>
              ) : (
                (() => {
                  const normalizedMemberQuery = memberSearchQuery.trim().toLowerCase();
                  const filteredMembers = normalizedMemberQuery
                    ? projection.members.filter((m) => {
                        const name = (m.displayName ?? 'Membro').toLowerCase();
                        return (
                          name.includes(normalizedMemberQuery) ||
                          m.pubHex.toLowerCase().includes(normalizedMemberQuery)
                        );
                      })
                    : projection.members;

                  return (
                    <>
                      <div className="feed-search" style={{ marginBottom: 12 }}>
                        <MaterialIcon name="search" />
                        <input
                          type="search"
                          className="feed-search__input"
                          value={memberSearchQuery}
                          onChange={(e) => setMemberSearchQuery(e.target.value)}
                          placeholder="Buscar membro por nome ou chave..."
                          aria-label="Buscar membro"
                        />
                        {memberSearchQuery && (
                          <button
                            type="button"
                            className="icon-btn icon-btn--xs"
                            onClick={() => setMemberSearchQuery('')}
                            aria-label="Limpar busca de membros"
                          >
                            <MaterialIcon name="close" />
                          </button>
                        )}
                      </div>

                      {filteredMembers.length === 0 ? (
                        <p className="md-body-medium">
                          Nenhum membro encontrado para &ldquo;{memberSearchQuery}&rdquo;.
                        </p>
                      ) : (
                        <div className="member-list">
                          {filteredMembers.map((m) => {
                            const inviterName = m.invitedByPubHex
                              ? (projection.members.find((x) => x.pubHex === m.invitedByPubHex)
                                  ?.displayName ?? shortHex(m.invitedByPubHex))
                              : null;
                            const endorserName = m.endorsedByPubHex
                              ? (projection.members.find((x) => x.pubHex === m.endorsedByPubHex)
                                  ?.displayName ?? shortHex(m.endorsedByPubHex))
                              : null;
                            const isMemberInCooldown =
                              inviteRules?.cooldownInviterPubs.includes(m.pubHex) ?? false;
                            const displayName = m.displayName ?? 'Membro';
                            const metaParts: string[] = [];
                            if (!m.isFounder && inviterName) {
                              metaParts.push(`Convidado por ${inviterName}`);
                            }
                            if (endorserName) {
                              metaParts.push(`Endossado por ${endorserName}`);
                            }
                            if (isMemberInCooldown) {
                              metaParts.push('Em espera na rotação');
                            }
                            metaParts.push(`Última atividade: ${formatDateMs(m.lastActivityMs)}`);

                            return (
                              <article key={m.pubHex} className="member-row">
                                <div className="member-row__left">
                                  <span className="author-avatar">
                                    {getInitials(displayName, 'M')}
                                  </span>
                                  <div className="member-row__text">
                                    <div className="btn-row">
                                      <strong className="md-title-medium">{displayName}</strong>
                                      <span
                                        className={
                                          m.status === 'ACTIVE'
                                            ? 'chip chip--memb'
                                            : m.status === 'LEFT'
                                              ? 'chip chip--left'
                                              : 'chip chip--stze'
                                        }
                                      >
                                        {m.status === 'ACTIVE'
                                          ? 'Ativo'
                                          : m.status === 'LEFT'
                                            ? 'Saiu'
                                            : 'Inativo'}
                                      </span>
                                      {m.isFounder ? (
                                        <span className="chip">Fundador</span>
                                      ) : (
                                        <span className="chip gov-tabular">
                                          {m.pickCount} apoio(s)
                                        </span>
                                      )}
                                    </div>
                                    <span className="md-label-medium">{metaParts.join(' · ')}</span>
                                  </div>
                                </div>

                                {m.isFounder && (
                                  <span className="md-label-medium gov-tabular">
                                    {m.pickCount} apoio(s)
                                  </span>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()
              )}
            </section>
          );
        })()}

      {/* Aba 3: Relays de Sincronização */}
      {activeTab === 'relays' && (
        <section className="card">
          <div className="card__header">
            <div>
              <h2 className="md-title-large">Servidores de Sincronização (Relays)</h2>
              <p className="md-body-medium">
                Os pacotes assinados são replicados automaticamente pelos relays abaixo.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveRelays(e)}>
            <div className="field">
              <label htmlFor="relays-input">1 URL por linha (ws:// ou wss://)</label>
              <textarea
                id="relays-input"
                className="textarea mono"
                value={relaysDraft}
                onChange={(e) => setRelaysDraft(e.target.value)}
              />
            </div>

            <div className="btn-row" style={{ marginBottom: 14 }}>
              <button
                type="button"
                className="chip chip--button"
                onClick={() => appendRelayPreset('ws://localhost:8080')}
              >
                + ws://localhost:8080
              </button>
              {DEFAULT_PUBLIC_NOSTR_RELAYS.map((url) => (
                <button
                  key={url}
                  type="button"
                  className="chip chip--button"
                  onClick={() => appendRelayPreset(url)}
                >
                  + {url}
                </button>
              ))}
            </div>

            <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>
              <MaterialIcon name="sync" />
              <span>Salvar relays</span>
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
