import type { CommunityConfigVersion, CommunityProjection } from '@sintetizing/domain';
import type { CommunityRecord } from '@sintetizing/storage';
import { InvitePolicy, InvitePolicyValue } from '@sintetizing/wire';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useDrawerHistory } from '../hooks/useDrawerHistory.js';
import type { ProposeConfigVersionInput } from '../hooks/useExplorer.js';
import { EpochSnapshotsDrawerContent } from './EpochSnapshotsDrawerContent.js';
import { MaterialIcon } from './MaterialIcon.js';
import { PickButton } from './PickButton.js';
import { ExpandableDescription } from './subject/SubjectStageHeader.js';

export interface GovernanceStageViewProps {
  readonly myPubHex: string;
  readonly selectedCommunity: CommunityRecord;
  readonly projection: CommunityProjection | null;
  readonly initialTab: 'overview' | 'members' | 'relays';
  readonly initialDrawer?: 'snapshots' | undefined;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onBackToHome: () => void;
  readonly onProposeConfigVersion: (input: ProposeConfigVersionInput) => Promise<void>;
  readonly onSupportConfigVersion: (targetDocIdHex: string) => Promise<void>;
  readonly onLeaveCommunity: () => Promise<void>;
  readonly onCreateSnapshot: () => Promise<void>;
}

type GovernanceDrawerMode = 'closed' | 'propose' | 'snapshots';

function getVersionStatusLabel(ver: CommunityConfigVersion): string | null {
  if (ver.status === 'ACTIVE') return 'Vigente';
  if (ver.status === 'SUPERSEDED') return 'Superada';
  return null;
}

function parseOptionalQuorum(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) return null;
  return parsed;
}

function formatPolicyLabel(policy: InvitePolicyValue): string {
  return policy === InvitePolicy.FOUNDER_ONLY ? 'Somente fundador' : 'Qualquer membro ativo';
}

/**
 * Tela de Governança estruturada como uma categoria de assunto:
 * cabeçalho do estatuto + lista de versões + detalhe de versão + gaveta de Épocas/Snapshots.
 */
