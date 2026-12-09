import type { CommunityProjection } from '@sintetizing/domain';
import { decodeInviteCode } from '@sintetizing/network';
import { InvitePolicy, parseInviteProof } from '@sintetizing/wire';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { formatDateMs, getInitials, shortHex } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';

export interface InvitesDrawerProps {
  readonly open: boolean;
  readonly communityId: string;
  readonly myPubHex: string;
  readonly projection: CommunityProjection | null;
  readonly generatedInviteCode: string | null;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onGenerateInvite: () => Promise<void>;
  readonly onEndorseInvite: (inviteCode: string) => Promise<void>;
}

function copyText(text: string): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    void navigator.clipboard.writeText(text);
  }
}

export function InvitesDrawer({
  open,
  communityId,
  myPubHex,
  projection,
  generatedInviteCode,
  busy,
  onClose,
  onGenerateInvite,
  onEndorseInvite,
}: InvitesDrawerProps) {
  const [endorseInput, setEndorseInput] = useState('');
  const [inviteSearchQuery, setInviteSearchQuery] = useState('');
  const [inviteFilter, setInviteFilter] = useState<'all' | 'mine' | 'sponsored' | 'endorsed'>(
    'all',
  );
  const [showInviteFilterModal, setShowInviteFilterModal] = useState(false);
  const [selectedInviteMemberHex, setSelectedInviteMemberHex] = useState<string | null>(null);
  const [showInviteMemberDropdown, setShowInviteMemberDropdown] = useState(false);
  const [inviteMemberDropdownQuery, setInviteMemberDropdownQuery] = useState('');
  const [expandedInvitePubHex, setExpandedInvitePubHex] = useState<string | null>(null);
  const [showInviteRulesInfo, setShowInviteRulesInfo] = useState(false);
  const [showGeneratedInvite, setShowGeneratedInvite] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [showEndorseForm, setShowEndorseForm] = useState(false);

  useEffect(() => {
    setInviteSearchQuery('');
    setInviteFilter('all');
    setShowInviteFilterModal(false);
    setSelectedInviteMemberHex(null);
    setShowInviteMemberDropdown(false);
    setInviteMemberDropdownQuery('');
    setExpandedInvitePubHex(null);
    setShowInviteRulesInfo(false);
    setShowGeneratedInvite(false);
    setShowEndorseForm(false);
    setEndorseInput('');
  }, [communityId]);

  useEffect(() => {
    if (generatedInviteCode) {
      setShowGeneratedInvite(true);
      setCopiedInvite(false);
    }
  }, [generatedInviteCode]);

  const activeConfig = projection?.activeConfig ?? null;
  const activeMembersCount = projection?.activeMemberCount ?? 0;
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
  const availableEndorsers = useMemo(() => {
    const cooldownSet = new Set(inviteRules?.cooldownInviterPubs ?? []);
    return (projection?.members ?? []).filter(
      (m) => m.status === 'ACTIVE' && m.pubHex !== myPubHex && !cooldownSet.has(m.pubHex),
    );
  }, [inviteRules?.cooldownInviterPubs, myPubHex, projection?.members]);

  const generatedInviteMeta = useMemo(() => {
    if (!generatedInviteCode) return null;
    try {
      const decoded = decodeInviteCode(generatedInviteCode);
      const proof = parseInviteProof(decoded.proofBytes);
      return {
        hasEndorsement: decoded.endorsementBytes !== undefined,
        expiresAtMs: proof.expiresAtMs,
      };
    } catch {
      return { hasEndorsement: false, expiresAtMs: null };
    }
  }, [generatedInviteCode]);

  const endorseValidationError = useMemo(() => {
    const trimmed = endorseInput.trim();
    if (!trimmed) return null;
    if (generatedInviteCode && trimmed === generatedInviteCode.trim()) {
      return 'Você não pode co-assinar um convite gerado por você mesmo. Envie este código para outro membro ativo co-assinar.';
    }
    try {
      const decoded = decodeInviteCode(trimmed);
      if (decoded.communityId !== communityId) {
        return 'Este convite pertence a outra comunidade.';
      }
      if (decoded.endorsementBytes !== undefined) {
        return 'Este convite já possui dupla assinatura.';
      }
      const parsed = parseInviteProof(decoded.proofBytes);
      if (parsed.expiresAtMs < Date.now()) {
        return 'Este convite já expirou.';
      }
      return null;
    } catch {
      return 'Código de convite inválido.';
    }
  }, [communityId, endorseInput, generatedInviteCode]);

  const memberNameByHex = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of projection?.members ?? []) {
      map.set(m.pubHex, m.displayName ?? shortHex(m.pubHex));
    }
    return map;
  }, [projection?.members]);

  const inviteHistory = useMemo(
    () =>
      (projection?.members ?? [])
        .filter((m) => m.invitedByPubHex !== null)
        .sort((a, b) => b.joinedAtMs - a.joinedAtMs),
    [projection?.members],
  );

  const normalizedInviteSearch = inviteSearchQuery.trim().toLowerCase();
  const inviteFilterTargetHex = selectedInviteMemberHex ?? myPubHex;
  const filteredInviteHistory = useMemo(
    () =>
      inviteHistory.filter((m) => {
        if (
          selectedInviteMemberHex &&
          inviteFilter === 'all' &&
          m.pubHex !== selectedInviteMemberHex &&
          m.invitedByPubHex !== selectedInviteMemberHex &&
          m.endorsedByPubHex !== selectedInviteMemberHex
        ) {
          return false;
        }
        if (inviteFilter === 'sponsored' && m.invitedByPubHex !== inviteFilterTargetHex) {
          return false;
        }
        if (inviteFilter === 'endorsed' && m.endorsedByPubHex !== inviteFilterTargetHex) {
          return false;
        }
        if (
          inviteFilter === 'mine' &&
          m.invitedByPubHex !== inviteFilterTargetHex &&
          m.endorsedByPubHex !== inviteFilterTargetHex
        ) {
          return false;
        }
        if (!normalizedInviteSearch) return true;
        const invitedName = (m.displayName ?? m.pubHex).toLowerCase();
        const sponsorName = m.invitedByPubHex
          ? (memberNameByHex.get(m.invitedByPubHex) ?? m.invitedByPubHex).toLowerCase()
          : '';
        const endorserName = m.endorsedByPubHex
          ? (memberNameByHex.get(m.endorsedByPubHex) ?? m.endorsedByPubHex).toLowerCase()
          : '';
        return (
          invitedName.includes(normalizedInviteSearch) ||
          sponsorName.includes(normalizedInviteSearch) ||
          endorserName.includes(normalizedInviteSearch)
        );
      }),
    [
      inviteFilter,
      inviteFilterTargetHex,
      inviteHistory,
      memberNameByHex,
      normalizedInviteSearch,
      selectedInviteMemberHex,
    ],
  );

  if (!open) {
    return null;
  }

  const handleEndorseSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!endorseInput.trim() || endorseValidationError) return;
    await onEndorseInvite(endorseInput);
    setEndorseInput('');
  };

  return (
    <>
      <div
        className="detail-drawer-backdrop"
        role="presentation"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <aside
          className="detail-drawer workshop-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="Convites"
        >
          <header className="detail-drawer__header">
            <div className="detail-drawer__context">
              <MaterialIcon name="person_add" />
              <span className="detail-drawer__subject">Convites</span>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Fechar"
              title="Fechar"
            >
              <MaterialIcon name="close" />
            </button>
          </header>

          <div className="workshop-sheet__body overflow-y-auto">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={`btn btn--sm ${showGeneratedInvite && generatedInviteCode ? 'btn--tonal' : 'btn--primary'}`}
                    onClick={() => {
                      if (generatedInviteCode) {
                        setShowGeneratedInvite((prev) => !prev);
                      } else {
                        void onGenerateInvite();
                      }
                    }}
                    aria-expanded={Boolean(generatedInviteCode && showGeneratedInvite)}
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
                  {projection && isMyMemberActive && !isFounderOnly && (
                    <button
                      type="button"
                      className={`btn btn--sm ${showEndorseForm ? 'btn--tonal' : 'btn--outlined'}`}
                      onClick={() => setShowEndorseForm((prev) => !prev)}
                      aria-expanded={showEndorseForm}
                      disabled={busy}
                    >
                      <MaterialIcon name="verified_user" />
                      <span>Validar convite</span>
                    </button>
                  )}
                </div>
                {projection && inviteRules && (
                  <button
                    type="button"
                    className={`icon-btn${showInviteRulesInfo ? ' is-active' : ''}`}
                    onClick={() => setShowInviteRulesInfo((prev) => !prev)}
                    aria-expanded={showInviteRulesInfo}
                    title="Regras de convite e elegibilidade"
                    aria-label="Regras de convite e elegibilidade"
                  >
                    <MaterialIcon name="info" />
                  </button>
                )}
              </div>

              {projection && !canGenerateInvite && (
                <div
                  className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-warning/40 bg-warning-container px-3 py-2 text-xs font-medium text-on-warning-container"
                  role="status"
                >
                  <MaterialIcon name="warning" className="gov-icon-xs mt-0.5 shrink-0" />
                  <span>
                    {!isMyMemberActive
                      ? 'Apenas membros ativos podem gerar convites.'
                      : isFounderBlocked
                        ? 'A política atual permite convites somente do fundador.'
                        : 'Você está em espera na rotação: aguarde outro membro apadrinhar antes de gerar um novo convite.'}
                  </span>
                </div>
              )}

              {showInviteRulesInfo && projection && inviteRules && (
                <div className="kv-strip">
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
                      <span className="md-label-medium mt-1">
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

              {showGeneratedInvite && generatedInviteCode && (
                <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-on-surface">
                          {generatedInviteMeta?.hasEndorsement
                            ? 'Convite endossado'
                            : inviteRules?.requiresEndorsement
                              ? 'Convite gerado (1/2 assinaturas)'
                              : 'Convite pronto'}
                        </span>
                        <span
                          className={`chip ${
                            inviteRules?.requiresEndorsement && !generatedInviteMeta?.hasEndorsement
                              ? ''
                              : 'chip--stze'
                          }`}
                        >
                          {inviteRules?.requiresEndorsement && !generatedInviteMeta?.hasEndorsement
                            ? 'Aguarda co-assinatura'
                            : 'Pronto para uso'}
                        </span>
                      </div>
                      {generatedInviteMeta?.expiresAtMs && (
                        <p className="mt-0.5 text-xs text-on-surface-variant">
                          Uso único · Válido até {formatDateMs(generatedInviteMeta.expiresAtMs)}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => void onGenerateInvite()}
                        disabled={busy || !canGenerateInvite}
                        title="Gerar novo código"
                        aria-label="Gerar novo código"
                      >
                        <MaterialIcon name="refresh" className="gov-icon-sm" />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setShowGeneratedInvite(false)}
                        title="Fechar"
                        aria-label="Fechar convite gerado"
                      >
                        <MaterialIcon name="close" className="gov-icon-sm" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface-container px-3 py-2">
                    <code className="mono min-w-0 flex-1 truncate text-xs text-on-surface">
                      {generatedInviteCode}
                    </code>
                    <button
                      type="button"
                      className="btn btn--sm btn--tonal shrink-0"
                      onClick={() => {
                        copyText(generatedInviteCode);
                        setCopiedInvite(true);
                        window.setTimeout(() => setCopiedInvite(false), 2000);
                      }}
                    >
                      <MaterialIcon
                        name={copiedInvite ? 'check' : 'content_copy'}
                        className="gov-icon-xs"
                      />
                      <span>{copiedInvite ? 'Copiado' : 'Copiar'}</span>
                    </button>
                  </div>

                  {inviteRules?.requiresEndorsement && !generatedInviteMeta?.hasEndorsement && (
                    <div className="flex flex-col gap-2">
                      <div
                        className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-warning/40 bg-warning-container px-3 py-2 text-xs font-medium text-on-warning-container"
                        role="status"
                      >
                        <MaterialIcon name="warning" className="gov-icon-xs mt-0.5 shrink-0" />
                        <span>
                          Falta 1 assinatura: envie este código para outro membro ativo co-assinar
                          antes de compartilhar com o convidado.
                        </span>
                      </div>

                      <div className="rounded-[var(--radius-sm)] border border-outline-variant/60 bg-surface-container/50 px-3 py-2 text-xs">
                        {availableEndorsers.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-on-surface-variant">
                              Disponíveis na rotação ({availableEndorsers.length}):
                            </span>
                            {availableEndorsers.slice(0, 3).map((m) => {
                              const label = m.displayName ?? shortHex(m.pubHex);
                              return (
                                <span
                                  key={m.pubHex}
                                  className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface px-2 py-0.5 text-[11px] font-medium text-on-surface"
                                >
                                  <span
                                    className="member-avatar h-4 w-4 text-[9px]"
                                    aria-hidden="true"
                                  >
                                    {getInitials(label)}
                                  </span>
                                  <span>{label}</span>
                                </span>
                              );
                            })}
                            {availableEndorsers.length > 3 && (
                              <span className="text-[11px] text-on-surface-variant">
                                +{availableEndorsers.length - 3}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-on-surface-variant">
                            Nenhum membro ativo disponível fora da rotação no momento.
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {showEndorseForm && projection && isMyMemberActive && !isFounderOnly && (
                <form
                  className="rounded-[var(--radius-md)] border border-outline-variant bg-surface p-3.5"
                  onSubmit={(e) => void handleEndorseSubmit(e)}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <label
                      htmlFor="members-endorse-code"
                      className="text-sm font-semibold text-on-surface"
                    >
                      Validar convite de outro membro
                    </label>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setShowEndorseForm(false)}
                      title="Fechar"
                      aria-label="Fechar validação de convite"
                    >
                      <MaterialIcon name="close" className="gov-icon-sm" />
                    </button>
                  </div>
                  <div className="field mb-2.5!">
                    <textarea
                      id="members-endorse-code"
                      className="textarea mono"
                      value={endorseInput}
                      onChange={(e) => setEndorseInput(e.target.value)}
                      placeholder="Cole aqui o código de convite enviado pelo padrinho"
                    />
                    {endorseValidationError && (
                      <div
                        className="mt-2 flex items-start gap-2 rounded-[var(--radius-sm)] border border-error/60 bg-warning-container px-3 py-2 text-xs font-medium text-error"
                        role="alert"
                      >
                        <MaterialIcon name="error" className="gov-icon-xs mt-0.5 shrink-0" />
                        <span>{endorseValidationError}</span>
                      </div>
                    )}
                  </div>
                  <button
                    type="submit"
                    className="btn btn--sm btn--tonal"
                    disabled={busy || !endorseInput.trim() || Boolean(endorseValidationError)}
                  >
                    <MaterialIcon name="verified_user" />
                    <span>Validar convite</span>
                  </button>
                </form>
              )}

              {inviteHistory.length > 0 && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="md-label-medium m-0">Histórico de convites aceitos</h3>
                    <span className="text-xs text-on-surface-variant gov-tabular">
                      {filteredInviteHistory.length}
                    </span>
                  </div>
                  <div className="relative flex items-center gap-1.5">
                    <input
                      type="search"
                      className="input min-w-0 flex-1"
                      value={inviteSearchQuery}
                      onChange={(e) => setInviteSearchQuery(e.target.value)}
                      placeholder="Buscar no histórico..."
                      aria-label="Buscar no histórico de convites"
                    />
                    <button
                      type="button"
                      className={`icon-btn shrink-0${selectedInviteMemberHex ? ' is-active' : ''}`}
                      onClick={() => setShowInviteMemberDropdown((prev) => !prev)}
                      aria-expanded={showInviteMemberDropdown}
                      title="Filtrar por membro"
                      aria-label="Filtrar por membro"
                    >
                      <MaterialIcon name="person_search" />
                    </button>
                    <button
                      type="button"
                      className={`icon-btn shrink-0${inviteFilter !== 'all' ? ' is-active' : ''}`}
                      onClick={() => setShowInviteFilterModal(true)}
                      title="Filtrar histórico de convites"
                      aria-label="Filtrar histórico de convites"
                    >
                      <MaterialIcon name="filter_list" />
                    </button>

                    {showInviteMemberDropdown && (
                      <div className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-[var(--radius-md)] border border-outline-variant bg-surface p-2 shadow-lg">
                        <input
                          type="search"
                          className="input mb-2"
                          value={inviteMemberDropdownQuery}
                          onChange={(e) => setInviteMemberDropdownQuery(e.target.value)}
                          placeholder="Buscar membro..."
                          aria-label="Buscar membro para filtrar"
                          autoFocus
                        />
                        <div className="flex max-h-52 flex-col gap-0.5 overflow-y-auto">
                          {selectedInviteMemberHex && (
                            <button
                              type="button"
                              className="flex items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-xs font-medium text-primary hover:bg-surface-container-low"
                              onClick={() => {
                                setSelectedInviteMemberHex(null);
                                setShowInviteMemberDropdown(false);
                                setInviteMemberDropdownQuery('');
                              }}
                            >
                              <MaterialIcon name="close" className="gov-icon-xs" />
                              <span>Limpar membro selecionado</span>
                            </button>
                          )}
                          {(projection?.members ?? [])
                            .filter((mem) => {
                              const q = inviteMemberDropdownQuery.trim().toLowerCase();
                              if (!q) return true;
                              const name = (mem.displayName ?? '').toLowerCase();
                              return name.includes(q) || mem.pubHex.toLowerCase().includes(q);
                            })
                            .map((mem) => {
                              const label = mem.displayName ?? shortHex(mem.pubHex);
                              const selected = selectedInviteMemberHex === mem.pubHex;
                              return (
                                <button
                                  key={mem.pubHex}
                                  type="button"
                                  className={`flex items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-xs transition-colors ${
                                    selected
                                      ? 'bg-primary/10 font-medium text-primary'
                                      : 'text-on-surface hover:bg-surface-container-low'
                                  }`}
                                  onClick={() => {
                                    setSelectedInviteMemberHex(selected ? null : mem.pubHex);
                                    setShowInviteMemberDropdown(false);
                                    setInviteMemberDropdownQuery('');
                                  }}
                                >
                                  <div
                                    className="member-avatar shrink-0 text-[10px]"
                                    aria-hidden="true"
                                  >
                                    {getInitials(label)}
                                  </div>
                                  <span className="min-w-0 flex-1 truncate">{label}</span>
                                  {selected && (
                                    <MaterialIcon name="check" className="gov-icon-sm" />
                                  )}
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                  {selectedInviteMemberHex && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className="chip chip--button"
                        onClick={() => setSelectedInviteMemberHex(null)}
                        title="Remover filtro de membro"
                      >
                        <span>
                          Membro:{' '}
                          {memberNameByHex.get(selectedInviteMemberHex) ??
                            shortHex(selectedInviteMemberHex)}
                        </span>
                        <MaterialIcon name="close" className="gov-icon-xs" />
                      </button>
                    </div>
                  )}
                  <div className="flex flex-col divide-y divide-outline-variant/40">
                    {filteredInviteHistory.map((m) => {
                      const invitedName = m.displayName ?? shortHex(m.pubHex);
                      const sponsorName = m.invitedByPubHex
                        ? (memberNameByHex.get(m.invitedByPubHex) ?? shortHex(m.invitedByPubHex))
                        : '—';
                      const endorserName = m.endorsedByPubHex
                        ? (memberNameByHex.get(m.endorsedByPubHex) ?? shortHex(m.endorsedByPubHex))
                        : null;
                      const isExpanded = expandedInvitePubHex === m.pubHex;
                      return (
                        <div
                          key={m.pubHex}
                          className={
                            isExpanded
                              ? 'flex flex-col rounded-[var(--radius-sm)] bg-surface-container/60'
                              : 'flex flex-col'
                          }
                        >
                          <button
                            type="button"
                            className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2 py-2 text-left text-xs hover:bg-surface-container/50"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedInvitePubHex(isExpanded ? null : m.pubHex)}
                          >
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="truncate font-medium text-on-surface">
                                {invitedName}
                              </span>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pl-1.5 text-on-surface-variant">
                                <span
                                  className="inline-flex items-center gap-1.5"
                                  title={`Convidado por ${sponsorName}`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className="-mt-1.5 inline-block h-3 w-2.5 shrink-0 rounded-bl-[4px] border-b border-l border-outline-variant"
                                  />
                                  <span className="truncate">{sponsorName}</span>
                                </span>
                                {endorserName && (
                                  <span
                                    className="inline-flex items-center gap-1"
                                    title={`Co-assinado por ${endorserName}`}
                                  >
                                    <span aria-hidden="true">✓</span>
                                    <span className="truncate">{endorserName}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                            <MaterialIcon
                              name={isExpanded ? 'expand_less' : 'expand_more'}
                              className="gov-icon-sm shrink-0 text-on-surface-variant"
                            />
                          </button>
                          {isExpanded && (
                            <div className="mx-2 mb-2 flex flex-col gap-1 rounded-[var(--radius-sm)] bg-surface-container px-3 py-2 text-xs text-on-surface-variant">
                              <span className="inline-flex items-center gap-1.5">
                                <MaterialIcon name="calendar_today" className="gov-icon-xs" />
                                <span>
                                  <strong>{invitedName}</strong> ingressou em{' '}
                                  {formatDateMs(m.joinedAtMs)}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <MaterialIcon name="person_add" className="gov-icon-xs" />
                                <span>
                                  Convidado por <strong>{sponsorName}</strong>
                                </span>
                              </span>
                              {endorserName && (
                                <span className="inline-flex items-center gap-1.5">
                                  <MaterialIcon name="verified_user" className="gov-icon-xs" />
                                  <span>
                                    Co-assinado por <strong>{endorserName}</strong>
                                  </span>
                                </span>
                              )}
                              <span className="mono text-[11px] opacity-80">
                                {shortHex(m.pubHex)}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {showInviteFilterModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowInviteFilterModal(false);
          }}
        >
          <div
            className="w-full max-w-xs rounded-[var(--radius-lg)] border border-outline-variant bg-surface p-4 shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-filter-title"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="invite-filter-title" className="md-title-medium m-0 text-on-surface">
                Filtrar convites
              </h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowInviteFilterModal(false)}
                aria-label="Fechar"
              >
                <MaterialIcon name="close" />
              </button>
            </div>
            <div className="flex flex-col gap-1">
              {(() => {
                const targetName = selectedInviteMemberHex
                  ? (memberNameByHex.get(selectedInviteMemberHex) ??
                    shortHex(selectedInviteMemberHex))
                  : null;
                return [
                  { value: 'all', label: 'Todos os convites' },
                  {
                    value: 'mine',
                    label: targetName
                      ? `De ${targetName} (fez ou co-assinou)`
                      : 'Meus (fiz ou co-assinei)',
                  },
                  {
                    value: 'sponsored',
                    label: targetName ? `Que ${targetName} fez` : 'Que eu fiz',
                  },
                  {
                    value: 'endorsed',
                    label: targetName ? `Que ${targetName} co-assinou` : 'Que eu co-assinei',
                  },
                ] as const;
              })().map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`flex items-center justify-between rounded-[var(--radius-md)] px-3 py-2 text-left text-sm transition-colors ${
                    inviteFilter === opt.value
                      ? 'bg-primary/10 font-medium text-primary'
                      : 'text-on-surface hover:bg-surface-container-low'
                  }`}
                  onClick={() => {
                    setInviteFilter(opt.value);
                    setShowInviteFilterModal(false);
                  }}
                >
                  <span>{opt.label}</span>
                  {inviteFilter === opt.value && (
                    <MaterialIcon name="check" className="gov-icon-sm" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
