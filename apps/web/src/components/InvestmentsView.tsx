import type {
  CommunityProjection,
  InvestmentLedgerView,
  InvestmentView,
} from '@sintetizing/domain';
import { FormEvent, useMemo, useState } from 'react';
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
type InvestmentsDrawerMode = 'closed' | 'portfolio' | 'timeline' | 'create';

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
    const opBadge = item.operation === 'CONTRIBUTION' ? `+${item.units} un.` : `-${item.units} un.`;

    return (
      <article key={item.docIdHex} className="proposal-flat-row">
        <div className="proposal-flat-row__main">
          <div className="proposal-flat-row__badges">
            <span
              className={item.operation === 'CONTRIBUTION' ? 'chip chip--memb' : 'chip chip--left'}
            >
              {opBadge}
            </span>
          </div>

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
            {investorName} · {formatDateOnly(item.approvedAtMs ?? item.timestampMs)}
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
          <div className="proposal-flat-row__badges" style={{ marginBottom: 4 }}>
            <span
              className={item.operation === 'CONTRIBUTION' ? 'chip chip--memb' : 'chip chip--left'}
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
          <div className="official-proposal-doc__fields" style={{ whiteSpace: 'pre-wrap' }}>
            {item.body.trim()}
          </div>
        )}

        <div className="kv-strip" style={{ alignItems: 'flex-start' }}>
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
            <p className="md-body-small" style={{ margin: 0 }}>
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
            <div className="channel-topbar__actions">
              <span className="chip">{communityTitle}</span>
            </div>
          </header>

          <div className="subject-stage-header">
            <div className="subject-stage-header__title-row">
              <div className="subject-stage-header__heading-col">
                <h2 className="subject-stage-header__title">
                  {ledger.totalNetUnits} un. em portfólio
                </h2>
                <p className="subject-stage-header__rule">
                  <span>
                    Sua parte: {myShare ? formatSharePct(myShare.sharePct, myShare.shareBps) : '0%'}{' '}
                    · {ledger.investorCount} {ledger.investorCount === 1 ? 'sócio' : 'sócios'} ·
                    Quórum {ledger.effectiveQuorumPct}%
                  </span>
                  {pendingInvestments.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="subject-stage-header__rule-picks gov-tabular">
                        <span>{pendingInvestments.length}</span>
                        <MaterialIcon name="pick" filled />
                      </span>
                    </>
                  )}
                </p>
              </div>
              {ledger.enabled && (
                <button
                  type="button"
                  className="icon-btn subject-stage-header__add-btn"
                  disabled={busy}
                  onClick={openNewForm}
                  title="Novo registro de investimento"
                  aria-label="Novo registro de investimento"
                >
                  <MaterialIcon name="add" />
                </button>
              )}
            </div>
          </div>

          {!ledger.enabled && (
            <div className="banner banner--info" role="status" style={{ margin: '8px 16px 0' }}>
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

          <div className="home-filter-pills" role="tablist" aria-label="Filtro de investimentos">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'pending'}
              className={
                activeTab === 'pending'
                  ? 'home-filter-pill home-filter-pill--active'
                  : 'home-filter-pill'
              }
              onClick={() => setActiveTab('pending')}
            >
              <span>Em análise</span>
              <span className="home-filter-pill__count">({pendingInvestments.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'approved'}
              className={
                activeTab === 'approved'
                  ? 'home-filter-pill home-filter-pill--active'
                  : 'home-filter-pill'
              }
              onClick={() => setActiveTab('approved')}
            >
              <span>Concretizados</span>
              <span className="home-filter-pill__count">({approvedInvestments.length})</span>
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
        <div className="workshop-corner-docks" aria-label="Portfólio e evolução">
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

          {ledger.timeline.length > 0 && (
            <button
              type="button"
              className="workshop-corner-btn"
              aria-label="Evolução do portfólio"
              title="Evolução do portfólio"
              onClick={() => setDrawerMode('timeline')}
            >
              <MaterialIcon name="history" />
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
              drawerMode === 'portfolio'
                ? 'Portfólio por sócio'
                : drawerMode === 'timeline'
                  ? 'Evolução do portfólio'
                  : 'Novo registro de investimento'
            }
          >
            <header className="detail-drawer__header">
              <div className="detail-drawer__context">
                <MaterialIcon
                  name={
                    drawerMode === 'portfolio'
                      ? 'groups'
                      : drawerMode === 'timeline'
                        ? 'history'
                        : 'account_balance_wallet'
                  }
                />
                <span className="detail-drawer__subject">
                  {drawerMode === 'portfolio'
                    ? 'Portfólio consolidado'
                    : drawerMode === 'timeline'
                      ? 'Evolução'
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

            <div className="workshop-sheet__body" style={{ overflowY: 'auto' }}>
              {drawerMode === 'portfolio' && (
                <div className="stack">
                  <div className="kv-strip">
                    <div className="kv-box">
                      <span className="md-label-medium">Total aportado</span>
                      <strong className="md-title-medium gov-tabular">
                        {ledger.totalContributedUnits} un.
                      </strong>
                    </div>
                    <div className="kv-box">
                      <span className="md-label-medium">Total resgatado</span>
                      <strong className="md-title-medium gov-tabular">
                        {ledger.totalRedeemedUnits} un.
                      </strong>
                    </div>
                    <div className="kv-box">
                      <span className="md-label-medium">Saldo líquido</span>
                      <strong className="md-title-medium gov-tabular">
                        {ledger.totalNetUnits} un.
                      </strong>
                    </div>
                  </div>

                  {ledger.shares.length === 0 ? (
                    <p className="md-body-medium">Nenhuma participação concretizada ainda.</p>
                  ) : (
                    <div className="entity-list">
                      {ledger.shares.map((share) => {
                        const name = resolveName(share.investorPubHex);
                        const isMe = share.investorPubHex === myPubHex;
                        return (
                          <div key={share.investorPubHex} className="entity-row">
                            <div
                              className="entity-row__main"
                              style={{ justifyContent: 'space-between', paddingRight: 4 }}
                            >
                              <div className="entity-row__main">
                                <div className="member-avatar" aria-hidden="true">
                                  {getInitials(name)}
                                </div>
                                <div>
                                  <strong>
                                    {name}
                                    {isMe ? ' (você)' : ''}
                                  </strong>
                                  <div className="md-label-medium gov-tabular">
                                    {share.netUnits} un. ({share.contributedUnits} aportadas ·{' '}
                                    {share.redeemedUnits} resgatadas)
                                  </div>
                                </div>
                              </div>
                              <strong className="md-title-medium gov-tabular">
                                {formatSharePct(share.sharePct, share.shareBps)}
                              </strong>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {drawerMode === 'timeline' && (
                <div className="entity-list">
                  {ledger.timeline.map((pt) => (
                    <div key={pt.docIdHex} className="entity-row">
                      <div className="entity-row__main" style={{ justifyContent: 'space-between' }}>
                        <div>
                          <strong>{pt.title}</strong>
                          <div className="md-label-medium">
                            {resolveName(pt.investorPubHex)} · {formatDateOnly(pt.approvedAtMs)}
                          </div>
                        </div>
                        <span className="gov-tabular">
                          {pt.operation === 'CONTRIBUTION' ? `+${pt.units}` : `-${pt.units}`} un.
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {drawerMode === 'create' && (
                <form className="stack" onSubmit={(e) => void handleSubmit(e)}>
                  <div className="row-2">
                    <div className="field">
                      <label htmlFor="invt-op">Operação</label>
                      <select
                        id="invt-op"
                        className="select"
                        value={operation}
                        onChange={(e) =>
                          setOperation(e.target.value as 'CONTRIBUTION' | 'REDEMPTION')
                        }
                      >
                        <option value="CONTRIBUTION">Aporte (+)</option>
                        <option value="REDEMPTION">Resgate (-)</option>
                      </select>
                    </div>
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
                      <label htmlFor="invt-investor">Titular</label>
                      <select
                        id="invt-investor"
                        className="select"
                        value={investorPubHex}
                        onChange={(e) => setInvestorPubHex(e.target.value)}
                      >
                        {members.map((m) => (
                          <option key={m.pubHex} value={m.pubHex}>
                            {m.displayName ?? shortHex(m.pubHex)}
                            {m.pubHex === myPubHex ? ' (você)' : ''}
                          </option>
                        ))}
                      </select>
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