export function GovernanceStageView({
  myPubHex,
  selectedCommunity,
  projection,
  initialTab,
  initialDrawer,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onBackToHome: _onBackToHome,
  onProposeConfigVersion,
  onSupportConfigVersion,
  onLeaveCommunity,
  onCreateSnapshot,
}: GovernanceStageViewProps) {
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [drawerMode, setDrawerMode] = useState<GovernanceDrawerMode>(
    () => initialDrawer ?? 'closed',
  );
  useDrawerHistory(drawerMode !== 'closed', () => setDrawerMode('closed'));

  const [confirmLeave, setConfirmLeave] = useState(false);

  const [v2Title, setV2Title] = useState('');
  const [v2Body, setV2Body] = useState('');
  const [v2Quorum, setV2Quorum] = useState(51);
  const [v2Inactivity, setV2Inactivity] = useState(30);
  const [v2Policy, setV2Policy] = useState<InvitePolicyValue>(InvitePolicy.ANY_ACTIVE_MEMBER);
  const [v2InviteEndorsements, setV2InviteEndorsements] = useState(1);
  const [v2BootstrapMaxMembers, setV2BootstrapMaxMembers] = useState(10);
  const [v2InvtEnabled, setV2InvtEnabled] = useState(false);
  const [v2InvtQuorum, setV2InvtQuorum] = useState('');
  const [v2MediaUrl, setV2MediaUrl] = useState('');
  const [v2MediaOrphanDays, setV2MediaOrphanDays] = useState(15);
  const [v2AdvancedOpen, setV2AdvancedOpen] = useState(false);

  useEffect(() => {
    setSelectedVersionId(null);
    setShowCompare(false);
    setConfirmLeave(false);
  }, [selectedCommunity]);

  useEffect(() => {
    setDrawerMode(initialDrawer ?? 'closed');
  }, [initialDrawer, initialTab]);

  const prefillProposalForm = (base?: CommunityConfigVersion | null) => {
    const src = base ?? projection?.activeConfig;
    if (src) {
      setV2Title(src.title);
      setV2Body(src.body);
      setV2Quorum(src.quorumPct);
      setV2Inactivity(src.inactivityDays);
      setV2Policy(src.invitePolicy);
      setV2InviteEndorsements(src.inviteEndorsements);
      setV2BootstrapMaxMembers(src.advancedParams.bootstrapMaxMembers);
      setV2InvtEnabled(src.invtEnabled);
      setV2InvtQuorum(src.invtQuorumPct !== null ? String(src.invtQuorumPct) : '');
      setV2MediaUrl(src.mediaServerUrl ?? '');
      setV2MediaOrphanDays(src.mediaOrphanDays);
    }
    setV2AdvancedOpen(false);
    setDrawerMode('propose');
  };

  const versionsSorted = useMemo(() => {
    const list = [...(projection?.configVersions ?? [])];
    const rank = (status: CommunityConfigVersion['status']) =>
      status === 'ACTIVE' ? 0 : status === 'PENDING' ? 1 : 2;
    return list.sort((a, b) => {
      const r = rank(a.status) - rank(b.status);
      if (r !== 0) return r;
      return b.versionIndex - a.versionIndex;
    });
  }, [projection?.configVersions]);

  const selectedVersion = useMemo(
    () => versionsSorted.find((v) => v.docIdHex === selectedVersionId) ?? null,
    [selectedVersionId, versionsSorted],
  );

  const compareBaseVersion = useMemo(() => {
    if (!selectedVersion) return null;
    const active = projection?.activeConfig ?? null;
    if (active && active.docIdHex !== selectedVersion.docIdHex) return active;
    return versionsSorted.find((v) => v.docIdHex !== selectedVersion.docIdHex) ?? null;
  }, [projection?.activeConfig, selectedVersion, versionsSorted]);

  const activeConfig = projection?.activeConfig ?? null;
  const activeMembersCount = projection?.activeMemberCount ?? 0;
  const snapshotsCount = projection?.snapshots.length ?? 0;
  const pendingSnapshotsCount = useMemo(
    () => (projection?.snapshots ?? []).filter((s) => s.status === 'PENDING').length,
    [projection?.snapshots],
  );
  const pendingCount = useMemo(
    () => versionsSorted.filter((v) => v.status === 'PENDING').length,
    [versionsSorted],
  );

  const handleSubmitNewVersion = async (e: FormEvent) => {
    e.preventDefault();
    await onProposeConfigVersion({
      title: v2Title,
      body: v2Body,
      quorumPct: v2Quorum,
      inactivityDays: v2Inactivity,
      invitePolicy: v2Policy,
      inviteEndorsements: v2InviteEndorsements,
      bootstrapMaxMembers: v2BootstrapMaxMembers,
      invtEnabled: v2InvtEnabled,
      invtQuorumPct: v2InvtEnabled ? parseOptionalQuorum(v2InvtQuorum) : null,
      mediaServerUrl: v2MediaUrl.trim() || null,
      mediaOrphanDays: v2MediaOrphanDays,
    });
    setDrawerMode('closed');
  };

  const renderVersionDetailPage = (ver: CommunityConfigVersion) => {
    const supportedByMe = ver.supporterPubs.includes(myPubHex);
    const statusLabel = getVersionStatusLabel(ver);
    const diffRows =
      showCompare && compareBaseVersion
        ? [
            {
              label: 'Título',
              base: compareBaseVersion.title,
              target: ver.title,
            },
            {
              label: 'Quórum',
              base: `${compareBaseVersion.quorumPct}%`,
              target: `${ver.quorumPct}%`,
            },
            {
              label: 'Inatividade',
              base: `${compareBaseVersion.inactivityDays} dias`,
              target: `${ver.inactivityDays} dias`,
            },
            {
              label: 'Convites',
              base: formatPolicyLabel(compareBaseVersion.invitePolicy),
              target: formatPolicyLabel(ver.invitePolicy),
            },
            {
              label: 'Endossos por convite',
              base: `${compareBaseVersion.inviteEndorsements}`,
              target: `${ver.inviteEndorsements}`,
            },
            {
              label: 'Fase inicial livre (membros)',
              base: `${compareBaseVersion.advancedParams.bootstrapMaxMembers}`,
              target: `${ver.advancedParams.bootstrapMaxMembers}`,
            },
            {
              label: 'Investimentos',
              base: compareBaseVersion.invtEnabled
                ? `Habilitado (${compareBaseVersion.invtQuorumPct ?? compareBaseVersion.quorumPct}%)`
                : 'Desabilitado',
              target: ver.invtEnabled
                ? `Habilitado (${ver.invtQuorumPct ?? ver.quorumPct}%)`
                : 'Desabilitado',
            },
            {
              label: 'Retenção de mídia',
              base: `${compareBaseVersion.mediaOrphanDays} dias`,
              target: `${ver.mediaOrphanDays} dias`,
            },
            {
              label: 'Estatuto',
              base: compareBaseVersion.body,
              target: ver.body,
            },
          ].filter((r) => r.base !== r.target)
        : [];

    return (
      <div className="stack gap-2.5">
        {showCompare && compareBaseVersion ? (
          <section
            className="official-proposal-doc official-proposal-doc--seamless"
            aria-label="Comparação entre versões de governança"
          >
            <header className="proposal-detail-header">
              <h1 className="proposal-detail-header__title">
                v{compareBaseVersion.versionIndex} → v{ver.versionIndex}
              </h1>
              <div className="proposal-detail-header__meta">
                Comparando {ver.title} com {compareBaseVersion.title}
              </div>
            </header>
            {diffRows.length === 0 ? (
              <p className="md-body-medium">Nenhuma diferença nos parâmetros ou texto.</p>
            ) : (
              <div className="stack-xs">
                {diffRows.map((row) => (
                  <div key={row.label} className="border-b border-border-subtle py-2">
                    <strong className="md-label-medium">{row.label}</strong>
                    <div className="md-body-small mt-0.5 text-removal">− {row.base}</div>
                    <div className="md-body-small mt-0.5 text-consensus">+ {row.target}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : (
          <article
            className="official-proposal-doc official-proposal-doc--seamless"
            aria-label={ver.title}
          >
            <header className="proposal-detail-header">
              <h1 className="proposal-detail-header__title">{ver.title}</h1>
              <div className="proposal-detail-header__meta">
                v{ver.versionIndex}
                {statusLabel ? ` · ${statusLabel}` : ' · Pendente de quórum'}
                {ver.status === 'PENDING' && ` · ${ver.supportCount}/${ver.requiredSupports} picks`}
              </div>
            </header>

            {ver.body.trim().length > 0 && (
              <div className="official-proposal-doc__fields whitespace-pre-wrap">
                {ver.body.trim()}
              </div>
            )}

            <div className="kv-strip">
              <div className="kv-box">
                <span className="md-label-medium">Quórum para mudar regras</span>
                <strong className="md-title-medium gov-tabular">
                  {ver.quorumPct}% ({ver.requiredSupports} de {activeMembersCount})
                </strong>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Prazo de inatividade</span>
                <strong className="md-title-medium gov-tabular">{ver.inactivityDays} dias</strong>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Política de convites</span>
                <strong className="md-title-medium">{formatPolicyLabel(ver.invitePolicy)}</strong>
                <span className="md-label-medium mt-0.5">
                  {ver.invitePolicy === InvitePolicy.FOUNDER_ONLY
                    ? 'Sem endosso adicional'
                    : `${ver.inviteEndorsements} endosso(s) acima de ${ver.advancedParams.bootstrapMaxMembers} membros`}
                </span>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Investimentos</span>
                <strong className="md-title-medium">
                  {ver.invtEnabled
                    ? `Habilitado (${ver.invtQuorumPct ?? ver.quorumPct}%)`
                    : 'Desabilitado'}
                </strong>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Mídia &amp; Retenção</span>
                <strong className="md-title-medium gov-tabular">
                  {ver.mediaOrphanDays} dias
                  {ver.mediaServerUrl ? ` · ${ver.mediaServerUrl}` : ' · Padrão'}
                </strong>
              </div>
            </div>

            {supportedByMe && ver.status === 'PENDING' && (
              <p className="md-body-small text-consensus">Você já deu pick nesta versão.</p>
            )}
          </article>
        )}
      </div>
    );
  };

  return (
    <div className="subject-stage">
      {!selectedVersion && (
        <>
          <header className="channel-topbar">
            <div className="channel-topbar__left">
              {sidebarCollapsed && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={onToggleSidebar}
                  title="Mostrar barra lateral"
                  aria-label="Mostrar barra lateral"
                >
                  <MaterialIcon name="menu" />
                </button>
              )}
              <div className="channel-title-wrap">
                <MaterialIcon name="gavel" />
                <span className="channel-title">Governança</span>
              </div>
            </div>
            <div className="channel-topbar__actions">
              {projection?.epochCuration && (
                <button
                  type="button"
                  className="chip chip--button"
                  onClick={() => setDrawerMode('snapshots')}
                  title="Abrir painel de Épocas e Snapshots (.snap)"
                >
                  <MaterialIcon name="history" />
                  <span>
                    Época #{projection.epochCuration.currentEpochIndex} · Poda:{' '}
                    {projection.epochCuration.prunedCount}
                  </span>
                </button>
              )}
            </div>
          </header>

          <div className="subject-stage-header">
            <div className="subject-stage-header__title-row">
              <div className="subject-stage-header__heading-col">
                <h1 className="subject-stage-header__title">
                  {activeConfig?.title ?? selectedCommunity.title}
                </h1>
                <p className="subject-stage-header__rule">
                  <span>
                    {activeConfig ? `v${activeConfig.versionIndex}` : 'Sincronizando'} ·{' '}
                    {activeMembersCount} {activeMembersCount === 1 ? 'membro' : 'membros'}
                    {activeConfig ? ` · Quórum ${activeConfig.quorumPct}%` : ''}
                  </span>
                  {pendingCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="subject-stage-header__rule-picks gov-tabular">
                        <span>{pendingCount}</span>
                        <MaterialIcon name="pick" filled />
                      </span>
                    </>
                  )}
                </p>
              </div>
              {activeConfig && (
                <button
                  type="button"
                  className="icon-btn subject-stage-header__add-btn"
                  disabled={busy}
                  onClick={() => prefillProposalForm()}
                  title="Propor nova versão"
                  aria-label="Propor nova versão"
                >
                  <MaterialIcon name="add" />
                </button>
              )}
            </div>
            {activeConfig?.body.trim() && <ExpandableDescription text={activeConfig.body} />}
          </div>
        </>
      )}

      <div className="subject-stage-body">
        {selectedVersion ? (
          renderVersionDetailPage(selectedVersion)
        ) : !projection || versionsSorted.length === 0 ? (
          <section className="empty-state" aria-label="Nenhuma versão de governança">
            <MaterialIcon name="gavel" />
            <h2 className="md-title-medium">Sincronizando regras da comunidade...</h2>
            <p className="md-body-medium">
              As versões do estatuto aparecerão aqui assim que sincronizarem.
            </p>
          </section>
        ) : (
          <section className="proposal-ranked-list" aria-label="Versões de governança">
            {versionsSorted.map((ver) => {
              const supportedByMe = ver.supporterPubs.includes(myPubHex);
              const statusLabel = getVersionStatusLabel(ver);
              return (
                <article
                  key={ver.docIdHex}
                  className={
                    ver.status === 'ACTIVE'
                      ? 'proposal-flat-row proposal-flat-row--clickable proposal-flat-row--active'
                      : 'proposal-flat-row proposal-flat-row--clickable'
                  }
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('button, a')) return;
                    setShowCompare(false);
                    setSelectedVersionId(ver.docIdHex);
                  }}
                >
                  <div className="proposal-flat-row__main">
                    {statusLabel && (
                      <div className="proposal-flat-row__badges">
                        <span className="official-proposal-doc__badge">{statusLabel}</span>
                      </div>
                    )}
                    <h3 className="proposal-flat-row__title">
                      <button
                        type="button"
                        onClick={() => {
                          setShowCompare(false);
                          setSelectedVersionId(ver.docIdHex);
                        }}
                        className="official-proposal-doc__open-btn"
                      >
                        {ver.title}
                      </button>
                    </h3>
                    <div className="proposal-flat-row__meta">
                      v{ver.versionIndex} · Quórum {ver.quorumPct}% · {ver.inactivityDays}d
                    </div>
                  </div>

                  <PickButton
                    count={ver.supportCount}
                    picked={supportedByMe}
                    disabled={busy || ver.status !== 'PENDING'}
                    size="md"
                    onClick={() => void onSupportConfigVersion(ver.docIdHex)}
                    ariaLabel={
                      supportedByMe
                        ? 'Versão já apoiada por você'
                        : ver.status === 'PENDING'
                          ? 'Dar pick nesta versão'
                          : `Versão ${statusLabel?.toLowerCase() ?? ''}`
                    }
                    title={
                      ver.status === 'PENDING'
                        ? supportedByMe
                          ? 'Você já deu pick'
                          : 'Dar pick nesta versão'
                        : `${ver.supportCount} picks`
                    }
                  />
                </article>
              );
            })}
          </section>
        )}
        {!selectedVersion && (
          <div className="mt-6 flex justify-end border-t border-outline-variant/60 pt-4">
            <button
              type="button"
              className="btn btn--sm btn--danger"
              onClick={() => setConfirmLeave(true)}
              disabled={busy}
            >
              <MaterialIcon name="logout" />
              <span>Sair da comunidade</span>
            </button>
          </div>
        )}
      </div>

      {selectedVersion ? (
        <div className="workshop-corner-docks" aria-label="Ações da versão">
          <button
            type="button"
            className="workshop-corner-btn"
            aria-label="Voltar para versões"
            title="Voltar para versões"
            onClick={() => {
              setShowCompare(false);
              setSelectedVersionId(null);
            }}
          >
            <MaterialIcon name="arrow_back" />
          </button>

          {compareBaseVersion && (
            <button
              type="button"
              className={
                showCompare
                  ? 'workshop-corner-btn workshop-corner-btn--active'
                  : 'workshop-corner-btn'
              }
              aria-label={showCompare ? 'Ver versão' : 'Comparar'}
              title={showCompare ? 'Ver versão' : 'Comparar'}
              aria-pressed={showCompare}
              onClick={() => setShowCompare((prev) => !prev)}
            >
              <MaterialIcon name="compare_arrows" />
            </button>
          )}

          <button
            type="button"
            className="workshop-corner-btn"
            aria-label="Nova versão baseada nesta"
            title="Sintetizar nova versão"
            disabled={busy}
            onClick={() => prefillProposalForm(selectedVersion)}
          >
            <MaterialIcon name="published_with_changes" />
          </button>

          <PickButton
            count={selectedVersion.supportCount}
            picked={selectedVersion.supporterPubs.includes(myPubHex)}
            disabled={busy || selectedVersion.status !== 'PENDING'}
            size="lg"
            onClick={() => void onSupportConfigVersion(selectedVersion.docIdHex)}
            ariaLabel={
              selectedVersion.supporterPubs.includes(myPubHex)
                ? 'Versão já apoiada por você'
                : 'Dar pick nesta versão'
            }
            title={
              selectedVersion.status === 'PENDING'
                ? 'Dar pick nesta versão'
                : `${selectedVersion.supportCount} picks`
            }
          />
        </div>
      ) : (
        <div className="workshop-corner-docks" aria-label="Épocas e snapshots">
          <button
            type="button"
            className="workshop-corner-btn"
            aria-label={`Épocas e snapshots (${snapshotsCount})`}
            title="Épocas e snapshots (.snap)"
            onClick={() => setDrawerMode('snapshots')}
          >
            <MaterialIcon name="history" />
            {pendingSnapshotsCount > 0 && (
              <span className="workshop-corner-btn__badge">{pendingSnapshotsCount}</span>
            )}
          </button>
        </div>
      )}

      {drawerMode !== 'closed' && (
        <div
          className="detail-drawer-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerMode('closed');
          }}
        >
          <aside
            className="detail-drawer workshop-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={drawerMode === 'snapshots' ? 'Épocas e snapshots' : 'Propor nova versão'}
          >
            <header className="detail-drawer__header">
              <div className="detail-drawer__context">
                <MaterialIcon name={drawerMode === 'snapshots' ? 'history' : 'gavel'} />
                <span className="detail-drawer__subject">
                  {drawerMode === 'snapshots'
                    ? `Épocas & Snapshots (${snapshotsCount})`
                    : 'Propor nova versão'}
                </span>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDrawerMode('closed')}
                aria-label="Fechar"
                title="Fechar"
              >
                <MaterialIcon name="close" />
              </button>
            </header>

            <div className="workshop-sheet__body overflow-y-auto">
              {drawerMode === 'snapshots' && (
                <EpochSnapshotsDrawerContent
                  myPubHex={myPubHex}
                  projection={projection}
                  busy={busy}
                  onCreateSnapshot={onCreateSnapshot}
                  onSupportSnapshot={onSupportConfigVersion}
                />
              )}

              {drawerMode === 'propose' && (
                <form className="stack" onSubmit={(e) => void handleSubmitNewVersion(e)}>
                  <div className="field">
                    <label htmlFor="gov-v2-title">Título da proposta de regra</label>
                    <input
                      id="gov-v2-title"
                      className="input"
                      minLength={5}
                      required
                      value={v2Title}
                      onChange={(e) => setV2Title(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="gov-v2-body">Estatuto / texto da regra</label>
                    <textarea
                      id="gov-v2-body"
                      className="textarea"
                      rows={4}
                      value={v2Body}
                      onChange={(e) => setV2Body(e.target.value)}
                    />
                  </div>
                  <div className="field-grid">
                    <div className="field">
                      <label htmlFor="gov-v2-quorum">Novo quórum (%)</label>
                      <input
                        id="gov-v2-quorum"
                        className="input"
                        type="number"
                        min={1}
                        max={100}
                        value={v2Quorum}
                        onChange={(e) => setV2Quorum(Number(e.target.value) || 51)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="gov-v2-inactivity">Inatividade (dias)</label>
                      <input
                        id="gov-v2-inactivity"
                        className="input"
                        type="number"
                        min={1}
                        max={365}
                        value={v2Inactivity}
                        onChange={(e) => setV2Inactivity(Number(e.target.value) || 30)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="gov-v2-policy">Política de convites</label>
                      <select
                        id="gov-v2-policy"
                        className="select"
                        value={v2Policy}
                        onChange={(e) => setV2Policy(Number(e.target.value) as InvitePolicyValue)}
                      >
                        <option value={InvitePolicy.ANY_ACTIVE_MEMBER}>
                          Qualquer membro ativo
                        </option>
                        <option value={InvitePolicy.FOUNDER_ONLY}>Somente fundador</option>
                      </select>
                    </div>
                  </div>
                  {v2Policy !== InvitePolicy.FOUNDER_ONLY && (
                    <div className="field-grid">
                      <div className="field">
                        <label htmlFor="gov-v2-endorsements">
                          Endossos por convite (padrão 1 · 0 = livre)
                        </label>
                        <input
                          id="gov-v2-endorsements"
                          className="input"
                          type="number"
                          min={0}
                          value={v2InviteEndorsements}
                          onChange={(e) => {
                            const parsed = Number.parseInt(e.target.value, 10);
                            setV2InviteEndorsements(Number.isNaN(parsed) ? 0 : Math.max(0, parsed));
                          }}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="gov-v2-bootstrap">
                          Fase inicial livre até (membros ativos)
                        </label>
                        <input
                          id="gov-v2-bootstrap"
                          className="input"
                          type="number"
                          min={1}
                          max={100}
                          value={v2BootstrapMaxMembers}
                          onChange={(e) => {
                            const parsed = Number.parseInt(e.target.value, 10);
                            setV2BootstrapMaxMembers(
                              Number.isNaN(parsed) ? 10 : Math.min(100, Math.max(1, parsed)),
                            );
                          }}
                        />
                      </div>
                    </div>
                  )}
                  <details
                    className="advanced-toggle"
                    open={v2AdvancedOpen}
                    onToggle={(e) => setV2AdvancedOpen(e.currentTarget.open)}
                  >
                    <summary>Opções avançadas (Investimentos e Mídia)</summary>
                    <div className="advanced-toggle__content stack">
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={v2InvtEnabled}
                          onChange={(e) => setV2InvtEnabled(e.target.checked)}
                        />
                        <span>Habilitar módulo de investimentos (INVT)</span>
                      </label>
                      {v2InvtEnabled && (
                        <div className="field">
                          <label htmlFor="gov-v2-invt-quorum">
                            Quórum para registrar investimentos (% — vazio = padrão)
                          </label>
                          <input
                            id="gov-v2-invt-quorum"
                            className="input"
                            type="number"
                            min={1}
                            max={100}
                            value={v2InvtQuorum}
                            onChange={(e) => setV2InvtQuorum(e.target.value)}
                            placeholder="Mesmo quórum geral"
                          />
                        </div>
                      )}
                      <div className="field-grid">
                        <div className="field">
                          <label htmlFor="gov-v2-media-url">URL do servidor de mídia</label>
                          <input
                            id="gov-v2-media-url"
                            className="input"
                            type="url"
                            value={v2MediaUrl}
                            onChange={(e) => setV2MediaUrl(e.target.value)}
                            placeholder="https://media.seudominio.com"
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="gov-v2-media-days">Retenção de mídia órfã (dias)</label>
                          <input
                            id="gov-v2-media-days"
                            className="input"
                            type="number"
                            min={1}
                            max={365}
                            value={v2MediaOrphanDays}
                            onChange={(e) => setV2MediaOrphanDays(Number(e.target.value) || 15)}
                          />
                        </div>
                      </div>
                    </div>
                  </details>
                  <button type="submit" className="btn btn--primary" disabled={busy}>
                    <MaterialIcon name="send" />
                    <span>Publicar nova versão</span>
                  </button>
                </form>
              )}
            </div>
          </aside>
        </div>
      )}

      {confirmLeave && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setConfirmLeave(false);
          }}
        >
          <div
            className="w-full max-w-sm rounded-[var(--radius-lg)] border border-outline-variant bg-surface p-5 shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-community-title"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-error/10 text-error">
                <MaterialIcon name="logout" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="leave-community-title" className="md-title-medium m-0 text-on-surface">
                  Sair da comunidade
                </h2>
                <p className="mt-1.5 text-sm text-on-surface-variant">
                  Tem certeza que deseja sair de{' '}
                  <strong>{activeConfig?.title ?? selectedCommunity.title}</strong>? Você perderá o
                  acesso de membro ativo e precisará de um novo convite para retornar.
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                onClick={() => setConfirmLeave(false)}
                disabled={busy}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn--sm btn--danger"
                onClick={() => {
                  setConfirmLeave(false);
                  void onLeaveCommunity();
                }}
                disabled={busy}
              >
                <MaterialIcon name="logout" />
                <span>Confirmar saída</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
