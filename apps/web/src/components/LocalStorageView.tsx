import {
  type CommunityProjection,
  type InspectedDocument,
  inspectBinaryPacket,
} from '@sintetizing/domain';
import type {
  CommunityRecord,
  LocalIdentity,
  StoredChatFileRecord,
  StoredPacketRecord,
} from '@sintetizing/storage';
import { decodeChatFile, getDocTypeName, type DocUniverse } from '@sintetizing/wire';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { HIDE_TEST_TOOLS } from '../utils/env.js';
import { formatDateMs, shortHex } from '../utils/format.js';
import { SEED_SCALE_CONFIGS, SeedScale } from '../utils/seed-generator.js';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';
import { SelectMenu } from './SelectMenu.js';
import { Badge, Button, Dialog, Drawer, type BadgeProps } from './ui/index.js';

export interface LocalStorageViewProps {
  readonly identity: LocalIdentity;
  readonly communities: readonly CommunityRecord[];
  readonly activeProjection: CommunityProjection | null;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly seedProgress: string | null;
  readonly onToggleSidebar: () => void;
  readonly onOpenCommunity: (communityId: string) => void;
  readonly onNotifyStatus: (msg: string) => void;
  readonly onSeedDataset: (scale: SeedScale) => Promise<void>;
  readonly onResetAllData: () => Promise<void>;
  readonly loadAllPackets: () => Promise<StoredPacketRecord[]>;
  readonly loadAllChatFiles: () => Promise<StoredChatFileRecord[]>;
  readonly onEnterPlayground?: (() => void) | undefined;
}

type LocalStorageTab = 'packets' | 'chats' | 'communities';
const PACKETS_PAGE_SIZE = 30;

function formatByteSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const UNIVERSE_LABELS: Readonly<Record<DocUniverse, string>> = {
  cmnt: 'Regras',
  memb: 'Membros',
  stze: 'Propostas',
  invt: 'Investimentos',
  snap: 'Épocas',
  chat: 'Conversa',
};

const DOC_TYPE_LABELS: Readonly<Record<string, string>> = {
  CONFIG: 'Configuração / Estrutura',
  PROPOSAL: 'Proposta',
  PICK: 'Pick em proposta',
  COMMUNITY_PICK: 'Pick em regras ou modelo',
  EXECUTION: 'Execução',
  MEMB_JOIN: 'Entrada de membro',
  MEMB_LEAVE: 'Saída de membro',
  SNAPSHOT: 'Snapshot de época',
  CHAT_MESSAGE: 'Mensagem de chat',
  CHAT_DRAFT: 'Rascunho compartilhado',
  PROPOSAL_TEMPLATE: 'Modelo de proposta',
  INVESTMENT: 'Registro de investimento',
  INVESTMENT_PICK: 'Pick em investimento',
};

function getUniverseLabel(universe: DocUniverse): string {
  return UNIVERSE_LABELS[universe];
}

function getDocTypeLabel(docType: number): string {
  const rawName = getDocTypeName(docType);
  return DOC_TYPE_LABELS[rawName] ?? rawName;
}

function getUniverseBadgeVariant(universe: DocUniverse): NonNullable<BadgeProps['variant']> {
  switch (universe) {
    case 'stze':
      return 'primary';
    case 'memb':
    case 'invt':
      return 'consensus';
    case 'snap':
      return 'warning';
    case 'cmnt':
    default:
      return 'neutral';
  }
}

