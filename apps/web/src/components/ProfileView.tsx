import type {
  CommunityProjection,
  PickHistoryEntry,
  ProposalSummaryView,
} from '@sintetizing/domain';
import type { LocalIdentity } from '@sintetizing/storage';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { formatDateMs, shortHex } from '../utils/format.js';
import { buildMemberCommunityReport } from '../utils/member-metrics.js';
import { IdentityBackupCard } from './IdentityBackupCard.js';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';
import { Badge, Button, Field, Input, MemberAvatar, type BadgeProps } from './ui/index.js';

export interface ProfileUpdatePayload {
  readonly displayName: string;
  readonly avatarFile?: File | null;
  readonly removeAvatar?: boolean;
  readonly contactEmail?: string | null;
  readonly contactPhone?: string | null;
  readonly scopeAllCommunities?: boolean;
}

export interface ProfileViewProps {
  readonly identity: LocalIdentity;
  readonly selectedCommunityTitle: string | null;
  readonly communitiesCount: number;
  readonly projection: CommunityProjection | null;
  readonly isBusy: boolean;
  readonly sidebarCollapsed: boolean;
  readonly onToggleSidebar: () => void;
  readonly onUpdateProfile: (input: ProfileUpdatePayload) => Promise<void>;
  readonly onExportIdentityBackup: (passphrase: string) => Promise<string | null>;
  readonly onImportIdentityBackup: (rawJson: string, passphrase: string) => Promise<boolean | null>;
  readonly onOpenProposal: (scope: string, targetHashHex: string) => void;
  readonly onOpenTemplate: (categoryId: string | null, templateId: string) => void;
  readonly onOpenInvestments: () => void;
  readonly onOpenGovernance: () => void;
  readonly onNotifyStatus: (msg: string) => void;
}

type ProfileTab = 'picks' | 'proposals';

function getMemberBadge(status: 'ACTIVE' | 'INACTIVE' | 'LEFT'): {
  readonly label: string;
  readonly variant: NonNullable<BadgeProps['variant']>;
} {
  switch (status) {
    case 'ACTIVE':
      return { label: 'Membro Ativo', variant: 'consensus' };
    case 'LEFT':
      return { label: 'Saiu', variant: 'danger' };
    case 'INACTIVE':
      return { label: 'Inativo', variant: 'warning' };
  }
}

function getPickMeta(pick: PickHistoryEntry): {
  readonly label: string;
  readonly variant: NonNullable<BadgeProps['variant']>;
  readonly fallbackTitle: string;
  readonly destinationHint: string;
} {
  switch (pick.kind) {
    case 'PROPOSAL':
      return {
        label: 'Proposta',
        variant: 'primary',
        fallbackTitle: 'Proposta',
        destinationHint: 'Abrir proposta',
      };
    case 'TEMPLATE':
      return {
        label: 'Modelo',
        variant: 'consensus',
        fallbackTitle: 'Modelo de proposta',
        destinationHint: 'Abrir modelo',
      };
    case 'INVESTMENT':
      return {
        label: pick.action === 'WITHDRAW' ? 'Retirada' : 'Investimento',
        variant: 'consensus',
        fallbackTitle: 'Registro de investimento',
        destinationHint: 'Abrir investimentos',
      };
    case 'COMMUNITY':
      return {
        label: 'Regras',
        variant: 'neutral',
        fallbackTitle: 'Alteração de regras',
        destinationHint: 'Abrir governança',
      };
    case 'ORG':
      return {
        label: 'Organização',
        variant: 'neutral',
        fallbackTitle: 'Sugestão organizacional',
        destinationHint: 'Abrir workspace',
      };
  }
}

function getProposalBadge(proposal: ProposalSummaryView): {
  readonly label: string;
  readonly variant: NonNullable<BadgeProps['variant']>;
} {
  switch (proposal.status) {
    case 'APPROVED':
      return { label: 'Aprovada', variant: 'consensus' };
    case 'CONSENSUS':
      return { label: 'Consenso', variant: 'consensus' };
    case 'EXPIRED':
      return { label: 'Encerrada', variant: 'neutral' };
    case 'OPEN':
      return { label: 'Aberta', variant: 'primary' };
  }
}

