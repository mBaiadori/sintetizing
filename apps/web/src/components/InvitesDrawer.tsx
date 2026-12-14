import { bytesToHex } from '@noble/hashes/utils';
import type { CommunityProjection } from '@sintetizing/domain';
import {
  decodeInviteCode,
  extractInviteCodesFromText,
  mergeInviteCodes,
} from '@sintetizing/network';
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
  readonly onEndorseInvite: (inviteCode: string | readonly string[]) => Promise<void>;
  readonly onCombineGeneratedInvite?:
    ((inviteCodes: string | readonly string[]) => Promise<void>) | undefined;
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
  onCombineGeneratedInvite,
}: InvitesDrawerProps) {
  const [endorseInput, setEndorseInput] = useState('');
  const [combineInputs, setCombineInputs] = useState<string[]>(['']);
  const [showCombineForm, setShowCombineForm] = useState(false);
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
  const [showAllEndorsers, setShowAllEndorsers] = useState(false);
  const [endorserSearchQuery, setEndorserSearchQuery] = useState('');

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
    setShowCombineForm(false);
    setEndorseInput('');
    setCombineInputs(['']);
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
  const requiredEndorsements = inviteRules?.requiredEndorsementsEffective ?? 0;
  const configuredEndorsements = inviteRules?.requiredEndorsementsConfigured ?? 1;
  const availableEndorsers = useMemo(() => {
    return (projection?.members ?? []).filter(
      (m) => m.status === 'ACTIVE' && m.pubHex !== myPubHex,
    );
  }, [myPubHex, projection?.members]);

  const generatedInviteMeta = useMemo(() => {
    if (!generatedInviteCode) return null;
    try {
      const decoded = decodeInviteCode(generatedInviteCode);
      const proof = parseInviteProof(decoded.proofBytes);
      const endorserHexs = (decoded.endorsements ?? []).map((bytes) =>
        bytesToHex(bytes.subarray(0, 32)),
      );
      return {
        inviterHex: bytesToHex(proof.inviterPub),
        endorserHexs,
        endorsementCount: endorserHexs.length,
        expiresAtMs: proof.expiresAtMs,
      };
    } catch {
      return {
        inviterHex: null,
        endorserHexs: [] as string[],
        endorsementCount: 0,
        expiresAtMs: null,
      };
    }
  }, [generatedInviteCode]);

  const endorsePreview = useMemo(() => {
    const trimmed = endorseInput.trim();
    if (!trimmed) return { error: null, count: 0 };
    try {
      const extracted = extractInviteCodesFromText(trimmed);
      const decoded = mergeInviteCodes(extracted.length > 0 ? extracted : [trimmed]);
      if (decoded.communityId !== communityId) {
        return { error: 'Este convite pertence a outra comunidade.', count: 0 };
      }
      const parsed = parseInviteProof(decoded.proofBytes);
      if (parsed.expiresAtMs < Date.now()) {
        return { error: 'Este convite já expirou.', count: 0 };
      }
      if (bytesToHex(parsed.inviterPub) === myPubHex) {
        return {
          error:
            'Você é o padrinho deste convite. Se quiser juntar assinaturas de colegas, use "Juntar endossos" no convite gerado.',
          count: 0,
        };
      }
      const endorsers = (decoded.endorsements ?? []).map((b) => bytesToHex(b.subarray(0, 32)));
      if (endorsers.includes(myPubHex)) {
        return { error: 'Você já co-assinou este convite.', count: endorsers.length };
      }
      return { error: null, count: endorsers.length };
    } catch (err: unknown) {
      return {
        error: err instanceof Error ? err.message : 'Código de convite inválido.',
        count: 0,
      };
    }
  }, [communityId, endorseInput, myPubHex]);
  const endorseValidationError = endorsePreview.error;

  const combineValidationError = useMemo(() => {
    const rawCodes = combineInputs.flatMap((text) => extractInviteCodesFromText(text));
    if (combineInputs.every((v) => !v.trim())) {
      return null;
    }
    if (rawCodes.length === 0) {
      return 'Cole ao menos um código stze-inv:... válido.';
    }
    try {
      const merged = mergeInviteCodes(
        generatedInviteCode ? [generatedInviteCode, ...rawCodes] : rawCodes,
      );
      if (merged.communityId !== communityId) {
        return 'Os códigos não pertencem a esta comunidade.';
      }
      return null;
    } catch (err: unknown) {
      return err instanceof Error ? err.message : 'Códigos incompatíveis para combinação.';
    }
  }, [combineInputs, communityId, generatedInviteCode]);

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
          !m.endorsedByPubHexs.includes(selectedInviteMemberHex)
        ) {
          return false;
        }
        if (inviteFilter === 'sponsored' && m.invitedByPubHex !== inviteFilterTargetHex) {
          return false;
        }
        if (inviteFilter === 'endorsed' && !m.endorsedByPubHexs.includes(inviteFilterTargetHex)) {
          return false;
        }
        if (
          inviteFilter === 'mine' &&
          m.invitedByPubHex !== inviteFilterTargetHex &&
          !m.endorsedByPubHexs.includes(inviteFilterTargetHex)
        ) {
          return false;
        }
        if (!normalizedInviteSearch) return true;
        const invitedName = (m.displayName ?? m.pubHex).toLowerCase();
        const sponsorName = m.invitedByPubHex
          ? (memberNameByHex.get(m.invitedByPubHex) ?? m.invitedByPubHex).toLowerCase()
          : '';
        const endorsersText = m.endorsedByPubHexs
          .map((hex) => memberNameByHex.get(hex) ?? hex)
          .join(' ')
          .toLowerCase();
        return (
          invitedName.includes(normalizedInviteSearch) ||
          sponsorName.includes(normalizedInviteSearch) ||
          endorsersText.includes(normalizedInviteSearch)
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

  const handleCombineSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onCombineGeneratedInvite || combineValidationError) return;
    const rawCodes = combineInputs.flatMap((text) => extractInviteCodesFromText(text));
    if (rawCodes.length === 0) return;
    await onCombineGeneratedInvite(rawCodes);
    setCombineInputs(['']);
    setShowCombineForm(false);
  };

  const generatedEndorsementCount = generatedInviteMeta?.endorsementCount ?? 0;
  const generatedNeedsMore = requiredEndorsements > generatedEndorsementCount;
  const missingEndorsementsCount = Math.max(0, requiredEndorsements - generatedEndorsementCount);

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
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container/50 p-3 text-xs text-on-surface-variant">
                  <div className="mb-1.5 font-semibold text-on-surface">
                    Como funcionam os convites nesta comunidade
                  </div>
                  <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
                    <li>
                      <strong>Quem convida:</strong>{' '}
                      {isFounderOnly
                        ? 'apenas o fundador pode gerar convites.'
                        : 'qualquer membro ativo pode apadrinhar um novo participante.'}
                    </li>
                    {!isFounderOnly && (
                      <li>
                        <strong>Fase inicial:</strong> até{' '}
                        <strong>{inviteRules.bootstrapMaxMembers}</strong> membros ativos, basta a
                        assinatura do padrinho.
                      </li>
                    )}
                    {!isFounderOnly && (
                      <li>
                        <strong>Endossos configurados:</strong>{' '}
                        {configuredEndorsements === 0
                          ? 'nenhum endosso adicional exigido.'
                          : `${configuredEndorsements} endosso(s) de outros membros ativos após a fase inicial.`}
                        {inviteRules.requiresEndorsement &&
                          requiredEndorsements < configuredEndorsements && (
                            <>
                              {' '}
                              (Ajustado automaticamente para <strong>
                                {requiredEndorsements}
                              </strong>{' '}
                              porque há {activeMembersCount} membros ativos disponíveis no momento.)
                            </>
                          )}
                      </li>
                    )}
                    {!isFounderOnly && inviteRules.requiresEndorsement && (
                      <li>
                        <strong>Rodízio:</strong> quem convidou aguarda{' '}
                        {inviteRules.rotationWindowSize} entrada(s) antes de gerar outro convite,
                        mas continua podendo endossar convites de colegas.
                      </li>
                    )}
                  </ul>
                </div>
              )}

              {projection && isMyMemberActive && !isFounderOnly && requiredEndorsements > 0 && (
                <div className="rounded-[var(--radius-sm)] border border-outline-variant/60 bg-surface-container/50 px-3 py-2.5 text-xs">
                  {availableEndorsers.length > 0 ? (
                    (() => {
                      const normalizedQuery = endorserSearchQuery.trim().toLowerCase();
                      const filteredEndorsers = normalizedQuery
                        ? availableEndorsers.filter((m) => {
                            const label = (m.displayName ?? shortHex(m.pubHex)).toLowerCase();
                            return label.includes(normalizedQuery);
                          })
                        : availableEndorsers;
                      const visibleEndorsers =
                        showAllEndorsers || normalizedQuery
                          ? filteredEndorsers
                          : filteredEndorsers.slice(0, 3);
                      const hasMore = availableEndorsers.length > 3;

                      return (
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-on-surface-variant">
                              Disponíveis para endossar agora ({availableEndorsers.length})
                            </span>
                            {hasMore && (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowAllEndorsers((prev) => {
                                    if (prev) setEndorserSearchQuery('');
                                    return !prev;
                                  });
                                }}
                                className="text-[11px] font-medium text-primary hover:underline"
                              >
                                {showAllEndorsers
                                  ? 'Mostrar menos'
                                  : `Ver todos (${availableEndorsers.length})`}
                              </button>
                            )}
                          </div>

                          {showAllEndorsers && hasMore && (
                            <div className="relative">
                              <MaterialIcon
                                name="search"
                                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[14px] text-on-surface-variant"
                              />
                              <input
                                type="text"
                                value={endorserSearchQuery}
                                onChange={(e) => setEndorserSearchQuery(e.target.value)}
                                placeholder="Buscar por nome..."
                                aria-label="Buscar participante disponível para endossar"
                                className="w-full rounded-[var(--radius-sm)] border border-outline-variant/70 bg-surface py-1 pl-7 pr-2.5 text-xs text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none"
                              />
                            </div>
                          )}

                          {visibleEndorsers.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 leading-relaxed text-on-surface">
                              {visibleEndorsers.map((m, idx) => {
                                const label = m.displayName ?? shortHex(m.pubHex);
                                return (
                                  <span
                                    key={m.pubHex}
                                    className="inline-flex items-center gap-2 text-xs font-medium"
                                  >
                                    {idx > 0 && (
                                      <span
                                        aria-hidden="true"
                                        className="text-on-surface-variant/45 select-none"
                                      >
                                        ·
                                      </span>
                                    )}
                                    <span>{label}</span>
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-on-surface-variant">
                              Nenhum participante encontrado.
                            </span>
                          )}
                        </div>
                      );
                    })()
                  ) : (
                    <span className="text-on-surface-variant">
                      Nenhum outro membro ativo disponível para endossar no momento.
                    </span>
                  )}
                </div>
              )}

              {showGeneratedInvite && generatedInviteCode && (
                <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-on-surface">
                          {requiredEndorsements === 0
                            ? 'Convite pronto'
                            : generatedNeedsMore
                              ? `Convite com ${generatedEndorsementCount} de ${requiredEndorsements} endosso(s)`
                              : `Convite endossado (${generatedEndorsementCount}/${requiredEndorsements})`}
                        </span>
                        <span className={`chip ${generatedNeedsMore ? '' : 'chip--stze'}`}>
                          {generatedNeedsMore
                            ? `Falta(m) ${missingEndorsementsCount}`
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

                  {generatedInviteMeta && generatedInviteMeta.endorserHexs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-on-surface-variant">
                      <span>Endossado por:</span>
                      {generatedInviteMeta.endorserHexs.map((hex) => (
                        <span
                          key={hex}
                          className="rounded-full bg-surface-container px-2 py-0.5 text-[11px] font-medium text-on-surface"
                        >
                          {memberNameByHex.get(hex) ?? shortHex(hex)}
                        </span>
                      ))}
                    </div>
                  )}

                  {generatedNeedsMore && (
                    <div
                      className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-warning/40 bg-warning-container px-3 py-2 text-xs font-medium text-on-warning-container"
                      role="status"
                    >
                      <MaterialIcon name="warning" className="gov-icon-xs mt-0.5 shrink-0" />
                      <span>
                        Falta(m) {missingEndorsementsCount} endosso(s): envie este código para{' '}
                        {missingEndorsementsCount === 1
                          ? 'um membro disponível co-assinar'
                          : 'membros disponíveis co-assinarem'}{' '}
                        antes de compartilhar com o convidado.
                      </span>
                    </div>
                  )}

                  {onCombineGeneratedInvite && !isFounderOnly && (
                    <div className="flex flex-col gap-2 border-t border-outline-variant/50 pt-2">
                      <button
                        type="button"
                        className="btn btn--xs btn--ghost self-start"
                        onClick={() => setShowCombineForm((prev) => !prev)}
                        aria-expanded={showCombineForm}
                      >
                        <MaterialIcon name="published_with_changes" className="gov-icon-xs" />
                        <span>
                          {showCombineForm
                            ? 'Ocultar combinação de endossos'
                            : 'Juntar códigos devolvidos por colegas'}
                        </span>
                      </button>

                      {showCombineForm && (
                        <form
                          className="flex flex-col gap-2"
                          onSubmit={(e) => void handleCombineSubmit(e)}
                        >
                          <p className="m-0 text-xs text-on-surface-variant">
                            Se mais de uma pessoa endossou este convite ao mesmo tempo, cole os
                            códigos devolvidos para somar todas as assinaturas.
                          </p>
                          {combineInputs.map((val, idx) => (
                            <div key={idx} className="flex items-start gap-1.5">
                              <textarea
                                className="textarea mono min-h-[56px] flex-1"
                                value={val}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setCombineInputs((prev) =>
                                    prev.map((item, i) => (i === idx ? nextVal : item)),
                                  );
                                }}
                                placeholder={`Código endossado #${idx + 1} (stze-inv:...)`}
                                aria-label={`Código endossado ${idx + 1}`}
                              />
                              {combineInputs.length > 1 && (
                                <button
                                  type="button"
                                  className="icon-btn shrink-0"
                                  onClick={() =>
                                    setCombineInputs((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  title="Remover campo"
                                  aria-label="Remover campo"
                                >
                                  <MaterialIcon name="close" className="gov-icon-xs" />
                                </button>
                              )}
                            </div>
                          ))}
                          {combineValidationError && (
                            <div
                              className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-error/60 bg-warning-container px-3 py-2 text-xs font-medium text-error"
                              role="alert"
                            >
                              <MaterialIcon name="error" className="gov-icon-xs mt-0.5 shrink-0" />
                              <span>{combineValidationError}</span>
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              className="btn btn--xs btn--outlined"
                              onClick={() => setCombineInputs((prev) => [...prev, ''])}
                            >
                              <MaterialIcon name="add" className="gov-icon-xs" />
                              <span>Outro código</span>
                            </button>
                            <button
                              type="submit"
                              className="btn btn--xs btn--tonal"
                              disabled={
                                busy ||
                                combineInputs.every((v) => !v.trim()) ||
                                Boolean(combineValidationError)
                              }
                            >
                              <MaterialIcon name="published_with_changes" className="gov-icon-xs" />
                              <span>Combinar assinaturas</span>
                            </button>
                          </div>
                        </form>
                      )}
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
                      placeholder="Cole aqui o código de convite enviado pelo padrinho (ou já parcialmente endossado)"
                    />
                    {endorseInput.trim() && !endorseValidationError && (
                      <p className="mt-1.5 text-xs text-on-surface-variant">
                        Assinaturas atuais neste código: {endorsePreview.count}
                        {requiredEndorsements > 0 ? ` de ${requiredEndorsements}` : ''} (será
                        adicionada a sua).
                      </p>
                    )}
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
                      const endorserNames = m.endorsedByPubHexs.map(
                        (hex) => memberNameByHex.get(hex) ?? shortHex(hex),
                      );
                      const endorserSummary = endorserNames.join(', ');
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
                                {endorserSummary && (
                                  <span
                                    className="inline-flex items-center gap-1"
                                    title={`Co-assinado por ${endorserSummary}`}
                                  >
                                    <span aria-hidden="true">✓</span>
                                    <span className="truncate">{endorserSummary}</span>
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
                              {endorserSummary && (
                                <span className="inline-flex items-center gap-1.5">
                                  <MaterialIcon name="verified_user" className="gov-icon-xs" />
                                  <span>
                                    Co-assinado por <strong>{endorserSummary}</strong>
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
