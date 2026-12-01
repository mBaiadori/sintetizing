import type {
  CommunityProjection,
  InvestmentLedgerView,
  InvestmentView,
} from '@sintetizing/domain';
import { FormEvent, useMemo, useState } from 'react';
import type { CreateInvestmentInput } from '../hooks/useExplorer.js';
import { formatDateMs, getInitials, shortHex } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';

export interface InvestmentsViewProps {
  readonly myPubHex: string;
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onOpenCommunitySettings: () => void;
  readonly onSubmitInvestment: (input: CreateInvestmentInput) => Promise<string | null>;
  readonly onSupportInvestment: (docIdHex: string) => Promise<void>;
  readonly onWithdrawInvestmentSupport: (docIdHex: string) => Promise<void>;
}

const EMPTY_LEDGER: InvestmentLedgerView = {
  enabled: false,
  effectiveQuorumPct: 51,
  totalContributedUnits: 0,
  totalRedeemedUnits: 0,
  totalNetUnits: 0,
  investorCount: 0,
  approvedCount: 0,
  pendingCount: 0,
  shares: [],
  investments: [],
  timeline: [],
};

function formatSharePct(sharePct: number, shareBps: number): string {
  if (shareBps > 0 && shareBps % 100 === 0 && Math.abs(sharePct - shareBps / 100) < 0.001) {
    return `${(shareBps / 100).toFixed(0)}%`;
  }
  return `${sharePct.toFixed(2)}%`;
}

function statusChip(status: InvestmentView['status']): {
  readonly className: string;
  readonly label: string;
} {
  switch (status) {
    case 'APPROVED':
      return { className: 'chip chip--memb', label: 'Oficializado' };
    case 'PENDING':
      return { className: 'chip chip--stze', label: 'Em apoio' };
    case 'EXPIRED':
      return { className: 'chip chip--left', label: 'Expirado' };
    case 'INVALID_REDEMPTION':
      return { className: 'chip chip--left', label: 'Resgate inválido' };
    case 'SUPERSEDED':
      return { className: 'chip', label: 'Substituído' };
  }
}

