import type { CommunityConfigVersion, CommunityProjection } from '@sintetizing/domain';
import { decodeInviteCode } from '@sintetizing/network';
import type { CommunityRecord } from '@sintetizing/storage';
import { InvitePolicy, InvitePolicyValue } from '@sintetizing/wire';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import type { ProposeConfigVersionInput } from '../hooks/useExplorer.js';
import { formatDateMs, getInitials, shortHex } from '../utils/format.js';
import { EpochSnapshotsDrawerContent } from './EpochSnapshotsDrawerContent.js';
import { MaterialIcon } from './MaterialIcon.js';
import { PickButton } from './PickButton.js';
import { ExpandableDescription } from './subject/SubjectStageHeader.js';

export interface GovernanceStageViewProps {
  readonly myPubHex: string;
  readonly selectedCommunity: CommunityRecord;
  readonly projection: CommunityProjection | null;
  readonly generatedInviteCode: string | null;
  readonly initialTab: 'overview' | 'members' | 'relays';
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onBackToHome: () => void;
  readonly onProposeConfigVersion: (input: ProposeConfigVersionInput) => Promise<void>;
  readonly onSupportConfigVersion: (targetDocIdHex: string) => Promise<void>;
  readonly onGenerateInvite: () => Promise<void>;
  readonly onEndorseInvite: (inviteCode: string) => Promise<void>;
  readonly onLeaveCommunity: () => Promise<void>;
  readonly onCreateSnapshot: () => Promise<void>;
}

type GovernanceDrawerMode = 'closed' | 'members' | 'propose' | 'snapshots';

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

function copyText(text: string): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    void navigator.clipboard.writeText(text);
  }
}

function formatPolicyLabel(policy: InvitePolicyValue): string {
  return policy === InvitePolicy.FOUNDER_ONLY ? 'Somente fundador' : 'Qualquer membro ativo';
}

/**
 * Tela de Governança estruturada como uma categoria de assunto:
 * cabeçalho do estatuto + lista de versões + detalhe de versão + gavetas de Membros e Relays.
 */