export function LocalStorageView({
  identity,
  communities,
  activeProjection,
  sidebarCollapsed,
  busy,
  seedProgress,
  onToggleSidebar,
  onOpenCommunity,
  onNotifyStatus,
  onSeedDataset,
  onResetAllData,
  loadAllPackets,
  loadAllChatFiles,
  onEnterPlayground,
}: LocalStorageViewProps) {
  const [activeTab, setActiveTab] = useState<LocalStorageTab>('packets');
  const [searchOpen, setSearchOpen] = useState(false);
  const [seedScale, setSeedScale] = useState<SeedScale>('large');
  const [seedToolsOpen, setSeedToolsOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [packets, setPackets] = useState<StoredPacketRecord[]>([]);
  const [chatFiles, setChatFiles] = useState<StoredChatFileRecord[]>([]);
  const [selectedPacket, setSelectedPacket] = useState<StoredPacketRecord | null>(null);
  const [selectedChatFile, setSelectedChatFile] = useState<StoredChatFileRecord | null>(null);
  const [decodedChatByScope, setDecodedChatByScope] = useState<
    Readonly<Record<string, readonly InspectedDocument[]>>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [communityFilter, setCommunityFilter] = useState<string>('all');
  const [universeFilter, setUniverseFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visiblePacketCount, setVisiblePacketCount] = useState(PACKETS_PAGE_SIZE);
  const [decodedByDocId, setDecodedByDocId] = useState<Readonly<Record<string, InspectedDocument>>>(
    {},
  );
  const [decodeErrorByDocId, setDecodeErrorByDocId] = useState<Readonly<Record<string, string>>>(
    {},
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rows, chats] = await Promise.all([loadAllPackets(), loadAllChatFiles()]);
      setPackets(rows);
      setChatFiles(chats);
      setVisiblePacketCount(PACKETS_PAGE_SIZE);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [loadAllChatFiles, loadAllPackets]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setVisiblePacketCount(PACKETS_PAGE_SIZE);
  }, [communityFilter, universeFilter, searchQuery]);

  const communityTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const comm of communities) {
      map.set(comm.communityId, comm.title);
    }
    return map;
  }, [communities]);

  const authorNameByPub = useMemo(() => {
    const map = new Map<string, string>();
    map.set(identity.publicKeyHex, `${identity.displayName} (você)`);
    for (const member of activeProjection?.members ?? []) {
      if (member.displayName && member.pubHex !== identity.publicKeyHex) {
        map.set(member.pubHex, member.displayName);
      }
    }
    return map;
  }, [activeProjection?.members, identity.displayName, identity.publicKeyHex]);

  const subjectTitleByScope = useMemo(() => {
    const map = new Map<string, string>();
    for (const subj of activeProjection?.subjects ?? []) {
      map.set(subj.scope, subj.title);
    }
    return map;
  }, [activeProjection?.subjects]);

  const storageByCommunity = useMemo(() => {
    const stats = new Map<string, { count: number; bytes: number }>();
    for (const pkt of packets) {
      const curr = stats.get(pkt.communityId);
      if (curr) {
        curr.count += 1;
        curr.bytes += pkt.rawBytes.length;
      } else {
        stats.set(pkt.communityId, { count: 1, bytes: pkt.rawBytes.length });
      }
    }
    return stats;
  }, [packets]);

  const totalBytes = useMemo(
    () => packets.reduce((sum, p) => sum + p.rawBytes.length, 0),
    [packets],
  );

  const totalChatBytes = useMemo(
    () => chatFiles.reduce((sum, f) => sum + f.rawChatBytes.length, 0),
    [chatFiles],
  );

  const filteredPackets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return packets.filter((pkt) => {
      if (communityFilter !== 'all' && pkt.communityId !== communityFilter) {
        return false;
      }
      if (universeFilter !== 'all' && pkt.universe !== universeFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      const docTypeRaw = getDocTypeName(pkt.docType).toLowerCase();
      const docTypeLabel = getDocTypeLabel(pkt.docType).toLowerCase();
      const universeLabel = getUniverseLabel(pkt.universe).toLowerCase();
      const authorName = (authorNameByPub.get(pkt.authorPubHex) ?? '').toLowerCase();
      const commTitle = (communityTitleById.get(pkt.communityId) ?? '').toLowerCase();
      return (
        pkt.docIdHex.toLowerCase().includes(q) ||
        pkt.authorPubHex.toLowerCase().includes(q) ||
        pkt.communityId.toLowerCase().includes(q) ||
        docTypeRaw.includes(q) ||
        docTypeLabel.includes(q) ||
        universeLabel.includes(q) ||
        authorName.includes(q) ||
        commTitle.includes(q)
      );
    });
  }, [authorNameByPub, communityFilter, communityTitleById, packets, searchQuery, universeFilter]);

  const copyText = async (value: string, successMessage: string) => {
    try {
      await navigator.clipboard?.writeText(value);
      onNotifyStatus(successMessage);
    } catch {
      onNotifyStatus(value);
    }
  };

  const openPacketDetails = async (pkt: StoredPacketRecord) => {
    setSelectedChatFile(null);
    setSelectedPacket(pkt);
    if (decodedByDocId[pkt.docIdHex] || decodeErrorByDocId[pkt.docIdHex]) {
      return;
    }
    try {
      const inspected = await inspectBinaryPacket(pkt.rawBytes);
      setDecodedByDocId((prev) => ({ ...prev, [pkt.docIdHex]: inspected }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setDecodeErrorByDocId((prev) => ({ ...prev, [pkt.docIdHex]: msg }));
    }
  };

  const openChatDetails = async (chatFile: StoredChatFileRecord) => {
    setSelectedPacket(null);
    setSelectedChatFile(chatFile);
    if (decodedChatByScope[chatFile.subjectScope]) {
      return;
    }
    const rawList = decodeChatFile(chatFile.rawChatBytes);
    const inspectedList: InspectedDocument[] = [];
    for (const raw of rawList) {
      try {
        inspectedList.push(await inspectBinaryPacket(raw));
      } catch {
        // ignora pacote inválido
      }
    }
    setDecodedChatByScope((prev) => ({
      ...prev,
      [chatFile.subjectScope]: inspectedList,
    }));
  };

  const visiblePackets = useMemo(
    () => filteredPackets.slice(0, visiblePacketCount),
    [filteredPackets, visiblePacketCount],
  );
  const hasMorePackets = visiblePackets.length < filteredPackets.length;

  const tabs: ReadonlyArray<{
    readonly id: LocalStorageTab;
    readonly icon: MaterialIconName;
    readonly label: string;
    readonly count: number;
  }> = [
    { id: 'packets', icon: 'inventory_2', label: 'Pacotes', count: packets.length },
    { id: 'chats', icon: 'chat', label: 'Conversas', count: chatFiles.length },
    { id: 'communities', icon: 'groups', label: 'Comunidades', count: communities.length },
  ];

  const communityOptions = useMemo(
    () => [
      { value: 'all', label: 'Todas comunidades' },
      ...communities.map((c) => ({ value: c.communityId, label: c.title })),
    ],
    [communities],
  );

  const universeOptions = [
    { value: 'all', label: 'Todos os tipos' },
    { value: 'cmnt', label: UNIVERSE_LABELS.cmnt },
    { value: 'memb', label: UNIVERSE_LABELS.memb },
    { value: 'stze', label: UNIVERSE_LABELS.stze },
    { value: 'invt', label: UNIVERSE_LABELS.invt },
    { value: 'snap', label: UNIVERSE_LABELS.snap },
  ];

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
            <MaterialIcon name="dataset" filled />
            <h1 className="channel-title">Dados Locais</h1>
          </div>
        </div>

        <div className="channel-topbar__actions">
          {activeTab === 'packets' && (
            <button
              type="button"
              className="icon-btn"
              onClick={() =>
                setSearchOpen((prev) => {
                  if (prev) setSearchQuery('');
                  return !prev;
                })
              }
              aria-label={searchOpen ? 'Fechar busca' : 'Buscar pacotes'}
              aria-expanded={searchOpen}
              title={searchOpen ? 'Fechar busca' : 'Buscar pacotes'}
            >
              <MaterialIcon name={searchOpen ? 'search_off' : 'search'} />
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            disabled={loading}
            onClick={() => void refresh()}
            title="Atualizar dados locais"
            aria-label="Atualizar dados locais"
          >
            <MaterialIcon name="refresh" />
          </button>
        </div>
      </header>

      <div className="subview-scroll home-list-surface">
        <div className="subview-container px-4 pb-6 md:px-6">
          {searchOpen && activeTab === 'packets' && (
            <div className="home-search-bar">
              <input
                type="search"
                className="home-search-input"
                aria-label="Buscar por docId, autor, comunidade ou tipo"
                placeholder="Buscar por docId, autor, comunidade ou tipo..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
              />
            </div>
          )}

          {/* Resumo enxuto do nó */}
          <p className="m-0 border-b border-border-subtle py-2.5 text-xs text-on-surface-variant gov-tabular">
            <strong className="font-semibold text-on-surface">
              {formatByteSize(totalBytes + totalChatBytes)}
            </strong>{' '}
            em uso no dispositivo · {packets.length} pacotes · {chatFiles.length} conversas ·{' '}
            {communities.length} {communities.length === 1 ? 'comunidade' : 'comunidades'}
          </p>

          <div
            className="home-filter-pills"
            style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
            role="tablist"
            aria-label="Dados armazenados localmente"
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

          {activeTab === 'packets' && (
            <section className="flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <SelectMenu
                    value={communityFilter}
                    options={communityOptions}
                    onChange={setCommunityFilter}
                    icon="category"
                    variant="pill"
                    active={communityFilter !== 'all'}
                    ariaLabel="Filtrar por comunidade"
                  />
                  <SelectMenu
                    value={universeFilter}
                    options={universeOptions}
                    onChange={setUniverseFilter}
                    icon="filter_list"
                    variant="pill"
                    active={universeFilter !== 'all'}
                    ariaLabel="Filtrar por universo"
                  />
                </div>

                {filteredPackets.length !== packets.length && (
                  <span className="text-xs text-on-surface-variant gov-tabular">
                    {filteredPackets.length} de {packets.length}
                  </span>
                )}
              </div>

              {error && (
                <div className="banner banner--error my-3" role="alert">
                  <MaterialIcon name="warning" />
                  <span>{error}</span>
                </div>
              )}

              {loading ? (
                <div className="empty-state">
                  <MaterialIcon name="sync" />
                  <p className="md-body-medium">Lendo pacotes locais...</p>
                </div>
              ) : filteredPackets.length === 0 ? (
                <div className="empty-state">
                  <MaterialIcon name="inventory_2" />
                  <h2 className="md-title-medium">Nenhum pacote encontrado</h2>
                  <p className="md-body-medium">
                    Nenhum pacote corresponde aos filtros selecionados.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-col" role="list">
                    {visiblePackets.map((pkt) => {
                      const authorLabel =
                        authorNameByPub.get(pkt.authorPubHex) ?? shortHex(pkt.authorPubHex);

                      return (
                        <button
                          key={pkt.docIdHex}
                          type="button"
                          role="listitem"
                          onClick={() => void openPacketDetails(pkt)}
                          className="flex min-h-13 w-full cursor-pointer items-center justify-between gap-3 border-0 border-b border-outline-variant/50 bg-transparent px-1 py-3 text-left transition-colors hover:bg-surface-subtle"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={getUniverseBadgeVariant(pkt.universe)}>
                                {getUniverseLabel(pkt.universe)}
                              </Badge>
                              <span className="truncate text-sm font-medium text-on-surface">
                                {getDocTypeLabel(pkt.docType)}
                              </span>
                            </div>
                            <div className="mt-1 truncate text-xs text-on-surface-variant gov-tabular">
                              {authorLabel} · {pkt.rawBytes.length} B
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

                  {hasMorePackets && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <span className="md-label-medium gov-tabular">
                        Exibindo {visiblePackets.length} de {filteredPackets.length} pacotes
                      </span>
                      <Button
                        variant="outlined"
                        size="sm"
                        onClick={() => setVisiblePacketCount((prev) => prev + PACKETS_PAGE_SIZE)}
                      >
                        <MaterialIcon name="expand_more" />
                        <span>Carregar mais (+30)</span>
                      </Button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {activeTab === 'chats' && (
            <section className="flex flex-col">
              {chatFiles.length === 0 ? (
                <div className="empty-state">
                  <MaterialIcon name="chat" />
                  <h2 className="md-title-medium">Nenhuma conversa compactada</h2>
                  <p className="md-body-medium">
                    As conversas e rascunhos compactados salvos neste nó aparecerão aqui.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col" role="list">
                  {chatFiles.map((cf) => {
                    const subjectTitle = subjectTitleByScope.get(cf.subjectScope);

                    return (
                      <button
                        key={cf.subjectScope}
                        type="button"
                        role="listitem"
                        onClick={() => void openChatDetails(cf)}
                        className="flex min-h-13 w-full cursor-pointer items-center justify-between gap-3 border-0 border-b border-outline-variant/50 bg-transparent px-1 py-3 text-left transition-colors hover:bg-surface-subtle"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="neutral">{UNIVERSE_LABELS.chat}</Badge>
                            <span className="truncate text-sm font-medium text-on-surface">
                              {subjectTitle ?? cf.subjectScope}
                            </span>
                          </div>
                          <div className="mt-1 truncate text-xs text-on-surface-variant gov-tabular">
                            {cf.messageCount} msg(s) · {formatByteSize(cf.rawChatBytes.length)}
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
              )}
            </section>
          )}

          {activeTab === 'communities' && (
            <section className="flex flex-col">
              {communities.length === 0 ? (
                <div className="empty-state">
                  <MaterialIcon name="groups" />
                  <h2 className="md-title-medium">Nenhuma comunidade salva</h2>
                  <p className="md-body-medium">Nenhuma comunidade salva neste nó ainda.</p>
                </div>
              ) : (
                <div className="flex flex-col" role="list">
                  {communities.map((comm) => {
                    const stats = storageByCommunity.get(comm.communityId);
                    const packetCount = stats?.count ?? 0;
                    const byteCount = stats?.bytes ?? 0;
                    const isActive = activeProjection?.communityId === comm.communityId;
                    return (
                      <button
                        key={comm.communityId}
                        type="button"
                        role="listitem"
                        onClick={() => onOpenCommunity(comm.communityId)}
                        className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 border-0 border-b border-outline-variant/50 bg-transparent px-1 py-3 text-left transition-colors hover:bg-surface-subtle"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-on-surface">
                              {comm.title}
                            </span>
                            {isActive && <Badge variant="primary">Ativa</Badge>}
                          </div>
                          <div className="mt-0.5 text-xs text-on-surface-variant gov-tabular">
                            {formatByteSize(byteCount)} · {packetCount}{' '}
                            {packetCount === 1 ? 'pacote' : 'pacotes'} · {comm.relays.length}{' '}
                            {comm.relays.length === 1 ? 'relay' : 'relays'} ·{' '}
                            {formatDateMs(comm.createdAtMs)}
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
              )}
            </section>
          )}

          {HIDE_TEST_TOOLS ? (
            <div className="mt-6">
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmResetOpen(true)}
              >
                <MaterialIcon name="delete_forever" className="text-[18px]" />
                <span>Resetar todos os dados</span>
              </Button>
            </div>
          ) : (
            <details
              className="progressive-details mt-6"
              onToggle={(e) => setSeedToolsOpen(e.currentTarget.open)}
            >
              <summary>
                <span className="btn-row">
                  <MaterialIcon name="science" />
                  <span>Ferramentas de teste e reset local</span>
                </span>
                <MaterialIcon name={seedToolsOpen ? 'expand_less' : 'expand_more'} />
              </summary>

              <div className="progressive-details__body">
                <p className="md-body-medium">
                  Gere comunidades, membros, categorias, assuntos, propostas e picks locais para
                  testar desempenho e navegação.
                </p>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-on-surface-variant">
                    Escala do Seed
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <SelectMenu
                      value={seedScale}
                      options={(Object.keys(SEED_SCALE_CONFIGS) as SeedScale[]).map((key) => ({
                        value: key,
                        label: SEED_SCALE_CONFIGS[key].label,
                      }))}
                      onChange={(val) => setSeedScale(val as SeedScale)}
                      icon="sort"
                      variant="pill"
                      ariaLabel="Selecionar escala do seed"
                    />
                  </div>
                  <span className="text-xs text-on-surface-variant">
                    {SEED_SCALE_CONFIGS[seedScale].description}
                  </span>
                </div>

                {seedProgress && <p className="md-body-medium">{seedProgress}</p>}

                <div className="flex flex-wrap gap-2.5">
                  <Button
                    variant="outlined"
                    size="sm"
                    disabled={busy}
                    onClick={() => void onSeedDataset(seedScale)}
                  >
                    <MaterialIcon name="dataset" className="text-[18px]" />
                    <span>
                      {busy && seedProgress
                        ? 'Gerando seed...'
                        : `Popular Seed (${SEED_SCALE_CONFIGS[seedScale].label})`}
                    </span>
                  </Button>

                  {onEnterPlayground && (
                    <Button
                      variant="outlined"
                      size="sm"
                      disabled={busy}
                      onClick={onEnterPlayground}
                    >
                      <MaterialIcon name="science" className="text-[18px]" />
                      <span>Abrir Modo Playground (Sandbox)</span>
                    </Button>
                  )}

                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmResetOpen(true)}
                  >
                    <MaterialIcon name="delete_forever" className="text-[18px]" />
                    <span>Resetar todos os dados</span>
                  </Button>
                </div>
              </div>
            </details>
          )}
        </div>
      </div>

      <Drawer
        open={selectedPacket !== null || selectedChatFile !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedPacket(null);
            setSelectedChatFile(null);
          }
        }}
        title={
          selectedPacket
            ? getDocTypeLabel(selectedPacket.docType)
            : selectedChatFile
              ? (subjectTitleByScope.get(selectedChatFile.subjectScope) ??
                selectedChatFile.subjectScope)
              : ''
        }
        headerExtra={
          selectedPacket ? (
            <Badge variant={getUniverseBadgeVariant(selectedPacket.universe)}>
              {getUniverseLabel(selectedPacket.universe)}
            </Badge>
          ) : selectedChatFile ? (
            <Badge variant="neutral">{UNIVERSE_LABELS.chat}</Badge>
          ) : undefined
        }
        size="md"
        closeLabel="Fechar detalhes"
      >
        {selectedPacket && (
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1 border-b border-border-subtle pb-3 text-xs text-on-surface-variant gov-tabular">
              <span>
                <strong className="text-on-surface">Autor:</strong>{' '}
                {authorNameByPub.get(selectedPacket.authorPubHex) ??
                  shortHex(selectedPacket.authorPubHex)}
              </span>
              <span>
                <strong className="text-on-surface">Comunidade:</strong>{' '}
                {communityTitleById.get(selectedPacket.communityId) ?? selectedPacket.communityId}
              </span>
              <span>
                <strong className="text-on-surface">Sequência:</strong> #{selectedPacket.seq} ·{' '}
                {selectedPacket.rawBytes.length} B
              </span>
              <span>
                <strong className="text-on-surface">Salvo em:</strong>{' '}
                {formatDateMs(selectedPacket.storedAtMs)}
              </span>
            </div>

            {decodeErrorByDocId[selectedPacket.docIdHex] ? (
              <p className="md-body-medium text-removal">
                Erro ao decodificar pacote: {decodeErrorByDocId[selectedPacket.docIdHex]}
              </p>
            ) : !decodedByDocId[selectedPacket.docIdHex] ? (
              <p className="md-body-medium">Decodificando blocos TLV...</p>
            ) : (
              (() => {
                const decoded = decodedByDocId[selectedPacket.docIdHex]!;
                return (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-on-surface">
                        Blocos TLV ({decoded.blocks.length})
                      </span>
                      <Button
                        variant="outlined"
                        size="sm"
                        onClick={() => void copyText(decoded.docIdHex, 'docIdHex copiado.')}
                      >
                        <MaterialIcon name="content_copy" className="text-[15px]" />
                        <span>Copiar docId</span>
                      </Button>
                    </div>
                    <div className="md-label-medium mono break-all">
                      <strong>docIdHex:</strong> {decoded.docIdHex}
                    </div>
                    <div className="md-label-medium mono break-all">
                      <strong>authorPubHex:</strong> {decoded.authorPubHex}
                    </div>
                    {decoded.scope && (
                      <div className="md-label-medium mono break-all">
                        <strong>scope:</strong> {decoded.scope}
                      </div>
                    )}
                    {decoded.parentHashHex && (
                      <div className="md-label-medium mono break-all">
                        <strong>parentHashHex:</strong> {decoded.parentHashHex}
                      </div>
                    )}
                    <div className="flex flex-col gap-2 border-t border-border-subtle pt-2.5">
                      {decoded.blocks.map((blk, idx) => (
                        <div
                          key={`${blk.tag}-${idx}`}
                          className="md-body-medium border-l-2 border-outline-variant pl-2.5 break-words"
                        >
                          <span className="mono md-label-medium">
                            [{blk.tagName} ({blk.byteLength} B)]
                          </span>{' '}
                          {blk.displayValue}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        )}

        {selectedChatFile && (
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1 border-b border-border-subtle pb-3 text-xs text-on-surface-variant gov-tabular">
              <span>
                <strong className="text-on-surface">Comunidade:</strong>{' '}
                {communityTitleById.get(selectedChatFile.communityId) ??
                  selectedChatFile.communityId}
              </span>
              <span>
                <strong className="text-on-surface">Mensagens:</strong>{' '}
                {selectedChatFile.messageCount} · {selectedChatFile.activeDraftCount} rascunho(s)
                ativo(s) · {formatByteSize(selectedChatFile.rawChatBytes.length)}
              </span>
              <span>
                <strong className="text-on-surface">Compactado em:</strong>{' '}
                {formatDateMs(selectedChatFile.updatedAtMs)}
              </span>
              <span className="mono break-all">
                <strong className="font-sans text-on-surface">Scope:</strong>{' '}
                {selectedChatFile.subjectScope}
              </span>
            </div>

            {!decodedChatByScope[selectedChatFile.subjectScope] ? (
              <p className="md-body-medium">Decodificando conversa...</p>
            ) : decodedChatByScope[selectedChatFile.subjectScope]!.length === 0 ? (
              <p className="md-body-medium">Conversa vazia.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {decodedChatByScope[selectedChatFile.subjectScope]!.map((item) => (
                  <div
                    key={item.docIdHex}
                    className="md-body-medium border-l-2 border-outline-variant pl-2.5 break-words"
                  >
                    <strong className="mono md-label-medium">
                      [{item.docTypeLabel} · seq #{item.seq} · {item.byteLength} B]
                    </strong>{' '}
                    <span className="mono md-label-medium">
                      {authorNameByPub.get(item.authorPubHex) ?? shortHex(item.authorPubHex)}
                    </span>
                    {' · '}
                    {item.blocks.map((b) => `${b.tagName}=${b.displayValue}`).join(' | ')}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Drawer>

      <Dialog
        open={confirmResetOpen}
        onOpenChange={setConfirmResetOpen}
        title="Resetar todos os dados locais"
        description="Esta ação apaga permanentemente sua identidade local, comunidades, pacotes e conversas armazenados neste navegador."
        closeLabel="Cancelar reset"
      >
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outlined" disabled={busy} onClick={() => setConfirmResetOpen(false)}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              setConfirmResetOpen(false);
              void onResetAllData();
            }}
          >
            <MaterialIcon name="warning" className="text-[18px]" />
            <span>Confirmar reset total</span>
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
