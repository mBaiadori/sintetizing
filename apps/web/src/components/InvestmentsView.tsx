import type {
  CommunityProjection,
  InvestmentLedgerView,
  InvestmentView,
} from '@sintetizing/domain';
import { FormEvent, useMemo, useState } from 'react';
import { useDrawerHistory } from '../hooks/useDrawerHistory.js';
import type { CreateInvestmentInput } from '../hooks/useExplorer.js';
import { formatDateMs, getInitials, shortHex } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';
import { PickButton } from './PickButton.js';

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

type InvestmentsTab = 'pending' | 'approved';
type InvestmentsDrawerMode = 'closed' | 'portfolio' | 'create';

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

function formatDateOnly(timestampMs: number): string {
  return new Date(timestampMs).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatSharePct(sharePct: number, shareBps: number): string {
  if (shareBps > 0 && shareBps % 100 === 0 && Math.abs(sharePct - shareBps / 100) < 0.001) {
    return `${(shareBps / 100).toFixed(0)}%`;
  }
  return `${sharePct.toFixed(2)}%`;
}

function statusLabel(status: InvestmentView['status']): string {
  switch (status) {
    case 'APPROVED':
      return 'Concretizado';
    case 'PENDING':
      return 'Em análise';
    case 'EXPIRED':
      return 'Expirado';
    case 'INVALID_REDEMPTION':
      return 'Resgate inválido';
    case 'SUPERSEDED':
      return 'Substituído';
  }
}

export function InvestmentsView({
  myPubHex,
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

  const [activeTab, setActiveTab] = useState<InvestmentsTab>(() =>
    pendingInvestments.length > 0 ? 'pending' : 'approved',
  );
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<InvestmentsDrawerMode>('closed');
  useDrawerHistory(drawerMode !== 'closed', () => setDrawerMode('closed'));
  const [showArchived, setShowArchived] = useState(false);

  const [operation, setOperation] = useState<'CONTRIBUTION' | 'REDEMPTION'>('CONTRIBUTION');
  const [title, setTitle] = useState('');
  const [unitsInput, setUnitsInput] = useState('10');
  const [investorPubHex, setInvestorPubHex] = useState(myPubHex);
  const [deadlineDaysInput, setDeadlineDaysInput] = useState('');
  const [body, setBody] = useState('');
  const [revisingTarget, setRevisingTarget] = useState<InvestmentView | null>(null);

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

  const selectedItem = useMemo(
    () => ledger.investments.find((i) => i.docIdHex === selectedItemId) ?? null,
    [ledger.investments, selectedItemId],
  );

  const openNewForm = () => {
    setRevisingTarget(null);
    setOperation('CONTRIBUTION');
    setTitle('');
    setUnitsInput('10');
    setInvestorPubHex(myPubHex);
    setDeadlineDaysInput('');
    setBody('');
    setDrawerMode('create');
  };

  const openRevisionForm = (item: InvestmentView) => {
    setRevisingTarget(item);
    setOperation(item.operation);
    setTitle(item.title);
    setUnitsInput(String(item.units));
    setInvestorPubHex(item.investorPubHex);
    setDeadlineDaysInput('');
    setBody(item.body);
    setDrawerMode('create');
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
      setDrawerMode('closed');
      setRevisingTarget(null);
      setTitle('');
      setBody('');
      setDeadlineDaysInput('');
      setActiveTab('pending');
    }
  };

  const myShare = ledger.shares.find((s) => s.investorPubHex === myPubHex) ?? null;

  const renderFlatRow = (item: InvestmentView) => {
    const isSupporting = item.supporterPubs.includes(myPubHex);
    const investorName = resolveName(item.investorPubHex);
    const opValue =
      item.operation === 'CONTRIBUTION'
        ? `+${item.units.toLocaleString('pt-BR')}`
        : `-${item.units.toLocaleString('pt-BR')}`;

    return (
      <article
        key={item.docIdHex}
        className="proposal-flat-row proposal-flat-row--clickable"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button, a')) return;
          setSelectedItemId(item.docIdHex);
        }}
      >
        <div className="proposal-flat-row__main">
          <h3 className="proposal-flat-row__title">
            <button
              type="button"
              className="official-proposal-doc__open-btn"
              onClick={() => setSelectedItemId(item.docIdHex)}
            >
              {item.title}
            </button>
          </h3>

          <div className="proposal-flat-row__meta">
            <span
              className={
                item.operation === 'CONTRIBUTION'
                  ? 'inv-op-amount inv-op-amount--contribution gov-tabular'
                  : 'inv-op-amount inv-op-amount--redemption gov-tabular'
              }
            >
              {opValue}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {investorName} · {formatDateOnly(item.approvedAtMs ?? item.timestampMs)}
            </span>
          </div>
        </div>

        <PickButton
          count={item.pickCount}
          picked={isSupporting}
          disabled={busy || item.status !== 'PENDING'}
          size="md"
          onClick={() =>
            void (isSupporting
              ? onWithdrawInvestmentSupport(item.docIdHex)
              : onSupportInvestment(item.docIdHex))
          }
          ariaLabel={isSupporting ? 'Pick registrado' : 'Dar pick neste investimento'}
          title={
            item.status === 'PENDING'
              ? isSupporting
                ? 'Você já deu pick'
                : 'Dar pick neste investimento'
              : `${item.pickCount} picks`
          }
        />
      </article>
    );
  };

  const renderDetailPage = (item: InvestmentView) => {
    const investorName = resolveName(item.investorPubHex);
    const authorName = resolveName(item.authorPubHex, item.authorName);
    const opLabel = item.operation === 'CONTRIBUTION' ? `+${item.units} un.` : `-${item.units} un.`;

    return (
      <article
        className="official-proposal-doc official-proposal-doc--seamless"
        aria-label={item.title}
      >
        <header className="proposal-detail-header">
          <div className="proposal-flat-row__badges mb-1">
            <span
              className={
                item.operation === 'CONTRIBUTION'
                  ? 'chip inv-op-chip--contribution'
                  : 'chip inv-op-chip--redemption'
              }
            >
              {opLabel}
            </span>
            <span className="chip">{statusLabel(item.status)}</span>
          </div>
          <h1 className="proposal-detail-header__title">{item.title}</h1>
          <div className="proposal-detail-header__meta">
            Titular: {investorName} · {formatDateOnly(item.timestampMs)}
            {item.status === 'PENDING' && ` · ${item.pickCount}/${item.requiredVotes} picks`}
          </div>
        </header>

        {item.body.trim().length > 0 && (
          <div className="official-proposal-doc__fields whitespace-pre-wrap">
            {item.body.trim()}
          </div>
        )}

        <div className="kv-strip">
          <div className="kv-box">
            <span className="md-label-medium">Submetido por</span>
            <strong className="md-title-medium">{authorName}</strong>
          </div>
          {item.deadlineUnixSeconds !== null && (
            <div className="kv-box">
              <span className="md-label-medium">Prazo</span>
              <strong className="md-title-medium">
                {formatDateOnly(item.deadlineUnixSeconds * 1000)}
              </strong>
            </div>
          )}
          {item.approvedAtMs !== null && (
            <div className="kv-box">
              <span className="md-label-medium">Concretizado em</span>
              <strong className="md-title-medium">{formatDateMs(item.approvedAtMs)}</strong>
            </div>
          )}
        </div>

        {item.supporterPubs.length > 0 && (
          <div className="stack-xs">
            <span className="md-label-medium">Aprovado / apoiado por:</span>
            <p className="md-body-small m-0">
              {item.supporterPubs.map((pub) => resolveName(pub)).join(', ')}
            </p>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="subject-stage">
      {!selectedItem && (
        <>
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
            </div>
          </header>

          <section className="inv-balance-card" aria-label="Saldo de investimentos">
            <div className="inv-balance-card__top">
              <div className="inv-balance-card__balance-col">
                <span className="inv-balance-card__label">Saldo em portfólio</span>
                <h2 className="inv-balance-card__amount gov-tabular">
                  {ledger.totalNetUnits.toLocaleString('pt-BR')}{' '}
                  <span className="inv-balance-card__unit">un.</span>
                </h2>
              </div>
            </div>

            <div className="inv-balance-card__metrics">
              <div className="inv-balance-card__metric">
                <span className="inv-balance-card__metric-label">Sua parte</span>
                <span className="inv-balance-card__metric-value gov-tabular">
                  {myShare ? formatSharePct(myShare.sharePct, myShare.shareBps) : '0%'}
                </span>
              </div>
              <div className="inv-balance-card__metric">
                <span className="inv-balance-card__metric-label">
                  {ledger.investorCount === 1 ? 'Sócio' : 'Sócios'}
                </span>
                <span className="inv-balance-card__metric-value gov-tabular">
                  {ledger.investorCount}
                </span>
              </div>
              <div className="inv-balance-card__metric">
                <span className="inv-balance-card__metric-label">Quórum</span>
                <span className="inv-balance-card__metric-value gov-tabular">
                  {ledger.effectiveQuorumPct}%
                </span>
              </div>
              {pendingInvestments.length > 0 && (
                <div className="inv-balance-card__metric inv-balance-card__metric--pending">
                  <span className="inv-balance-card__metric-label">Pendentes</span>
                  <span className="inv-balance-card__metric-value gov-tabular">
                    {pendingInvestments.length}
                  </span>
                </div>
              )}
            </div>
          </section>

          {!ledger.enabled && (
            <div className="banner banner--info mx-4 mt-2" role="status">
              <MaterialIcon name="info" />
              <span>
                Módulo desabilitado no estatuto.{' '}
                <button
                  type="button"
                  className="inline-expand-btn"
                  onClick={onOpenCommunitySettings}
                >
                  Configurar em Governança
                </button>
              </span>
            </div>
          )}

          <div className="inv-segmented-tabs" role="tablist" aria-label="Filtro de investimentos">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'pending'}
              className={
                activeTab === 'pending'
                  ? 'inv-segmented-tab inv-segmented-tab--active'
                  : 'inv-segmented-tab'
              }
              onClick={() => setActiveTab('pending')}
            >
              <span>Em análise</span>
              <span className="inv-segmented-tab__count gov-tabular">
                {pendingInvestments.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'approved'}
              className={
                activeTab === 'approved'
                  ? 'inv-segmented-tab inv-segmented-tab--active'
                  : 'inv-segmented-tab'
              }
              onClick={() => setActiveTab('approved')}
            >
              <span>Concretizados</span>
              <span className="inv-segmented-tab__count gov-tabular">
                {approvedInvestments.length}
              </span>
            </button>
          </div>
        </>
      )}

      <div className="subject-stage-body">
        {selectedItem ? (
          renderDetailPage(selectedItem)
        ) : activeTab === 'pending' ? (
          pendingInvestments.length === 0 ? (
            <section className="empty-state">
              <MaterialIcon name="how_to_vote" />
              <h2 className="md-title-medium">Nenhuma solicitação em análise</h2>
              <p className="md-body-medium">
                Novos aportes ou resgates aguardando quórum aparecerão aqui.
              </p>
            </section>
          ) : (
            <section className="proposal-ranked-list" aria-label="Solicitações em análise">
              {pendingInvestments.map((item) => renderFlatRow(item))}
            </section>
          )
        ) : approvedInvestments.length === 0 && archivedInvestments.length === 0 ? (
          <section className="empty-state">
            <MaterialIcon name="account_balance_wallet" />
            <h2 className="md-title-medium">Nenhum investimento concretizado</h2>
            <p className="md-body-medium">
              Registros que atingirem o quórum aparecerão aqui permanentemente.
            </p>
          </section>
        ) : (
          <div className="stack">
            <section className="proposal-ranked-list" aria-label="Investimentos concretizados">
              {approvedInvestments.map((item) => renderFlatRow(item))}
            </section>

            {archivedInvestments.length > 0 && (
              <div>
                <button
                  type="button"
                  className="btn btn--text btn--sm"
                  onClick={() => setShowArchived((prev) => !prev)}
                >
                  <span>
                    {showArchived
                      ? 'Ocultar expirados/substituídos'
                      : `Ver expirados e substituídos (${archivedInvestments.length})`}
                  </span>
                </button>
                {showArchived && (
                  <div className="proposal-ranked-list">
                    {archivedInvestments.map((item) => renderFlatRow(item))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {selectedItem ? (
        <div className="workshop-corner-docks" aria-label="Ações do investimento">
          <button
            type="button"
            className="workshop-corner-btn"
            aria-label="Voltar para investimentos"
            title="Voltar para investimentos"
            onClick={() => setSelectedItemId(null)}
          >
            <MaterialIcon name="arrow_back" />
          </button>

          {selectedItem.status === 'PENDING' && selectedItem.authorPubHex === myPubHex && (
            <button
              type="button"
              className="workshop-corner-btn"
              aria-label="Propor revisão"
              title="Propor revisão"
              disabled={busy}
              onClick={() => openRevisionForm(selectedItem)}
            >
              <MaterialIcon name="published_with_changes" />
            </button>
          )}

          {selectedItem.status === 'PENDING' && selectedItem.supporterPubs.includes(myPubHex) && (
            <button
              type="button"
              className="workshop-corner-btn"
              aria-label="Retirar pick"
              title="Retirar pick"
              disabled={busy}
              onClick={() => void onWithdrawInvestmentSupport(selectedItem.docIdHex)}
            >
              <MaterialIcon name="remove_circle" />
            </button>
          )}

          <PickButton
            count={selectedItem.pickCount}
            picked={selectedItem.supporterPubs.includes(myPubHex)}
            disabled={busy || selectedItem.status !== 'PENDING'}
            size="lg"
            onClick={() => void onSupportInvestment(selectedItem.docIdHex)}
            ariaLabel={
              selectedItem.supporterPubs.includes(myPubHex)
                ? 'Pick registrado'
                : 'Dar pick neste investimento'
            }
            title={
              selectedItem.status === 'PENDING'
                ? 'Dar pick neste investimento'
                : `${selectedItem.pickCount} picks`
            }
          />
        </div>
      ) : (
        <div className="workshop-corner-docks" aria-label="Portfólio e novo investimento">
          <button
            type="button"
            className="workshop-corner-btn"
            aria-label={`Sócios (${ledger.shares.length})`}
            title="Portfólio por sócio"
            onClick={() => setDrawerMode('portfolio')}
          >
            <MaterialIcon name="groups" />
            {ledger.shares.length > 0 && (
              <span className="workshop-corner-btn__badge">{ledger.shares.length}</span>
            )}
          </button>
          {ledger.enabled && (
            <button
              type="button"
              className="workshop-corner-btn workshop-corner-btn--primary"
              aria-label="Novo registro de investimento"
              title="Novo registro de investimento"
              disabled={busy}
              onClick={openNewForm}
            >
              <MaterialIcon name="add" />
            </button>
          )}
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
              drawerMode === 'portfolio' ? 'Portfólio por sócio' : 'Novo registro de investimento'
            }
          >
            <header className="detail-drawer__header">
              <div className="detail-drawer__context">
                <MaterialIcon
                  name={drawerMode === 'portfolio' ? 'groups' : 'account_balance_wallet'}
                />
                <span className="detail-drawer__subject">
                  {drawerMode === 'portfolio'
                    ? 'Portfólio consolidado'
                    : revisingTarget
                      ? 'Propor revisão'
                      : 'Novo registro'}
                </span>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDrawerMode('closed')}
                aria-label="Fechar"
              >
                <MaterialIcon name="close" />
              </button>
            </header>

            <div className="workshop-sheet__body overflow-y-auto">
              {drawerMode === 'portfolio' && (
                <div className="inv-portfolio-body">
                  <div className="inv-portfolio-summary">
                    <div className="inv-portfolio-stat">
                      <span className="inv-portfolio-stat__label">Total aportado</span>
                      <strong className="inv-portfolio-stat__value gov-tabular">
                        {ledger.totalContributedUnits.toLocaleString('pt-BR')} un.
                      </strong>
                    </div>
                    <div className="inv-portfolio-stat">
                      <span className="inv-portfolio-stat__label">Total resgatado</span>
                      <strong className="inv-portfolio-stat__value gov-tabular">
                        {ledger.totalRedeemedUnits.toLocaleString('pt-BR')} un.
                      </strong>
                    </div>
                    <div className="inv-portfolio-stat">
                      <span className="inv-portfolio-stat__label">Saldo líquido</span>
                      <strong className="inv-portfolio-stat__value gov-tabular">
                        {ledger.totalNetUnits.toLocaleString('pt-BR')} un.
                      </strong>
                    </div>
                  </div>

                  {ledger.shares.length === 0 ? (
                    <p className="md-body-medium">Nenhuma participação concretizada ainda.</p>
                  ) : (
                    <div className="inv-share-list">
                      {ledger.shares.map((share) => {
                        const name = resolveName(share.investorPubHex);
                        const isMe = share.investorPubHex === myPubHex;
                        return (
                          <div key={share.investorPubHex} className="inv-share-row">
                            <div className="inv-share-row__left">
                              <div className="member-avatar" aria-hidden="true">
                                {getInitials(name)}
                              </div>
                              <div className="inv-share-row__info">
                                <strong className="inv-share-row__name">
                                  {name}
                                  {isMe ? ' (você)' : ''}
                                </strong>
                                <span className="inv-share-row__sub gov-tabular">
                                  {share.netUnits.toLocaleString('pt-BR')} un. (
                                  {share.contributedUnits} aportadas · {share.redeemedUnits}{' '}
                                  resgatadas)
                                </span>
                              </div>
                            </div>
                            <strong className="inv-share-row__pct gov-tabular">
                              {formatSharePct(share.sharePct, share.shareBps)}
                            </strong>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {drawerMode === 'create' && (
                <form className="stack" onSubmit={(e) => void handleSubmit(e)}>
                  <div className="field">
                    <span className="md-label-medium">Operação</span>
                    <div
                      className="inv-segmented-tabs inv-segmented-tabs--inline"
                      role="group"
                      aria-label="Operação"
                    >
                      <button
                        type="button"
                        aria-pressed={operation === 'CONTRIBUTION'}
                        className={
                          operation === 'CONTRIBUTION'
                            ? 'inv-segmented-tab inv-segmented-tab--contribution'
                            : 'inv-segmented-tab'
                        }
                        onClick={() => setOperation('CONTRIBUTION')}
                      >
                        Aporte (+)
                      </button>
                      <button
                        type="button"
                        aria-pressed={operation === 'REDEMPTION'}
                        className={
                          operation === 'REDEMPTION'
                            ? 'inv-segmented-tab inv-segmented-tab--redemption'
                            : 'inv-segmented-tab'
                        }
                        onClick={() => setOperation('REDEMPTION')}
                      >
                        Resgate (-)
                      </button>
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="invt-title">Título (mín. 5 caracteres)</label>
                    <input
                      id="invt-title"
                      className="input"
                      minLength={5}
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Ex.: Aporte inicial de infraestrutura"
                    />
                  </div>

                  <div className="row-2">
                    <div className="field">
                      <label htmlFor="invt-units">Unidades</label>
                      <input
                        id="invt-units"
                        className="input"
                        type="number"
                        min={1}
                        required
                        value={unitsInput}
                        onChange={(e) => setUnitsInput(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="invt-deadline">Prazo em dias (opcional)</label>
                      <input
                        id="invt-deadline"
                        className="input"
                        type="number"
                        min={1}
                        max={365}
                        value={deadlineDaysInput}
                        onChange={(e) => setDeadlineDaysInput(e.target.value)}
                        placeholder="Sem prazo"
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="invt-body">Descrição / Comprovação</label>
                    <textarea
                      id="invt-body"
                      className="textarea"
                      rows={3}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      placeholder="Detalhes do aporte ou resgate..."
                    />
                  </div>

                  <button type="submit" className="btn btn--primary" disabled={busy}>
                    <MaterialIcon name="send" />
                    <span>{revisingTarget ? 'Publicar revisão' : 'Registrar proposta'}</span>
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