export function GovernanceStageView({
  myPubHex,
  selectedCommunity,
  projection,
  generatedInviteCode,
  initialTab,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onBackToHome,
  onProposeConfigVersion,
  onSupportConfigVersion,
  onGenerateInvite,
  onEndorseInvite,
  onLeaveCommunity,
  onCreateSnapshot,
}: GovernanceStageViewProps) {
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [drawerMode, setDrawerMode] = useState<GovernanceDrawerMode>(() =>
    initialTab === 'members' ? 'members' : 'closed',
  );

  const [endorseInput, setEndorseInput] = useState('');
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
  const [v2AdvancedOpen, setV2AdvancedOpen] = useState(false);

  useEffect(() => {
    setSelectedVersionId(null);
    setShowCompare(false);
    setMemberSearchQuery('');
  }, [selectedCommunity]);

  useEffect(() => {
    if (initialTab === 'members') setDrawerMode('members');
    else setDrawerMode('closed');
  }, [initialTab]);

  const prefillProposalForm = (base?: CommunityConfigVersion | null) => {
    const src = base ?? projection?.activeConfig;
    if (src) {
      setV2Title(src.title);
      setV2Body(src.body);
      setV2Quorum(src.quorumPct);
      setV2Inactivity(src.inactivityDays);
      setV2Policy(src.invitePolicy);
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
  const membersCount = projection?.members.length ?? 0;
  const snapshotsCount = projection?.snapshots.length ?? 0;
  const pendingSnapshotsCount = useMemo(
    () => (projection?.snapshots ?? []).filter((s) => s.status === 'PENDING').length,
    [projection?.snapshots],
  );
  const pendingCount = useMemo(
    () => versionsSorted.filter((v) => v.status === 'PENDING').length,
    [versionsSorted],
  );

  const handleEndorseSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!endorseInput.trim()) return;
    await onEndorseInvite(endorseInput);
    setEndorseInput('');
  };

  const handleSubmitNewVersion = async (e: FormEvent) => {
    e.preventDefault();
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
      <div className="stack" style={{ gap: '10px' }}>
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
                  <div
                    key={row.label}
                    style={{
                      padding: '8px 0',
                      borderBottom: '1px solid var(--gov-border-subtle)',
                    }}
                  >
                    <strong className="md-label-medium">{row.label}</strong>
                    <div
                      className="md-body-small"
                      style={{ color: 'var(--md-sys-color-error)', marginTop: 2 }}
                    >
                      − {row.base}
                    </div>
                    <div
                      className="md-body-small"
                      style={{ color: 'var(--gov-consensus)', marginTop: 2 }}
                    >
                      + {row.target}
                    </div>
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
              <div className="official-proposal-doc__fields" style={{ whiteSpace: 'pre-wrap' }}>
                {ver.body.trim()}
              </div>
            )}

            <div className="kv-strip" style={{ alignItems: 'flex-start' }}>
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
              <p className="md-body-small" style={{ color: 'var(--gov-consensus)' }}>
                Você já deu pick nesta versão.
              </p>
            )}
          </article>
        )}
      </div>
    );
  };

  const inviteRules = projection?.inviteRules;
  const myMember = projection?.members.find((m) => m.pubHex === myPubHex) ?? null;
  const isMyMemberActive = myMember?.status === 'ACTIVE';
  const isFounderOnly = activeConfig?.invitePolicy === InvitePolicy.FOUNDER_ONLY;
  const isFounderBlocked = Boolean(isFounderOnly && !myMember?.isFounder);
  const isInCooldown = inviteRules?.cooldownInviterPubs.includes(myPubHex) ?? false;
  const canGenerateInvite = Boolean(
    projection && isMyMemberActive && !isFounderBlocked && !isInCooldown,
  );
  const cooldownNames = (inviteRules?.cooldownInviterPubs ?? []).map(
    (hex) => projection?.members.find((m) => m.pubHex === hex)?.displayName ?? shortHex(hex),
  );
  const generatedHasEndorsement = (() => {
    if (!generatedInviteCode) return false;
    try {
      return decodeInviteCode(generatedInviteCode).endorsementBytes !== undefined;
    } catch {
      return false;
    }
  })();

  const normalizedMemberSearch = memberSearchQuery.trim().toLowerCase();
  const filteredMembers = (projection?.members ?? []).filter((member) => {
    if (!normalizedMemberSearch) return true;
    const nameMatch = member.displayName?.toLowerCase().includes(normalizedMemberSearch);
    const hexMatch = member.pubHex.toLowerCase().includes(normalizedMemberSearch);
    return Boolean(nameMatch || hexMatch);
  });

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
              <button
                type="button"
                className="subject-stage-header__back"
                onClick={onBackToHome}
                aria-label="Voltar para Início"
              >
                <MaterialIcon name="arrow_back" />
                <span>Início</span>
              </button>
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
              <span className="chip">Governança</span>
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
                      ? 'proposal-flat-row proposal-flat-row--active'
                      : 'proposal-flat-row'
                  }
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
        <div className="workshop-corner-docks" aria-label="Membros, épocas e snapshots">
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
          <button
            type="button"
            className="workshop-corner-btn"
            aria-label={`Membros e convites (${membersCount})`}
            title="Membros e convites"
            onClick={() => setDrawerMode('members')}
          >
            <MaterialIcon name="groups" />
            {membersCount > 0 && <span className="workshop-corner-btn__badge">{membersCount}</span>}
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
            aria-label={
              drawerMode === 'members'
                ? 'Membros e convites'
                : drawerMode === 'snapshots'
                  ? 'Épocas e snapshots'
                  : 'Propor nova versão'
            }
          >
            <header className="detail-drawer__header">
              <div className="detail-drawer__context">
                <MaterialIcon
                  name={
                    drawerMode === 'members'
                      ? 'groups'
                      : drawerMode === 'snapshots'
                        ? 'history'
                        : 'gavel'
                  }
                />
                <span className="detail-drawer__subject">
                  {drawerMode === 'members'
                    ? `Membros (${membersCount})`
                    : drawerMode === 'snapshots'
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

            <div className="workshop-sheet__body" style={{ overflowY: 'auto' }}>
              {drawerMode === 'members' && (
                <div className="stack">
                  <div className="btn-row" style={{ flexWrap: 'wrap' }}>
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

                  {projection && inviteRules && (
                    <div className="kv-strip" style={{ alignItems: 'flex-start' }}>
                      <div className="kv-box">
                        <span className="md-label-medium">Segurança de convites</span>
                        <strong className="md-title-medium">
                          {isFounderOnly
                            ? 'Somente fundador'
                            : inviteRules.requiresEndorsement
                              ? `Dupla confirmação (acima de ${inviteRules.bootstrapMaxMembers} membros)`
                              : `Fase inicial (${activeMembersCount} de ${inviteRules.bootstrapMaxMembers}) · 1 assinatura`}
                        </strong>
                        {inviteRules.requiresEndorsement && (
                          <span className="md-label-medium" style={{ marginTop: 4 }}>
                            Rotação: {inviteRules.rotationWindowSize} ingresso(s)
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
                      </div>
                    </div>
                  )}

                  {generatedInviteCode && (
                    <div className="inline-form" style={{ marginTop: 0 }}>
                      <div className="card__header">
                        <span className="md-title-medium">
                          {generatedHasEndorsement
                            ? 'Convite endossado (2 assinaturas) pronto'
                            : inviteRules?.requiresEndorsement
                              ? 'Convite gerado (1 de 2 assinaturas)'
                              : 'Convite assinado pronto'}
                        </span>
                        <button
                          type="button"
                          className="btn btn--sm btn--tonal"
                          onClick={() => copyText(generatedInviteCode)}
                        >
                          <MaterialIcon name="content_copy" />
                          <span>Copiar</span>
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
                      style={{ marginTop: 0 }}
                      onSubmit={(e) => void handleEndorseSubmit(e)}
                    >
                      <div className="field" style={{ marginBottom: 10 }}>
                        <label htmlFor="gov-endorse-code">Endossar convite de outro membro</label>
                        <textarea
                          id="gov-endorse-code"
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

                  {projection && projection.members.length > 0 && (
                    <>
                      <input
                        type="search"
                        className="input"
                        value={memberSearchQuery}
                        onChange={(e) => setMemberSearchQuery(e.target.value)}
                        placeholder="Buscar membro por nome ou chave..."
                        aria-label="Buscar membro"
                      />
                      <div className="entity-list">
                        {filteredMembers.map((member) => {
                          const displayName = member.displayName ?? shortHex(member.pubHex);
                          const isMe = member.pubHex === myPubHex;
                          return (
                            <div key={member.pubHex} className="entity-row">
                              <div className="entity-row__main">
                                <div className="member-avatar" aria-hidden="true">
                                  {getInitials(displayName)}
                                </div>
                                <div>
                                  <div className="btn-row">
                                    <strong>
                                      {displayName}
                                      {isMe ? ' (você)' : ''}
                                    </strong>
                                    {member.isFounder && (
                                      <span className="chip chip--stze">Fundador</span>
                                    )}
                                    {member.status === 'LEFT' && (
                                      <span className="chip chip--left">Saiu</span>
                                    )}
                                  </div>
                                  <span className="md-label-medium">
                                    Desde {formatDateMs(member.joinedAtMs)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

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
    </div>
  );
}