export function InvestmentsView({
  myPubHex,
  communityTitle,
  projection,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onOpenCommunitySettings,
  onSubmitInvestment,
  onSupportInvestment,
  onWithdrawInvestmentSupport,
}: InvestmentsViewProps) {
  const ledger = projection?.investmentLedger ?? EMPTY_LEDGER;
  const members = projection?.members ?? [];

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [operation, setOperation] = useState<'CONTRIBUTION' | 'REDEMPTION'>('CONTRIBUTION');
  const [title, setTitle] = useState('');
  const [unitsInput, setUnitsInput] = useState('10');
  const [investorPubHex, setInvestorPubHex] = useState(myPubHex);
  const [deadlineDaysInput, setDeadlineDaysInput] = useState('');
  const [body, setBody] = useState('');
  const [revisingTarget, setRevisingTarget] = useState<InvestmentView | null>(null);

  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [showInactiveHistory, setShowInactiveHistory] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);

  const memberNameByPub = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      if (m.displayName) {
        map.set(m.pubHex, m.displayName);
      }
    }
    return map;
  }, [members]);

  const resolveName = (pubHex: string, fallback?: string | null): string =>
    memberNameByPub.get(pubHex) ?? fallback ?? shortHex(pubHex);

  const pendingInvestments = useMemo(
    () => ledger.investments.filter((item) => item.status === 'PENDING'),
    [ledger.investments],
  );

  const approvedInvestments = useMemo(
    () =>
      ledger.investments
        .filter((item) => item.status === 'APPROVED')
        .sort(
          (a, b) =>
            (b.approvedAtMs ?? b.timestampMs) - (a.approvedAtMs ?? a.timestampMs) ||
            b.docIdHex.localeCompare(a.docIdHex),
        ),
    [ledger.investments],
  );

  const archivedInvestments = useMemo(
    () =>
      ledger.investments.filter(
        (item) =>
          item.status === 'EXPIRED' ||
          item.status === 'SUPERSEDED' ||
          item.status === 'INVALID_REDEMPTION',
      ),
    [ledger.investments],
  );

  const openNewForm = () => {
    setRevisingTarget(null);
    setOperation('CONTRIBUTION');
    setTitle('');
    setUnitsInput('10');
    setInvestorPubHex(myPubHex);
    setDeadlineDaysInput('');
    setBody('');
    setShowCreateForm(true);
  };

  const openRevisionForm = (item: InvestmentView) => {
    setRevisingTarget(item);
    setOperation(item.operation);
    setTitle(item.title);
    setUnitsInput(String(item.units));
    setInvestorPubHex(item.investorPubHex);
    setDeadlineDaysInput('');
    setBody(item.body);
    setShowCreateForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const units = Number(unitsInput);
    if (!Number.isSafeInteger(units) || units < 1 || title.trim().length < 5) {
      return;
    }

    const parsedDays = Number(deadlineDaysInput.trim());
    const deadlineUnixSeconds =
      deadlineDaysInput.trim().length > 0 && Number.isFinite(parsedDays) && parsedDays > 0
        ? Math.floor(Date.now() / 1000 + parsedDays * 86_400)
        : undefined;

    const createdId = await onSubmitInvestment({
      title: title.trim(),
      body: body.trim(),
      operation,
      units,
      investorPubHex: investorPubHex || myPubHex,
      ...(revisingTarget ? { parentHashHex: revisingTarget.docIdHex } : {}),
      ...(deadlineUnixSeconds !== undefined ? { deadlineUnixSeconds } : {}),
    });

    if (createdId) {
      setShowCreateForm(false);
      setRevisingTarget(null);
      setTitle('');
      setBody('');
      setDeadlineDaysInput('');
    }
  };

  const myShare = ledger.shares.find((s) => s.investorPubHex === myPubHex) ?? null;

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
            <MaterialIcon name="account_balance_wallet" />
            <h1 className="channel-title">Investimentos</h1>
          </div>
          <span className="channel-topbar__divider" aria-hidden="true" />
          <p className="channel-topbar__topic">{communityTitle}</p>
        </div>

        <div className="channel-topbar__actions">
          {ledger.enabled && (
            <button
              type="button"
              className="btn btn--sm btn--primary"
              disabled={busy}
              onClick={() => (showCreateForm ? setShowCreateForm(false) : openNewForm())}
            >
              <MaterialIcon name={showCreateForm ? 'close' : 'add'} />
              <span>{showCreateForm ? 'Fechar' : 'Novo registro'}</span>
            </button>
          )}
        </div>
      </header>

      <div className="subview-scroll">
        <div className="subview-container stack">
          {!ledger.enabled && (
            <div className="banner banner--info" role="status">
              <MaterialIcon name="info" />
              <span>
                O módulo de investimentos está desabilitado na versão atual do estatuto da
                comunidade.{' '}
                <button
                  type="button"
                  className="inline-expand-btn"
                  onClick={onOpenCommunitySettings}
                >
                  Abrir configurações da comunidade
                </button>
              </span>
            </div>
          )}

          {/* Resumo Geral e Princípio de Governança */}
          <section className="card">
            <div className="card__header">
              <div>
                <h2 className="md-title-large">Participações da Comunidade</h2>
                <p className="md-body-medium">
                  Participações calculadas sobre registros de investimento oficializados por quórum.
                  Governança permanece 1 membro ativo = 1 apoio (sem proprietário).
                </p>
              </div>
              {ledger.timeline.length > 0 && (
                <button
                  type="button"
                  className="btn btn--sm btn--outlined"
                  onClick={() => setShowTimeline((prev) => !prev)}
                >
                  <MaterialIcon name="history" />
                  <span>{showTimeline ? 'Ocultar evolução' : 'Ver evolução'}</span>
                </button>
              )}
            </div>

            <div className="kv-strip">
              <div className="kv-box">
                <span className="md-label-medium">Total acumulado líquido</span>
                <strong className="md-title-medium gov-tabular">
                  {ledger.totalNetUnits.toLocaleString('pt-BR')} unidades
                </strong>
                <span className="md-label-medium gov-tabular">
                  +{ledger.totalContributedUnits.toLocaleString('pt-BR')} aportes · -
                  {ledger.totalRedeemedUnits.toLocaleString('pt-BR')} resgates
                </span>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Investidores com saldo</span>
                <strong className="md-title-medium gov-tabular">{ledger.investorCount}</strong>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Registros oficiais / em apoio</span>
                <strong className="md-title-medium gov-tabular">
                  {ledger.approvedCount} oficiais · {ledger.pendingCount} em apoio
                </strong>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Sua participação atual</span>
                <strong className="md-title-medium gov-tabular">
                  {myShare
                    ? `${myShare.netUnits.toLocaleString('pt-BR')} un. (${formatSharePct(
                        myShare.sharePct,
                        myShare.shareBps,
                      )})`
                    : '0 unidades (0%)'}
                </strong>
              </div>
            </div>

            {ledger.shares.length === 0 ? (
              <div className="empty-box">
                <p className="md-body-medium">
                  Ainda não há investimentos oficializados nesta comunidade.
                </p>
              </div>
            ) : (
              <div className="doc-list">
                {ledger.shares.map((share) => {
                  const isMe = share.investorPubHex === myPubHex;
                  const pctDisplay = formatSharePct(share.sharePct, share.shareBps);
                  const barWidth = Math.max(0, Math.min(100, share.sharePct));
                  const name = resolveName(share.investorPubHex, share.displayName);

                  return (
                    <article
                      key={share.investorPubHex}
                      className={isMe ? 'proposal-row proposal-row--picked' : 'proposal-row'}
                    >
                      <div className="proposal-row__top">
                        <div className="btn-row">
                          <span className="author-avatar" aria-hidden="true">
                            {getInitials(name)}
                          </span>
                          <div>
                            <div className="btn-row">
                              <strong className="md-title-medium">{name}</strong>
                              {isMe && <span className="chip chip--cmnt">Você</span>}
                              {share.memberStatus !== 'ACTIVE' && (
                                <span className="chip">
                                  {share.memberStatus === 'LEFT'
                                    ? 'Saiu da comunidade'
                                    : share.memberStatus === 'INACTIVE'
                                      ? 'Inativo na governança'
                                      : 'Externo'}
                                </span>
                              )}
                            </div>
                            <span className="md-label-medium">
                              {share.approvedCount}{' '}
                              {share.approvedCount === 1
                                ? 'registro oficializado'
                                : 'registros oficializados'}
                            </span>
                          </div>
                        </div>

                        <div>
                          <strong className="md-title-medium gov-tabular">{pctDisplay}</strong>
                          <div className="md-label-medium gov-tabular">
                            {share.netUnits.toLocaleString('pt-BR')} unidades
                            {share.redeemedUnits > 0
                              ? ` (+${share.contributedUnits} / -${share.redeemedUnits})`
                              : ''}
                          </div>
                        </div>
                      </div>

                      <div className="progress-track" style={{ marginTop: 8 }}>
                        <div className="progress-fill" style={{ width: `${barWidth}%` }} />
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {showTimeline && ledger.timeline.length > 0 && (
              <div className="doc-list" style={{ marginTop: 16 }}>
                <h3 className="md-title-medium">Linha do Tempo de Acúmulo e Diluição</h3>
                {ledger.timeline.map((pt, idx) => (
                  <div key={pt.docIdHex} className="member-row">
                    <div className="member-row__left">
                      <span
                        className={
                          pt.operation === 'CONTRIBUTION' ? 'chip chip--memb' : 'chip chip--left'
                        }
                      >
                        #{idx + 1} · {pt.operation === 'CONTRIBUTION' ? '+' : '-'}
                        {pt.units} un.
                      </span>
                      <div className="member-row__text">
                        <strong className="md-body-medium">{pt.title}</strong>
                        <span className="md-label-medium">
                          {resolveName(pt.investorPubHex)} · {formatDateMs(pt.approvedAtMs)}
                        </span>
                      </div>
                    </div>
                    <strong className="md-body-medium gov-tabular">
                      Total: {pt.totalNetUnitsAfter.toLocaleString('pt-BR')} un.
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Formulário de Novo Registro / Revisão */}
          {showCreateForm && ledger.enabled && (
            <section className="card">
              <div className="card__header">
                <div>
                  <h2 className="md-title-large">
                    {revisingTarget
                      ? `Propor revisão para "${revisingTarget.title}"`
                      : 'Registrar Investimento ou Resgate'}
                  </h2>
                  <p className="md-body-medium">
                    O documento será distribuído para análise e entra no cálculo após atingir o
                    quórum de {ledger.effectiveQuorumPct}% dos membros ativos.
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Fechar formulário"
                  onClick={() => {
                    setShowCreateForm(false);
                    setRevisingTarget(null);
                  }}
                >
                  <MaterialIcon name="close" />
                </button>
              </div>

              <form onSubmit={(e) => void handleSubmit(e)}>
                <div className="row-2">
                  <div className="field">
                    <label htmlFor="invt-operation">Operação</label>
                    <select
                      id="invt-operation"
                      className="select"
                      value={operation}
                      onChange={(e) =>
                        setOperation(e.target.value as 'CONTRIBUTION' | 'REDEMPTION')
                      }
                    >
                      <option value="CONTRIBUTION">Aporte (+ adicionar unidades)</option>
                      <option value="REDEMPTION">Resgate / Baixa (- retirar unidades)</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="invt-units">Quantidade (unidades inteiras)</label>
                    <input
                      id="invt-units"
                      className="input"
                      type="number"
                      min={1}
                      step={1}
                      required
                      value={unitsInput}
                      onChange={(e) => setUnitsInput(e.target.value)}
                    />
                  </div>
                </div>

                {operation === 'REDEMPTION' && (
                  <div className="banner banner--info" style={{ marginBottom: 12 }}>
                    <MaterialIcon name="info" />
                    <span>
                      Informe a quantidade exata de <strong>unidades a retirar</strong> da
                      participação do titular (se o acordo financeiro de saída tiver outro valor em
                      dinheiro, explique na descrição abaixo).
                    </span>
                  </div>
                )}

                <div className="field">
                  <label htmlFor="invt-title">Título do registro (mín. 5 caracteres)</label>
                  <input
                    id="invt-title"
                    className="input"
                    minLength={5}
                    maxLength={160}
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex.: Máquina CNC X / Aporte em caixa / Resgate de saída"
                  />
                </div>

                <div className="row-2">
                  <div className="field">
                    <label htmlFor="invt-investor">Titular das unidades</label>
                    <select
                      id="invt-investor"
                      className="select"
                      value={investorPubHex}
                      onChange={(e) => setInvestorPubHex(e.target.value)}
                    >
                      {members.map((m) => (
                        <option key={m.pubHex} value={m.pubHex}>
                          {m.displayName ?? shortHex(m.pubHex)}
                          {m.pubHex === myPubHex ? ' (Você)' : ''}
                          {m.status === 'LEFT'
                            ? ' (Saiu)'
                            : m.status === 'INACTIVE'
                              ? ' (Inativo)'
                              : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="invt-deadline">Prazo limite para apoios (dias, opcional)</label>
                    <input
                      id="invt-deadline"
                      className="input"
                      type="number"
                      min={1}
                      max={365}
                      value={deadlineDaysInput}
                      onChange={(e) => setDeadlineDaysInput(e.target.value)}
                      placeholder="Sem prazo limite"
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="invt-body">
                    Descrição, conversão e comprovantes (texto livre)
                  </label>
                  <textarea
                    id="invt-body"
                    className="textarea textarea--tall"
                    maxLength={4000}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Descreva o bem ou valor investido, a conversão aplicada conforme o estatuto, links de comprovantes ou referência a assunto."
                  />
                </div>

                <div className="btn-row">
                  <button type="submit" className="btn btn--primary" disabled={busy}>
                    <MaterialIcon name="send" />
                    <span>{revisingTarget ? 'Publicar revisão' : 'Submeter para apoio'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn--outlined"
                    onClick={() => {
                      setShowCreateForm(false);
                      setRevisingTarget(null);
                    }}
                  >
                    <span>Cancelar</span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* Registros em Fase de Apoio (PENDING) */}
          <section className="card">
            <div className="card__header">
              <div>
                <h2 className="md-title-large">Em Fase de Apoio ({pendingInvestments.length})</h2>
                <p className="md-body-medium">
                  Leia a descrição e apoie apenas se concordar com os valores e comprovações. Ao
                  atingir o quórum, o registro torna-se oficial e imutável.
                </p>
              </div>
            </div>

            {pendingInvestments.length === 0 ? (
              <div className="empty-box">
                <p className="md-body-medium">
                  Nenhum registro de investimento aguardando aprovação no momento.
                </p>
              </div>
            ) : (
              <div className="doc-list">
                {pendingInvestments.map((item) => {
                  const isSupporting = item.supporterPubs.includes(myPubHex);
                  const willSealOnSupport =
                    !isSupporting &&
                    item.requiredVotes > 0 &&
                    item.pickCount + 1 >= item.requiredVotes;
                  const pct =
                    item.requiredVotes > 0
                      ? Math.min(100, Math.round((item.pickCount / item.requiredVotes) * 100))
                      : 0;
                  const investorName = resolveName(item.investorPubHex);
                  const authorName = resolveName(item.authorPubHex, item.authorName);

                  return (
                    <article
                      key={item.docIdHex}
                      className={
                        isSupporting ? 'proposal-row proposal-row--picked' : 'proposal-row'
                      }
                    >
                      <div className="proposal-row__top">
                        <div>
                          <div className="btn-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                            <span
                              className={
                                item.operation === 'CONTRIBUTION'
                                  ? 'chip chip--memb'
                                  : 'chip chip--left'
                              }
                            >
                              {item.operation === 'CONTRIBUTION'
                                ? `+${item.units} un.`
                                : `-${item.units} un.`}
                            </span>
                            <span className="chip chip--stze">Em apoio</span>
                          </div>
                          <h3 className="md-title-medium" style={{ marginTop: 6 }}>
                            {item.title}
                          </h3>
                          <p className="md-label-medium">
                            {item.parentHashHex ? 'Revisão · ' : ''}
                            Titular: <strong>{investorName}</strong>
                            {item.authorPubHex !== item.investorPubHex
                              ? ` · Submetido por ${authorName}`
                              : ''}
                            {' · '}
                            {formatDateMs(item.timestampMs)}
                            {item.deadlineUnixSeconds
                              ? ` · Prazo: ${formatDateMs(item.deadlineUnixSeconds * 1000)}`
                              : ''}
                          </p>
                        </div>

                        <div className="btn-row" style={{ flexWrap: 'wrap' }}>
                          {item.authorPubHex === myPubHex && (
                            <button
                              type="button"
                              className="btn btn--sm btn--outlined"
                              disabled={busy}
                              onClick={() => openRevisionForm(item)}
                            >
                              <MaterialIcon name="edit" />
                              <span>Propor revisão</span>
                            </button>
                          )}

                          {isSupporting ? (
                            <button
                              type="button"
                              className="btn btn--sm btn--outlined"
                              disabled={busy}
                              onClick={() => void onWithdrawInvestmentSupport(item.docIdHex)}
                            >
                              <MaterialIcon name="remove_circle" />
                              <span>Retirar apoio</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={
                                willSealOnSupport
                                  ? 'btn btn--sm btn--consensus'
                                  : 'btn btn--sm btn--primary'
                              }
                              disabled={busy}
                              title={
                                willSealOnSupport
                                  ? 'Este apoio completa o quórum e oficializa o registro permanentemente'
                                  : 'Apoiar este registro'
                              }
                              onClick={() => void onSupportInvestment(item.docIdHex)}
                            >
                              <MaterialIcon name="how_to_vote" />
                              <span>{willSealOnSupport ? 'Apoiar e oficializar' : 'Apoiar'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {item.body && (
                        <p className="detail-body" style={{ marginTop: 8 }}>
                          {item.body}
                        </p>
                      )}

                      <div style={{ marginTop: 10 }}>
                        <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                          <span className="md-label-medium gov-tabular">
                            Apoios: {item.pickCount} de {item.requiredVotes} necessários (
                            {item.quorumPct}%)
                          </span>
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Livro Oficial Imutável & Auditoria */}
          <section className="card">
            <div className="card__header">
              <div>
                <h2 className="md-title-large">
                  Histórico Oficial e Auditoria ({approvedInvestments.length})
                </h2>
                <p className="md-body-medium">
                  Registros imutáveis aprovados por quórum comunitário, com rastreabilidade de quem
                  submeteu, quem aprovou e qual estatuto estava vigente na data.
                </p>
              </div>
              {archivedInvestments.length > 0 && (
                <button
                  type="button"
                  className="btn btn--sm btn--outlined"
                  onClick={() => setShowInactiveHistory((prev) => !prev)}
                >
                  <span>
                    {showInactiveHistory
                      ? 'Ocultar não aprovados'
                      : `Ver não aprovados (${archivedInvestments.length})`}
                  </span>
                </button>
              )}
            </div>

            {approvedInvestments.length === 0 ? (
              <div className="empty-box">
                <p className="md-body-medium">Nenhum registro oficializado ainda.</p>
              </div>
            ) : (
              <div className="doc-list">
                {approvedInvestments.map((item) => {
                  const isExpanded = expandedAuditId === item.docIdHex;
                  return (
                    <article key={item.docIdHex} className="proposal-row">
                      <div className="proposal-row__top">
                        <div>
                          <div className="btn-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                            <span
                              className={
                                item.operation === 'CONTRIBUTION'
                                  ? 'chip chip--memb'
                                  : 'chip chip--left'
                              }
                            >
                              {item.operation === 'CONTRIBUTION'
                                ? `+${item.units} un.`
                                : `-${item.units} un.`}
                            </span>
                            <span className="chip chip--memb">Aprovado</span>
                          </div>
                          <h3 className="md-title-medium" style={{ marginTop: 6 }}>
                            {item.title}
                          </h3>
                          <p className="md-label-medium">
                            Titular: <strong>{resolveName(item.investorPubHex)}</strong> ·
                            Oficializado em {formatDateMs(item.approvedAtMs)} · {item.pickCount}{' '}
                            {item.pickCount === 1 ? 'apoio' : 'apoios'}
                            {item.policyAtApprovalVersionIndex !== null
                              ? ` · Estatuto v${item.policyAtApprovalVersionIndex}`
                              : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          className="btn btn--sm btn--outlined"
                          onClick={() => setExpandedAuditId(isExpanded ? null : item.docIdHex)}
                        >
                          <MaterialIcon name={isExpanded ? 'expand_less' : 'verified_user'} />
                          <span>{isExpanded ? 'Ocultar auditoria' : 'Ver auditoria'}</span>
                        </button>
                      </div>

                      {item.body && (
                        <p className="detail-body" style={{ marginTop: 8 }}>
                          {item.body}
                        </p>
                      )}

                      {isExpanded && (
                        <div
                          style={{
                            marginTop: 8,
                            padding: '12px 14px',
                            borderTop: '1px solid var(--gov-border-subtle)',
                            borderRadius: 'var(--md-sys-shape-corner-small)',
                            background: 'var(--surface-subtle)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 10,
                          }}
                        >
                          <div className="md-label-medium">
                            Submetido por:{' '}
                            <strong>{resolveName(item.authorPubHex, item.authorName)}</strong> em{' '}
                            {formatDateMs(item.timestampMs)}
                          </div>
                          <div className="md-label-medium">
                            Quórum na aprovação: {item.pickCount} apoio(s) (exigido{' '}
                            {item.approvalRequiredVotes ?? item.requiredVotes} de{' '}
                            {item.approvalActiveMembersCount ?? '?'} membros ativos)
                          </div>

                          <div className="doc-list" style={{ marginTop: 2 }}>
                            <strong className="md-label-medium">
                              Trilha de apoios registrados:
                            </strong>
                            {item.approverEvents.map((ev) => (
                              <div key={ev.pickDocIdHex} className="md-label-medium">
                                • {ev.action === 'SUPPORT' ? 'Apoiado' : 'Retirado'} por{' '}
                                {resolveName(ev.authorPubHex, ev.authorName)} ·{' '}
                                {formatDateMs(ev.timestampMs)}
                              </div>
                            ))}
                          </div>

                          <details
                            className="progressive-details surface-flat"
                            style={{ background: 'var(--surface-paper)' }}
                          >
                            <summary>
                              <span>Detalhes técnicos</span>
                              <MaterialIcon name="expand_more" />
                            </summary>
                            <div className="progressive-details__body">
                              <div className="md-label-medium mono">docId: {item.docIdHex}</div>
                              {item.policyAtApprovalVersionIndex !== null && (
                                <div className="md-label-medium mono">
                                  Estatuto vigente na aprovação: v
                                  {item.policyAtApprovalVersionIndex}
                                  {item.policyAtApprovalDocIdHex
                                    ? ` (${shortHex(item.policyAtApprovalDocIdHex)})`
                                    : ''}
                                </div>
                              )}
                              {item.approverEvents.map((ev) => (
                                <div key={ev.pickDocIdHex} className="md-label-medium mono">
                                  • {ev.action === 'SUPPORT' ? 'APOIADO' : 'RETIRADO'} · seq #
                                  {ev.seq} · {shortHex(ev.pickDocIdHex)}
                                </div>
                              ))}
                            </div>
                          </details>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {showInactiveHistory && archivedInvestments.length > 0 && (
              <div className="doc-list" style={{ marginTop: 16 }}>
                <h3 className="md-title-medium">Registros Não Aprovados / Substituídos</h3>
                {archivedInvestments.map((item) => {
                  const chip = statusChip(item.status);
                  return (
                    <article key={item.docIdHex} className="proposal-row">
                      <div className="proposal-row__top">
                        <div>
                          <div className="btn-row" style={{ gap: 6 }}>
                            <span className={chip.className}>{chip.label}</span>
                            <span className="chip">
                              {item.operation === 'CONTRIBUTION' ? '+' : '-'}
                              {item.units} un.
                            </span>
                          </div>
                          <strong
                            className="md-title-medium"
                            style={{ display: 'block', marginTop: 4 }}
                          >
                            {item.title}
                          </strong>
                          <span className="md-label-medium">
                            {resolveName(item.investorPubHex)} · {formatDateMs(item.timestampMs)}
                          </span>
                          {item.invalidReason && (
                            <p className="md-body-medium" style={{ marginTop: 4 }}>
                              Motivo: {item.invalidReason}
                            </p>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
