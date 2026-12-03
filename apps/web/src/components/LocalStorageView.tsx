import { type InspectedDocument, inspectBinaryPacket } from '@sintetizing/domain';
import type {
  CommunityRecord,
  LocalIdentity,
  StoredChatFileRecord,
  StoredPacketRecord,
} from '@sintetizing/storage';
import { decodeChatFile, getDocTypeName } from '@sintetizing/wire';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDateMs, shortHex, universeChipClass } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';

export interface LocalStorageViewProps {
  readonly identity: LocalIdentity;
  readonly communities: readonly CommunityRecord[];
  readonly loadAllPackets: () => Promise<StoredPacketRecord[]>;
  readonly loadAllChatFiles: () => Promise<StoredChatFileRecord[]>;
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

export function LocalStorageView({
  identity,
  communities,
  loadAllPackets,
  loadAllChatFiles,
}: LocalStorageViewProps) {
  const [activeTab, setActiveTab] = useState<LocalStorageTab>('packets');
  const [identityOpen, setIdentityOpen] = useState(false);
  const [packets, setPackets] = useState<StoredPacketRecord[]>([]);
  const [chatFiles, setChatFiles] = useState<StoredChatFileRecord[]>([]);
  const [expandedChatScope, setExpandedChatScope] = useState<string | null>(null);
  const [decodedChatByScope, setDecodedChatByScope] = useState<
    Readonly<Record<string, readonly InspectedDocument[]>>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [communityFilter, setCommunityFilter] = useState<string>('all');
  const [universeFilter, setUniverseFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visiblePacketCount, setVisiblePacketCount] = useState(PACKETS_PAGE_SIZE);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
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

  const totalBytes = useMemo(
    () => packets.reduce((sum, p) => sum + p.rawBytes.length, 0),
    [packets],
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
      const docTypeName = getDocTypeName(pkt.docType).toLowerCase();
      return (
        pkt.docIdHex.toLowerCase().includes(q) ||
        pkt.authorPubHex.toLowerCase().includes(q) ||
        pkt.communityId.toLowerCase().includes(q) ||
        docTypeName.includes(q)
      );
    });
  }, [communityFilter, packets, searchQuery, universeFilter]);

  const handleToggleInspect = async (pkt: StoredPacketRecord) => {
    if (expandedDocId === pkt.docIdHex) {
      setExpandedDocId(null);
      return;
    }
    setExpandedDocId(pkt.docIdHex);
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

  const handleToggleInspectChatFile = async (chatFile: StoredChatFileRecord) => {
    if (expandedChatScope === chatFile.subjectScope) {
      setExpandedChatScope(null);
      return;
    }
    setExpandedChatScope(chatFile.subjectScope);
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

  const totalChatBytes = useMemo(
    () => chatFiles.reduce((sum, f) => sum + f.rawChatBytes.length, 0),
    [chatFiles],
  );

  const visiblePackets = useMemo(
    () => filteredPackets.slice(0, visiblePacketCount),
    [filteredPackets, visiblePacketCount],
  );
  const hasMorePackets = visiblePackets.length < filteredPackets.length;

  return (
    <div className="stack">
      <section
        className="stack-sm"
        style={{ paddingBottom: 12, borderBottom: '1px solid var(--gov-border-subtle)' }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <div className="btn-row">
            <MaterialIcon name="dataset" />
            <h2 className="md-title-medium">Resumo do Armazenamento Local</h2>
          </div>
          <button
            type="button"
            className="btn btn--sm btn--outlined"
            style={{ flexShrink: 0 }}
            onClick={() => void refresh()}
            disabled={loading}
          >
            <MaterialIcon name="refresh" />
            <span>Atualizar</span>
          </button>
        </div>

        <div className="kv-strip" style={{ marginBottom: 14 }}>
          <div className="kv-box">
            <span className="md-label-medium">Comunidades salvas</span>
            <strong className="md-title-medium gov-tabular">{communities.length}</strong>
          </div>
          <div className="kv-box">
            <span className="md-label-medium">Pacotes armazenados</span>
            <strong className="md-title-medium gov-tabular">{packets.length}</strong>
          </div>
          <div className="kv-box">
            <span className="md-label-medium">Conversas compactadas</span>
            <strong className="md-title-medium gov-tabular">
              {chatFiles.length} ({formatByteSize(totalChatBytes)})
            </strong>
          </div>
          <div className="kv-box">
            <span className="md-label-medium">Tamanho bruto total</span>
            <strong className="md-title-medium gov-tabular">{formatByteSize(totalBytes)}</strong>
          </div>
        </div>

        <details
          className="progressive-details"
          onToggle={(e) => setIdentityOpen(e.currentTarget.open)}
        >
          <summary>
            <span className="btn-row">
              <MaterialIcon name="key" />
              <span>Identidade deste nó · {identity.displayName}</span>
            </span>
            <MaterialIcon name={identityOpen ? 'expand_less' : 'expand_more'} />
          </summary>
          <div className="progressive-details__body">
            <div className="stack-xs">
              <span className="md-label-medium">Chave Pública (Ed25519)</span>
              <span className="md-body-medium mono" style={{ wordBreak: 'break-all' }}>
                {identity.publicKeyHex}
              </span>
            </div>
            <div className="stack-xs">
              <span className="md-label-medium">Chave Privada</span>
              <span className="md-body-medium">
                Armazenada localmente (32 bytes, nunca enviada à rede)
              </span>
            </div>
            <div className="stack-xs">
              <span className="md-label-medium">Criada em</span>
              <span className="md-body-medium">{formatDateMs(identity.createdAtMs)}</span>
            </div>
          </div>
        </details>
      </section>

      <div
        className="discord-tabs tabs-scroll"
        role="tablist"
        aria-label="Dados armazenados localmente"
        style={{ minWidth: 0, maxWidth: '100%' }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'packets'}
          className={activeTab === 'packets' ? 'discord-tab discord-tab--active' : 'discord-tab'}
          style={{
            flexShrink: 0,
            whiteSpace: 'nowrap',
            fontSize: '0.8125rem',
            padding: '8px 10px',
          }}
          onClick={() => setActiveTab('packets')}
        >
          <MaterialIcon name="inventory_2" />
          <span>Pacotes ({packets.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'chats'}
          className={activeTab === 'chats' ? 'discord-tab discord-tab--active' : 'discord-tab'}
          style={{
            flexShrink: 0,
            whiteSpace: 'nowrap',
            fontSize: '0.8125rem',
            padding: '8px 10px',
          }}
          onClick={() => setActiveTab('chats')}
        >
          <MaterialIcon name="chat" />
          <span>Conversas ({chatFiles.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'communities'}
          className={
            activeTab === 'communities' ? 'discord-tab discord-tab--active' : 'discord-tab'
          }
          style={{
            flexShrink: 0,
            whiteSpace: 'nowrap',
            fontSize: '0.8125rem',
            padding: '8px 10px',
          }}
          onClick={() => setActiveTab('communities')}
        >
          <MaterialIcon name="groups" />
          <span>Comunidades ({communities.length})</span>
        </button>
      </div>

      {activeTab === 'packets' && (
        <section className="stack-sm">
          <div className="card__header">
            <div className="btn-row">
              <MaterialIcon name="inventory_2" />
              <h2 className="md-title-medium">
                Pacotes armazenados ({filteredPackets.length}
                {filteredPackets.length !== packets.length ? ` de ${packets.length}` : ''})
              </h2>
            </div>
          </div>

          <div className="stack-xs" style={{ marginBottom: 12 }}>
            <div className="row-2">
              <select
                className="select"
                aria-label="Filtrar por comunidade"
                value={communityFilter}
                onChange={(e) => setCommunityFilter(e.target.value)}
              >
                <option value="all">Todas as comunidades</option>
                {communities.map((c) => (
                  <option key={c.communityId} value={c.communityId}>
                    {c.title}
                  </option>
                ))}
              </select>

              <select
                className="select"
                aria-label="Filtrar por universo"
                value={universeFilter}
                onChange={(e) => setUniverseFilter(e.target.value)}
              >
                <option value="all">Todos universos</option>
                <option value="cmnt">.cmnt</option>
                <option value="memb">.memb</option>
                <option value="stze">.stze</option>
                <option value="invt">.invt</option>
                <option value="snap">.snap</option>
              </select>
            </div>

            <input
              type="search"
              className="input"
              aria-label="Buscar por docId, autor ou tipo"
              placeholder="Buscar por docId, autor ou tipo..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {error && (
            <div className="banner banner--error" role="alert" style={{ marginBottom: 12 }}>
              <MaterialIcon name="warning" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="empty-box">
              <p className="md-body-medium">Lendo pacotes locais...</p>
            </div>
          ) : filteredPackets.length === 0 ? (
            <div className="empty-box">
              <p className="md-body-medium">Nenhum pacote encontrado com os filtros atuais.</p>
            </div>
          ) : (
            <>
              <div className="entity-list">
                {visiblePackets.map((pkt) => {
                  const isExpanded = expandedDocId === pkt.docIdHex;
                  const decoded = decodedByDocId[pkt.docIdHex];
                  const decodeError = decodeErrorByDocId[pkt.docIdHex];
                  const commTitle = communityTitleById.get(pkt.communityId) ?? pkt.communityId;

                  return (
                    <article
                      key={pkt.docIdHex}
                      className="entity-row"
                      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="btn-row" style={{ gap: 6, marginBottom: 2 }}>
                            <span className={universeChipClass(pkt.universe)}>{pkt.universe}</span>
                            <strong className="md-title-medium">
                              {getDocTypeName(pkt.docType)} · seq #{pkt.seq}
                            </strong>
                          </div>
                          <div
                            className="md-label-medium mono"
                            style={{ overflowWrap: 'anywhere', wordBreak: 'normal' }}
                          >
                            docId: {shortHex(pkt.docIdHex)} · autor: {shortHex(pkt.authorPubHex)} ·{' '}
                            {pkt.rawBytes.length} B
                          </div>
                          <div className="md-label-medium">
                            {commTitle} · salvo em {formatDateMs(pkt.storedAtMs)}
                          </div>
                        </div>

                        <button
                          type="button"
                          className="btn btn--sm btn--outlined"
                          onClick={() => void handleToggleInspect(pkt)}
                        >
                          <MaterialIcon name={isExpanded ? 'expand_less' : 'expand_more'} />
                          <span>{isExpanded ? 'Ocultar TLV' : 'Inspecionar TLV'}</span>
                        </button>
                      </div>

                      {isExpanded && (
                        <div
                          style={{
                            marginTop: 4,
                            padding: '10px 12px',
                            borderTop: '1px solid var(--gov-border-subtle)',
                            background: 'var(--surface-subtle)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                          }}
                        >
                          {decodeError ? (
                            <span className="md-body-medium">
                              Erro ao decodificar pacote: {decodeError}
                            </span>
                          ) : !decoded ? (
                            <span className="md-body-medium">Decodificando blocos TLV...</span>
                          ) : (
                            <>
                              <div
                                className="md-label-medium mono"
                                style={{ wordBreak: 'break-all' }}
                              >
                                <strong>docIdHex:</strong> {decoded.docIdHex}
                              </div>
                              <div
                                className="md-label-medium mono"
                                style={{ wordBreak: 'break-all' }}
                              >
                                <strong>authorPubHex:</strong> {decoded.authorPubHex}
                              </div>
                              {decoded.scope && (
                                <div className="md-label-medium mono">
                                  <strong>scope:</strong> {decoded.scope}
                                </div>
                              )}
                              {decoded.parentHashHex && (
                                <div
                                  className="md-label-medium mono"
                                  style={{ wordBreak: 'break-all' }}
                                >
                                  <strong>parentHashHex:</strong> {decoded.parentHashHex}
                                </div>
                              )}
                              <div className="md-label-medium" style={{ marginTop: 4 }}>
                                <strong>Blocos TLV ({decoded.blocks.length}):</strong>
                              </div>
                              {decoded.blocks.map((blk, idx) => (
                                <div
                                  key={`${blk.tag}-${idx}`}
                                  className="md-body-medium"
                                  style={{
                                    paddingLeft: 10,
                                    borderLeft: '2px solid var(--gov-border-default)',
                                    wordBreak: 'break-word',
                                  }}
                                >
                                  <span className="mono md-label-medium">
                                    [{blk.tagName} ({blk.byteLength} B)]
                                  </span>{' '}
                                  {blk.displayValue}
                                </div>
                              ))}
                            </>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {hasMorePackets && (
                <div
                  style={{
                    marginTop: 12,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <span className="md-label-medium gov-tabular">
                    Exibindo {visiblePackets.length} de {filteredPackets.length} pacotes
                  </span>
                  <button
                    type="button"
                    className="btn btn--outlined"
                    onClick={() => setVisiblePacketCount((prev) => prev + PACKETS_PAGE_SIZE)}
                  >
                    <MaterialIcon name="expand_more" />
                    <span>Carregar mais (+30)</span>
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {activeTab === 'chats' && (
        <section className="stack-sm">
          <div className="card__header">
            <div className="btn-row">
              <MaterialIcon name="chat" />
              <h2 className="md-title-medium">Conversas compactadas ({chatFiles.length})</h2>
            </div>
          </div>

          {chatFiles.length === 0 ? (
            <div className="empty-box">
              <p className="md-body-medium">Nenhuma conversa compactada salva neste nó.</p>
            </div>
          ) : (
            <div className="member-list">
              {chatFiles.map((cf) => {
                const isExpanded = expandedChatScope === cf.subjectScope;
                const inspected = decodedChatByScope[cf.subjectScope];
                const commTitle = communityTitleById.get(cf.communityId) ?? cf.communityId;

                return (
                  <article
                    key={cf.subjectScope}
                    className="member-row"
                    style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div className="member-row__left">
                        <span className="chip chip--cmnt">.chat</span>
                        <div className="member-row__text">
                          <strong className="md-title-medium mono">{cf.subjectScope}</strong>
                          <span className="md-label-medium gov-tabular">
                            {cf.messageCount} msg(s) · {cf.activeDraftCount} rascunho(s) ativo(s) ·{' '}
                            {formatByteSize(cf.rawChatBytes.length)}
                          </span>
                          <span className="md-label-medium">
                            {commTitle} · compactado em {formatDateMs(cf.updatedAtMs)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        className="btn btn--sm btn--outlined"
                        onClick={() => void handleToggleInspectChatFile(cf)}
                      >
                        <MaterialIcon name={isExpanded ? 'expand_less' : 'expand_more'} />
                        <span>{isExpanded ? 'Ocultar detalhes' : 'Inspecionar'}</span>
                      </button>
                    </div>

                    {isExpanded && (
                      <div
                        style={{
                          marginTop: 4,
                          padding: '10px 12px',
                          borderTop: '1px solid var(--gov-border-subtle)',
                          background: 'var(--surface-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        {!inspected ? (
                          <span className="md-body-medium">Decodificando conversa...</span>
                        ) : inspected.length === 0 ? (
                          <span className="md-body-medium">Conversa vazia.</span>
                        ) : (
                          inspected.map((item) => (
                            <div
                              key={item.docIdHex}
                              className="md-body-medium"
                              style={{
                                paddingLeft: 10,
                                borderLeft: '2px solid var(--gov-border-default)',
                              }}
                            >
                              <strong className="mono md-label-medium">
                                [{item.docTypeLabel} · seq #{item.seq} · {item.byteLength} B]
                              </strong>{' '}
                              <span className="mono md-label-medium">
                                {shortHex(item.authorPubHex)}
                              </span>
                              {' · '}
                              {item.blocks.map((b) => `${b.tagName}=${b.displayValue}`).join(' | ')}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'communities' && (
        <section className="stack-sm">
          <div className="card__header">
            <div className="btn-row">
              <MaterialIcon name="groups" />
              <h2 className="md-title-medium">Comunidades salvas ({communities.length})</h2>
            </div>
          </div>

          {communities.length === 0 ? (
            <div className="empty-box">
              <p className="md-body-medium">Nenhuma comunidade salva neste nó.</p>
            </div>
          ) : (
            <div className="member-list">
              {communities.map((comm) => (
                <article key={comm.communityId} className="member-row">
                  <div className="member-row__left">
                    <div className="member-row__text">
                      <strong className="md-title-medium">{comm.title}</strong>
                      <span className="md-label-medium mono">{comm.communityId}</span>
                      <span className="md-label-medium">
                        Relays: {comm.relays.length > 0 ? comm.relays.join(', ') : 'nenhum'}
                      </span>
                    </div>
                  </div>
                  <span className="md-label-medium">{formatDateMs(comm.createdAtMs)}</span>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
