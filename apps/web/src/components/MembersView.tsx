import type { CommunityProjection, MemberStatus } from '@sintetizing/domain';
import { useEffect, useMemo, useState } from 'react';
import { useDrawerHistory } from '../hooks/useDrawerHistory.js';
import { shortHex } from '../utils/format.js';
import {
  buildMemberCommunityReport,
  compareMemberStats,
  type MemberCommunityStats,
  type MemberSortDirection,
  type MemberSortKey,
} from '../utils/member-metrics.js';
import { InvitesDrawer } from './InvitesDrawer.js';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';
import { MemberAvatar } from './ui/index.js';

export interface MembersViewProps {
  readonly communityId: string;
  readonly myPubHex: string;
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly generatedInviteCode: string | null;
  readonly initialInvitesOpen?: boolean | undefined;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onGenerateInvite: () => Promise<void>;
  readonly onEndorseInvite: (inviteCode: string | readonly string[]) => Promise<void>;
  readonly onCombineGeneratedInvite?:
    ((inviteCodes: string | readonly string[]) => Promise<void>) | undefined;
}

interface SortTab {
  readonly key: MemberSortKey;
  readonly label: string;
  readonly icon: MaterialIconName;
}

const BASE_SORT_TABS: readonly SortTab[] = [
  { key: 'picksReceived', label: 'Recebidos', icon: 'pick' },
  { key: 'picksGiven', label: 'Dados', icon: 'how_to_vote' },
  { key: 'proposals', label: 'Propostas', icon: 'description' },
  { key: 'leading', label: 'Líder', icon: 'star' },
  { key: 'invites', label: 'Convites', icon: 'person_add' },
];

const INVESTMENT_SORT_TAB: SortTab = {
  key: 'investments',
  label: 'Investimentos',
  icon: 'savings',
};

function getInactiveBadge(status: MemberStatus): {
  readonly label: string;
  readonly className: string;
} | null {
  switch (status) {
    case 'ACTIVE':
      return null;
    case 'INACTIVE':
      return {
        label: 'Inativo',
        className: 'bg-warning-container text-on-warning-container',
      };
    case 'LEFT':
      return {
        label: 'Saiu',
        className: 'bg-removal-container text-on-removal-container',
      };
  }
}