export function ProfileView({
  identity,
  selectedCommunityTitle,
  communitiesCount,
  projection,
  isBusy,
  sidebarCollapsed,
  onToggleSidebar,
  onUpdateProfile,
  onExportIdentityBackup,
  onImportIdentityBackup,
  onOpenProposal,
  onOpenTemplate,
  onOpenInvestments,
  onOpenGovernance,
  onNotifyStatus,
}: ProfileViewProps) {
  const [activeTab, setActiveTab] = useState<ProfileTab>('picks');
  const [isEditing, setIsEditing] = useState(false);
  const [nameInput, setNameInput] = useState(identity.displayName);
  const [emailInput, setEmailInput] = useState(identity.contactEmail ?? '');
  const [phoneInput, setPhoneInput] = useState(identity.contactPhone ?? '');
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [scopeAllCommunities, setScopeAllCommunities] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (pendingPreviewUrl) {
        URL.revokeObjectURL(pendingPreviewUrl);
      }
    };
  }, [pendingPreviewUrl]);

  const startEditing = () => {
    setNameInput(identity.displayName);
    setEmailInput(identity.contactEmail ?? '');
    setPhoneInput(identity.contactPhone ?? '');
    setPendingAvatarFile(null);
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
      setPendingPreviewUrl(null);
    }
    setRemoveAvatar(false);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setPendingAvatarFile(null);
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
      setPendingPreviewUrl(null);
    }
    setRemoveAvatar(false);
    setIsEditing(false);
  };

  const handleAvatarSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
    }
    setPendingAvatarFile(file);
    setPendingPreviewUrl(URL.createObjectURL(file));
    setRemoveAvatar(false);
  };

  const handleSaveProfile = async () => {
    await onUpdateProfile({
      displayName: nameInput,
      avatarFile: pendingAvatarFile,
      removeAvatar,
      contactEmail: emailInput.trim() || null,
      contactPhone: phoneInput.trim() || null,
      scopeAllCommunities,
    });
    setPendingAvatarFile(null);
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
      setPendingPreviewUrl(null);
    }
    setRemoveAvatar(false);
    setIsEditing(false);
  };
  const [copiedId, setCopiedId] = useState(false);

  const myPubHex = identity.publicKeyHex;
  const myMember = projection?.members.find((m) => m.pubHex === myPubHex) ?? null;

  const report = useMemo(() => buildMemberCommunityReport(projection), [projection]);
  const myStats = report.byPubHex.get(myPubHex) ?? null;
  const invtEnabled = projection?.investmentLedger.enabled ?? false;

  const myPicks = useMemo(() => {
    if (!projection) {
      return [] as readonly PickHistoryEntry[];
    }
    return [...projection.pickHistory]
      .filter((p) => p.authorPubHex === myPubHex)
      .sort((a, b) => b.timestampMs - a.timestampMs);
  }, [myPubHex, projection]);

  const myProposals = useMemo(() => {
    if (!projection) {
      return [] as readonly ProposalSummaryView[];
    }
    return projection.proposals
      .filter((p) => p.authorPubHex === myPubHex && p.supersededByDocIdHex === null)
      .sort((a, b) => b.timestampMs - a.timestampMs);
  }, [myPubHex, projection]);

  const subjectTitleByScope = useMemo(() => {
    const map = new Map<string, string>();
    for (const subj of projection?.subjects ?? []) {
      map.set(subj.scope, subj.title);
    }
    return map;
  }, [projection?.subjects]);

  const templateCategoryByDocId = useMemo(() => {
    const map = new Map<string, string>();
    for (const tpl of projection?.templates ?? []) {
      map.set(tpl.docIdHex, tpl.categoryId);
    }
    return map;
  }, [projection?.templates]);

  const copyPub = async () => {
    try {
      await navigator.clipboard?.writeText(myPubHex);
      setCopiedId(true);
      onNotifyStatus('Identificador copiado para a área de transferência.');
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      onNotifyStatus(`Identificador: ${shortHex(myPubHex)}`);
    }
  };

  const handleOpenPick = (pick: PickHistoryEntry) => {
    switch (pick.kind) {
      case 'PROPOSAL':
        onOpenProposal(pick.scope, pick.targetHashHex);
        return;
      case 'TEMPLATE': {
        const categoryId = templateCategoryByDocId.get(pick.targetHashHex) ?? (pick.scope || null);
        onOpenTemplate(categoryId, pick.targetHashHex);
        return;
      }
      case 'INVESTMENT':
        onOpenInvestments();
        return;
      case 'COMMUNITY':
      case 'ORG':
        onOpenGovernance();
        return;
    }
  };

  const metricChips: ReadonlyArray<{
    readonly icon: MaterialIconName;
    readonly value: number;
    readonly label: string;
    readonly filled?: boolean;
  }> = myStats
    ? [
        {
          icon: 'pick',
          filled: true,
          value: myStats.picksReceived,
          label: myStats.picksReceived === 1 ? 'pick recebido' : 'picks recebidos',
        },
        {
          icon: 'star',
          value: myStats.leadingProposalCount,
          label: myStats.leadingProposalCount === 1 ? 'líder' : 'líderes',
        },
        {
          icon: 'person_add',
          value: myStats.invitesCount,
          label: myStats.invitesCount === 1 ? 'convite' : 'convites',
        },
        ...(invtEnabled
          ? [
              {
                icon: 'savings' as const,
                value: myStats.investedUnits,
                label: 'investido',
              },
            ]
          : []),
      ]
    : [];

  const tabs: ReadonlyArray<{
    readonly id: ProfileTab;
    readonly label: string;
    readonly icon: MaterialIconName;
    readonly count: number;
  }> = [
    { id: 'picks', label: 'Picks', icon: 'pick', count: myPicks.length },
    { id: 'proposals', label: 'Propostas', icon: 'description', count: myProposals.length },
  ];

  const memberBadge = myMember ? getMemberBadge(myMember.status) : null;

  return (
    <div className="subview-frame">
      <header className="channel-topbar">
        <div className="channel-topbar__left">
          <button
            type="button"
            className={sidebarCollapsed ? 'icon-btn' : 'icon-btn channel-topbar__menu-mobile'}
            onClick={onToggleSidebar}
            title="Mostrar barra lateral"
            aria-label="Mostrar barra lateral"
          >
            <MaterialIcon name="menu" />
          </button>
          <div className="channel-title-wrap">
            <MaterialIcon name="person" filled />
            <h1 className="channel-title">Meu Perfil</h1>
          </div>
        </div>
      </header>

      <div className="subview-scroll home-list-surface">
        <div className="subview-container px-4 pb-6 md:px-6">
          {/* Cabeçalho plano de identidade */}
          <section className="flex flex-col gap-3 border-b border-border-subtle pb-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <MemberAvatar
                displayName={identity.displayName}
                avatarSha256={
                  removeAvatar ? null : (myMember?.avatarSha256 ?? identity.avatarSha256)
                }
                previewUrl={pendingPreviewUrl}
                fallbackInitials="EU"
                className="profile-avatar-lg shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="m-0 truncate text-lg font-semibold text-on-surface">
                      {identity.displayName}
                    </h2>
                    {myMember?.isFounder && <Badge variant="primary">Fundador</Badge>}
                    {memberBadge && (
                      <Badge variant={memberBadge.variant}>{memberBadge.label}</Badge>
                    )}
                  </div>
                  {!isEditing && (
                    <Button variant="ghost" size="sm" onClick={startEditing}>
                      <MaterialIcon name="edit" className="gov-icon-xs" />
                      Editar perfil
                    </Button>
                  )}
                </div>
                <p className="m-0 mt-0.5 text-sm text-on-surface-variant">
                  {selectedCommunityTitle ?? 'Nenhuma comunidade selecionada'}
                  {myMember && (
                    <span className="text-xs">
                      {' · '}Membro desde {formatDateMs(myMember.joinedAtMs)}
                    </span>
                  )}
                </p>
                {(identity.contactEmail || identity.contactPhone) && !isEditing && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant">
                    {identity.contactEmail && (
                      <a
                        href={`mailto:${identity.contactEmail}`}
                        className="inline-flex items-center gap-1 text-on-surface-variant hover:text-primary"
                      >
                        <MaterialIcon name="mail" className="gov-icon-xs" />
                        <span>{identity.contactEmail}</span>
                      </a>
                    )}
                    {identity.contactPhone && (
                      <a
                        href={`tel:${identity.contactPhone}`}
                        className="inline-flex items-center gap-1 text-on-surface-variant hover:text-primary"
                      >
                        <MaterialIcon name="chat" className="gov-icon-xs" />
                        <span>{identity.contactPhone}</span>
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>

            {isEditing && (
              <div className="mt-1 flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface-muted/40 p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleAvatarSelected}
                  />
                  <Button
                    type="button"
                    variant="outlined"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <MaterialIcon name="image" className="gov-icon-xs" />
                    {identity.avatarSha256 || pendingPreviewUrl ? 'Trocar foto' : 'Adicionar foto'}
                  </Button>
                  {(identity.avatarSha256 || pendingPreviewUrl) && !removeAvatar && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => {
                        setPendingAvatarFile(null);
                        if (pendingPreviewUrl) {
                          URL.revokeObjectURL(pendingPreviewUrl);
                          setPendingPreviewUrl(null);
                        }
                        setRemoveAvatar(true);
                      }}
                    >
                      Remover foto
                    </Button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Nome de exibição">
                    <Input
                      value={nameInput}
                      maxLength={64}
                      placeholder="Seu nome"
                      onChange={(e) => setNameInput(e.target.value)}
                    />
                  </Field>
                  <Field label="E-mail (opcional)">
                    <Input
                      type="email"
                      value={emailInput}
                      maxLength={120}
                      placeholder="voce@exemplo.com"
                      onChange={(e) => setEmailInput(e.target.value)}
                    />
                  </Field>
                  <Field label="Telefone (opcional)">
                    <Input
                      type="tel"
                      value={phoneInput}
                      maxLength={32}
                      placeholder="+55 11 99999-9999"
                      onChange={(e) => setPhoneInput(e.target.value)}
                    />
                  </Field>
                </div>

                <p className="m-0 text-xs text-on-surface-variant">
                  Nome, foto e contatos opcionais são publicados no protocolo (.memb) e ficam
                  visíveis para os membros da comunidade nos relays.
                </p>

                {communitiesCount > 1 && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-on-surface">
                    <input
                      type="checkbox"
                      checked={scopeAllCommunities}
                      onChange={(e) => setScopeAllCommunities(e.target.checked)}
                    />
                    <span>
                      Aplicar também nas outras {communitiesCount - 1} comunidade(s) em que
                      participo
                    </span>
                  </label>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={cancelEditing}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={isBusy || !nameInput.trim()}
                    onClick={() => void handleSaveProfile()}
                  >
                    {isBusy ? 'Salvando...' : 'Salvar perfil'}
                  </Button>
                </div>
              </div>
            )}

            {metricChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5">
                {metricChips.map((item) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1 text-xs text-on-surface-variant gov-tabular"
                  >
                    <MaterialIcon
                      name={item.icon}
                      filled={Boolean(item.filled)}
                      className="gov-icon-xs"
                    />
                    <strong className="font-semibold text-on-surface">{item.value}</strong>
                    <span>{item.label}</span>
                  </span>
                ))}
              </div>
            )}

            <details className="text-xs text-on-surface-variant">
              <summary className="cursor-pointer py-0.5 font-medium select-none">
                Identificador técnico (chave pública)
              </summary>
              <div className="mt-2 flex flex-col gap-2 border-l-2 border-outline-variant pl-3">
                <span className="mono block break-all text-[11px] text-on-surface">{myPubHex}</span>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Identidade criada em {formatDateMs(identity.createdAtMs)}</span>
                  <Button variant="outlined" size="sm" onClick={() => void copyPub()}>
                    <MaterialIcon
                      name={copiedId ? 'check' : 'content_copy'}
                      className="text-[16px]"
                    />
                    <span>{copiedId ? 'Copiado' : 'Copiar identificador'}</span>
                  </Button>
                </div>
              </div>
            </details>

            <IdentityBackupCard
              mode="profile"
              displayName={identity.displayName}
              isBusy={isBusy}
              onExportBackup={onExportIdentityBackup}
              onImportBackup={onImportIdentityBackup}
            />
          </section>

          {!projection ? (
            <div className="empty-state">
              <MaterialIcon name="person" />
              <h2 className="md-title-medium">Nenhuma comunidade ativa</h2>
              <p className="md-body-medium">
                Selecione ou entre em uma comunidade para acompanhar sua participação, propostas e
                histórico de picks.
              </p>
            </div>
          ) : (
            <section className="mt-1">
              <div
                className="home-filter-pills"
                style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
                role="tablist"
                aria-label="Sua atividade na comunidade"
              >
                {tabs.map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={
                        active ? 'home-filter-pill home-filter-pill--active' : 'home-filter-pill'
                      }
                      onClick={() => setActiveTab(tab.id)}
                    >
                      <span className="home-filter-pill__icon">
                        <MaterialIcon name={tab.icon} filled={active} />
                      </span>
                      <span
                        className={
                          tab.count === 0
                            ? 'home-filter-pill__badge home-filter-pill__badge--zero'
                            : 'home-filter-pill__badge'
                        }
                      >
                        {tab.count}
                      </span>
                      <span className="home-filter-pill__label">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {activeTab === 'picks' &&
                (myPicks.length === 0 ? (
                  <div className="empty-state">
                    <MaterialIcon name="pick" />
                    <h2 className="md-title-medium">Nenhum pick registrado</h2>
                    <p className="md-body-medium">
                      Seus picks em propostas, modelos, investimentos e regras aparecerão aqui.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col" role="list">
                    {myPicks.map((pick) => {
                      const meta = getPickMeta(pick);
                      const titleText = pick.targetTitle ?? meta.fallbackTitle;
                      const subjectTitle =
                        pick.kind === 'PROPOSAL' ? subjectTitleByScope.get(pick.scope) : null;
                      return (
                        <button
                          key={pick.docIdHex}
                          type="button"
                          role="listitem"
                          onClick={() => handleOpenPick(pick)}
                          title={meta.destinationHint}
                          className="flex min-h-13 w-full cursor-pointer items-center justify-between gap-3 border-0 border-b border-outline-variant/50 bg-transparent px-1 py-3 text-left transition-colors hover:bg-surface-subtle"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={meta.variant}>{meta.label}</Badge>
                              <span className="truncate text-sm font-medium text-on-surface">
                                {titleText}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-on-surface-variant gov-tabular">
                              {subjectTitle && <span className="truncate">#{subjectTitle}</span>}
                              {subjectTitle && <span aria-hidden="true">·</span>}
                              <span>{new Date(pick.timestampMs).toLocaleDateString('pt-BR')}</span>
                            </div>
                          </div>
                          <MaterialIcon
                            name="chevron_right"
                            className="shrink-0 text-[18px] text-on-surface-variant"
                          />
                        </button>
                      );
                    })}
                  </div>
                ))}

              {activeTab === 'proposals' &&
                (myProposals.length === 0 ? (
                  <div className="empty-state">
                    <MaterialIcon name="description" />
                    <h2 className="md-title-medium">Nenhuma proposta publicada</h2>
                    <p className="md-body-medium">
                      As propostas que você publicar nesta comunidade ficarão listadas aqui para
                      acompanhamento rápido.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col" role="list">
                    {myProposals.map((proposal) => {
                      const statusBadge = getProposalBadge(proposal);
                      const subjectTitle = subjectTitleByScope.get(proposal.scope);
                      return (
                        <button
                          key={proposal.docIdHex}
                          type="button"
                          role="listitem"
                          onClick={() => onOpenProposal(proposal.scope, proposal.docIdHex)}
                          className="flex min-h-13 w-full cursor-pointer items-center justify-between gap-3 border-0 border-b border-outline-variant/50 bg-transparent px-1 py-3 text-left transition-colors hover:bg-surface-subtle"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                              <span className="truncate text-sm font-medium text-on-surface">
                                {proposal.title}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-on-surface-variant gov-tabular">
                              {subjectTitle && <span className="truncate">#{subjectTitle}</span>}
                              {subjectTitle && <span aria-hidden="true">·</span>}
                              <span>
                                {proposal.pickCount} {proposal.pickCount === 1 ? 'pick' : 'picks'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {new Date(proposal.timestampMs).toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                          </div>
                          <MaterialIcon
                            name="chevron_right"
                            className="shrink-0 text-[18px] text-on-surface-variant"
                          />
                        </button>
                      );
                    })}
                  </div>
                ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