export function MembersView({
  communityId,
  myPubHex,
  projection,
  generatedInviteCode,
  initialInvitesOpen = false,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onGenerateInvite,
  onEndorseInvite,
  onCombineGeneratedInvite,
}: MembersViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<MemberSortKey>('picksReceived');
  const [sortDirection, setSortDirection] = useState<MemberSortDirection>('desc');
  const [invitesOpen, setInvitesOpen] = useState(initialInvitesOpen);
  useDrawerHistory(invitesOpen, () => setInvitesOpen(false));

  useEffect(() => {
    setInvitesOpen(initialInvitesOpen);
  }, [communityId, initialInvitesOpen]);

  const report = useMemo(() => buildMemberCommunityReport(projection), [projection]);
  const invtEnabled = projection?.investmentLedger.enabled ?? false;
  const sortTabs = useMemo(
    () => (invtEnabled ? [...BASE_SORT_TABS, INVESTMENT_SORT_TAB] : BASE_SORT_TABS),
    [invtEnabled],
  );
  const activeSortBy: MemberSortKey =
    sortBy === 'investments' && !invtEnabled ? 'picksReceived' : sortBy;

  const filteredAndSorted = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return report.members
      .filter((item) => {
        if (!query) {
          return true;
        }
        const nameMatch = item.member.displayName?.toLowerCase().includes(query) ?? false;
        const hexMatch = item.member.pubHex.toLowerCase().includes(query);
        return nameMatch || hexMatch;
      })
      .sort((a, b) => compareMemberStats(a, b, activeSortBy, sortDirection));
  }, [report.members, searchQuery, activeSortBy, sortDirection]);

  const handleSelectSort = (key: MemberSortKey) => {
    if (sortBy === key) {
      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
      return;
    }
    setSortBy(key);
    setSortDirection('desc');
  };

  const renderCounter = (params: {
    readonly keyName: MemberSortKey | null;
    readonly icon: MaterialIconName;
    readonly value: number;
    readonly title: string;
    readonly filled?: boolean;
  }) => {
    const isActive = params.keyName !== null && sortBy === params.keyName;
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs gov-tabular ${
          isActive ? 'font-semibold text-primary' : 'text-on-surface-variant'
        }`}
        title={params.title}
      >
        <MaterialIcon
          name={params.icon}
          filled={params.filled ?? isActive}
          className="gov-icon-xs"
        />
        <span>{params.value}</span>
      </span>
    );
  };

  const renderMemberRow = (stats: MemberCommunityStats) => {
    const { member } = stats;
    const displayName = member.displayName ?? shortHex(member.pubHex);
    const isMe = member.pubHex === myPubHex;
    const inactiveBadge = getInactiveBadge(member.status);

    return (
      <div
        key={member.pubHex}
        className="flex items-center gap-3 border-b border-outline-variant/50 px-2 py-2.5"
      >
        <MemberAvatar
          displayName={displayName}
          avatarSha256={member.avatarSha256}
          className="member-avatar shrink-0"
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium text-on-surface">{displayName}</span>
            {isMe && (
              <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                você
              </span>
            )}
            {member.isFounder && <span className="chip chip--stze">Fundador</span>}
            {inactiveBadge && (
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${inactiveBadge.className}`}
              >
                {inactiveBadge.label}
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
            {renderCounter({
              keyName: 'picksReceived',
              icon: 'pick',
              filled: true,
              value: stats.picksReceived,
              title: `${stats.picksReceived} pick(s) recebidos`,
            })}
            {renderCounter({
              keyName: 'picksGiven',
              icon: 'how_to_vote',
              value: stats.picksGiven,
              title: `${stats.picksGiven} pick(s) dados`,
            })}
            {renderCounter({
              keyName: 'proposals',
              icon: 'description',
              value: stats.proposalCount,
              title: `${stats.proposalCount} proposta(s)`,
            })}
            {renderCounter({
              keyName: 'leading',
              icon: 'star',
              value: stats.leadingProposalCount,
              title: `${stats.leadingProposalCount} proposta(s) líder`,
            })}
            {renderCounter({
              keyName: 'invites',
              icon: 'person_add',
              value: stats.invitesCount,
              title: `${stats.invitesCount} convite(s)`,
            })}
            {invtEnabled &&
              renderCounter({
                keyName: 'investments',
                icon: 'savings',
                value: stats.investedUnits,
                title: `${stats.investedUnits} unidade(s) investida(s)`,
              })}
          </div>
          {(member.contactEmail || member.contactPhone) && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-on-surface-variant">
              {member.contactEmail && (
                <a
                  href={`mailto:${member.contactEmail}`}
                  className="inline-flex items-center gap-1 text-on-surface-variant hover:text-primary"
                >
                  <MaterialIcon name="mail" className="gov-icon-xs" />
                  <span>{member.contactEmail}</span>
                </a>
              )}
              {member.contactPhone && (
                <a
                  href={`tel:${member.contactPhone}`}
                  className="inline-flex items-center gap-1 text-on-surface-variant hover:text-primary"
                >
                  <MaterialIcon name="chat" className="gov-icon-xs" />
                  <span>{member.contactPhone}</span>
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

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
            <MaterialIcon name="groups" filled />
            <h1 className="channel-title">Membros</h1>
            <span className="chip gov-tabular">{report.summary.totalMembers}</span>
          </div>
        </div>
      </header>

      <div className="subview-scroll home-list-surface">
        <div
          className="home-filter-pills"
          style={{ gridTemplateColumns: `repeat(${sortTabs.length}, minmax(0, 1fr))` }}
          role="tablist"
          aria-label="Ordenar membros"
        >
          {sortTabs.map((tab) => {
            const active = activeSortBy === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={tab.label}
                title={tab.label}
                className={
                  active ? 'home-filter-pill home-filter-pill--active' : 'home-filter-pill'
                }
                onClick={() => handleSelectSort(tab.key)}
              >
                <span className="home-filter-pill__icon">
                  <MaterialIcon name={tab.icon} filled={active} />
                </span>
                {active && <span className="home-filter-pill__label">{tab.label}</span>}
              </button>
            );
          })}
        </div>

        <div className="home-search-bar flex items-center gap-1.5">
          <input
            type="search"
            className="home-search-input min-w-0 flex-1"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar membro..."
            aria-label="Buscar membro"
          />
          <button
            type="button"
            className="icon-btn shrink-0"
            onClick={() => setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            aria-label={
              sortDirection === 'desc'
                ? 'Ordenação: maior para menor (alternar)'
                : 'Ordenação: menor para maior (alternar)'
            }
            title={sortDirection === 'desc' ? 'Maior para menor' : 'Menor para maior'}
          >
            <MaterialIcon name={sortDirection === 'desc' ? 'arrow_downward' : 'arrow_upward'} />
          </button>
        </div>

        {filteredAndSorted.length === 0 ? (
          <div className="empty-state">
            <MaterialIcon name="person_search" />
            <p className="md-title-medium">Nenhum membro encontrado</p>
          </div>
        ) : (
          <div className="flex flex-col">{filteredAndSorted.map(renderMemberRow)}</div>
        )}
      </div>

      <div className="workshop-corner-docks" aria-label="Convites da comunidade">
        <button
          type="button"
          className="workshop-corner-btn"
          aria-label="Gerenciar convites"
          title="Convites"
          onClick={() => setInvitesOpen(true)}
        >
          <MaterialIcon name="mail" />
        </button>
      </div>

      <InvitesDrawer
        open={invitesOpen}
        communityId={communityId}
        myPubHex={myPubHex}
        projection={projection}
        generatedInviteCode={generatedInviteCode}
        busy={busy}
        onClose={() => setInvitesOpen(false)}
        onGenerateInvite={onGenerateInvite}
        onEndorseInvite={onEndorseInvite}
        onCombineGeneratedInvite={onCombineGeneratedInvite}
      />
    </div>
  );
}
