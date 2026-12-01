import {
  type CommunityExternalVideoView,
  type CommunityMediaFileView,
  type CommunityProjection,
  projectCommunityFiles,
  type SubjectWorkshopView,
} from '@sintetizing/domain';
import { useEffect, useMemo, useState } from 'react';
import { formatDateMs } from '../utils/format.js';
import {
  fetchVerifiedMediaBytes,
  getExtensionForMime,
  getMediaServerOverride,
  resolveMediaServerUrl,
  setMediaServerOverride,
} from '../utils/media-client.js';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';
import { OverflowMenu, type OverflowMenuItem } from './OverflowMenu.js';

type FilesFilterKind = 'all' | 'images' | 'documents' | 'videos';

export interface CommunityFilesViewProps {
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly workshopsByScope: Readonly<Record<string, SubjectWorkshopView>>;
  readonly sidebarCollapsed: boolean;
  readonly onToggleSidebar: () => void;
  readonly onOpenProposal: (subjectScope: string, proposalDocIdHex: string) => void;
  readonly onOpenSubject: (subjectScope: string) => void;
  readonly onNotifyStatus: (msg: string) => void;
}

function formatBytesCompact(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatFileTypeLabel(mimeType: string): string {
  switch (mimeType) {
    case 'image/webp':
      return 'Imagem WebP';
    case 'application/pdf':
      return 'PDF';
    case 'text/markdown':
      return 'Markdown';
    case 'text/plain':
      return 'Texto';
    case 'text/csv':
      return 'Planilha CSV';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return 'Documento Word';
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return 'Planilha Excel';
    case 'application/vnd.oasis.opendocument.text':
      return 'Documento ODT';
    case 'application/vnd.oasis.opendocument.spreadsheet':
      return 'Planilha ODS';
    default:
      return mimeType;
  }
}

function getMediaIcon(mimeType: string): MaterialIconName {
  if (mimeType === 'image/webp') {
    return 'image';
  }
  if (mimeType === 'application/pdf') {
    return 'picture_as_pdf';
  }
  if (
    mimeType === 'text/csv' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mimeType === 'application/vnd.oasis.opendocument.spreadsheet'
  ) {
    return 'dataset';
  }
  return 'description';
}

function VerifiedMediaPreview({
  file,
  serverUrl,
  downloading,
  onDownload,
}: {
  readonly file: CommunityMediaFileView;
  readonly serverUrl: string;
  readonly downloading: boolean;
  readonly onDownload: () => void;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setObjectUrl(null);
    setError(null);

    if (file.mimeType !== 'image/webp' || !serverUrl) {
      return;
    }

    setLoading(true);
    void fetchVerifiedMediaBytes(serverUrl, file.sha256)
      .then((bytes) => {
        if (!active) {
          return;
        }
        const blob = new Blob([new Uint8Array(bytes).buffer], { type: file.mimeType });
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Imagem indisponível');
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [file.mimeType, file.sha256, serverUrl]);

  return (
    <div className="stack-sm" style={{ marginTop: 6 }}>
      {!serverUrl && (
        <span className="md-body-small" style={{ color: 'var(--md-sys-color-error)' }}>
          Configure um servidor de arquivos para visualizar esta imagem.
        </span>
      )}

      {loading && <span className="md-body-small">Carregando imagem...</span>}

      {error && (
        <span className="md-body-small" style={{ color: 'var(--md-sys-color-error)' }}>
          {error}
        </span>
      )}

      {file.mimeType === 'image/webp' && objectUrl && (
        <div
          style={{
            borderRadius: 8,
            overflow: 'hidden',
            border: '1px solid var(--gov-border-default)',
            background: 'var(--surface-subtle)',
            maxHeight: 220,
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <img
            src={objectUrl}
            alt={file.latestLabel}
            style={{ maxWidth: '100%', maxHeight: 220, objectFit: 'contain' }}
          />
        </div>
      )}

      <div className="btn-row">
        <button
          type="button"
          className="btn btn--outlined btn--sm"
          disabled={downloading || !serverUrl}
          onClick={onDownload}
        >
          <MaterialIcon name="download" />
          <span>{downloading ? 'Baixando...' : 'Baixar arquivo'}</span>
        </button>
      </div>
    </div>
  );
}

export function CommunityFilesView({
  communityTitle,
  projection,
  workshopsByScope,
  sidebarCollapsed,
  onToggleSidebar,
  onOpenProposal,
  onOpenSubject,
  onNotifyStatus,
}: CommunityFilesViewProps) {
  const [filter, setFilter] = useState<FilesFilterKind>('all');
  const [includeDrafts, setIncludeDrafts] = useState(true);
  const [query, setQuery] = useState('');
  const [serverOverrideInput, setServerOverrideInput] = useState(() => getMediaServerOverride());
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [expandedPreviewSha, setExpandedPreviewSha] = useState<string | null>(null);
  const [downloadingSha, setDownloadingSha] = useState<string | null>(null);
  const [downloadErrors, setDownloadErrors] = useState<Readonly<Record<string, string>>>({});

  const configuredMediaServerUrl = projection?.activeConfig?.mediaServerUrl ?? null;
  const orphanRetentionDays = projection?.activeConfig?.mediaOrphanDays ?? 15;
  const activeMediaServerUrl = resolveMediaServerUrl(configuredMediaServerUrl);

  useEffect(() => {
    if (!showServerConfig) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowServerConfig(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showServerConfig]);

  const filesIndex = useMemo(
    () =>
      projectCommunityFiles(projection, workshopsByScope, {
        includeDrafts,
      }),
    [includeDrafts, projection, workshopsByScope],
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredMedia = useMemo(() => {
    return filesIndex.mediaFiles.filter((file) => {
      if (filter === 'videos') {
        return false;
      }
      if (filter === 'images' && file.mimeType !== 'image/webp') {
        return false;
      }
      if (filter === 'documents' && file.mimeType === 'image/webp') {
        return false;
      }
      if (!normalizedQuery) {
        return true;
      }
      return (
        file.latestLabel.toLowerCase().includes(normalizedQuery) ||
        file.sha256.includes(normalizedQuery) ||
        file.usages.some(
          (u) =>
            u.title.toLowerCase().includes(normalizedQuery) ||
            u.subjectTitle.toLowerCase().includes(normalizedQuery),
        )
      );
    });
  }, [filesIndex.mediaFiles, filter, normalizedQuery]);

  const filteredVideos = useMemo(() => {
    if (filter !== 'all' && filter !== 'videos') {
      return [] as readonly CommunityExternalVideoView[];
    }
    return filesIndex.externalVideos.filter((video) => {
      if (!normalizedQuery) {
        return true;
      }
      return (
        video.latestLabel.toLowerCase().includes(normalizedQuery) ||
        video.url.toLowerCase().includes(normalizedQuery) ||
        video.provider.toLowerCase().includes(normalizedQuery) ||
        video.usages.some(
          (u) =>
            u.title.toLowerCase().includes(normalizedQuery) ||
            u.subjectTitle.toLowerCase().includes(normalizedQuery),
        )
      );
    });
  }, [filesIndex.externalVideos, filter, normalizedQuery]);

  const copySha = async (sha: string) => {
    try {
      await navigator.clipboard.writeText(sha);
      onNotifyStatus(`Código SHA-256 (${sha.slice(0, 12)}) copiado.`);
    } catch {
      onNotifyStatus(`Código SHA-256: ${sha}`);
    }
  };

  const copyVideoUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      onNotifyStatus('Link do vídeo copiado.');
    } catch {
      onNotifyStatus(url);
    }
  };

  const handleDownloadFile = async (file: CommunityMediaFileView) => {
    if (!activeMediaServerUrl) {
      setDownloadErrors((prev) => ({
        ...prev,
        [file.sha256]: 'Configure um servidor de arquivos para baixar este item.',
      }));
      return;
    }

    setDownloadingSha(file.sha256);
    setDownloadErrors((prev) => {
      if (!prev[file.sha256]) {
        return prev;
      }
      const next = { ...prev };
      delete next[file.sha256];
      return next;
    });

    try {
      const bytes = await fetchVerifiedMediaBytes(activeMediaServerUrl, file.sha256);
      const blob = new Blob([new Uint8Array(bytes).buffer], { type: file.mimeType });
      const url = URL.createObjectURL(blob);
      const ext = getExtensionForMime(file.mimeType);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${file.latestLabel.replace(/[^\w.-]+/g, '_')}.${ext}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: unknown) {
      setDownloadErrors((prev) => ({
        ...prev,
        [file.sha256]: err instanceof Error ? err.message : 'Falha ao baixar arquivo.',
      }));
    } finally {
      setDownloadingSha((curr) => (curr === file.sha256 ? null : curr));
    }
  };

  const renderUsagesList = (
    usages: CommunityMediaFileView['usages'] | CommunityExternalVideoView['usages'],
  ) => {
    if (usages.length === 0) {
      return null;
    }

    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', minWidth: 0 }}>
        {usages.map((usage) => (
          <button
            key={`${usage.sourceKind}-${usage.docIdHex}`}
            type="button"
            onClick={() => {
              if (usage.sourceKind === 'PROPOSAL') {
                onOpenProposal(usage.subjectScope, usage.docIdHex);
              } else {
                onOpenSubject(usage.subjectScope);
              }
            }}
            style={{
              padding: '2px 0',
              border: 'none',
              background: 'transparent',
              color: 'var(--gov-primary)',
              font: 'inherit',
              fontSize: '0.8125rem',
              fontWeight: 500,
              textAlign: 'left',
              cursor: 'pointer',
              minWidth: 0,
              overflowWrap: 'anywhere',
              whiteSpace: 'normal',
            }}
          >
            {usage.sourceKind === 'PROPOSAL' ? 'Proposta' : 'Rascunho'}: {usage.title} (
            {usage.subjectTitle})
          </button>
        ))}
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
            <MaterialIcon name="folder_open" />
            <h1 className="channel-title" title={communityTitle}>
              Arquivos
            </h1>
          </div>
        </div>

        <div className="channel-topbar__actions">
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => setShowServerConfig(true)}
          >
            <MaterialIcon name="tune" />
            <span>Servidor</span>
          </button>
        </div>
      </header>

      <div className="subview-scroll">
        <div className="subview-container stack">
          <div className="kv-strip" aria-label="Resumo dos arquivos da comunidade">
            <span className="md-label-large gov-tabular">
              {filesIndex.mediaFiles.length}{' '}
              {filesIndex.mediaFiles.length === 1 ? 'arquivo' : 'arquivos'} ·{' '}
              {formatBytesCompact(filesIndex.totalBytesUnique)} · {filesIndex.videoCount}{' '}
              {filesIndex.videoCount === 1 ? 'vídeo' : 'vídeos'}
            </span>
            <span className="md-body-small">
              {activeMediaServerUrl
                ? 'Espaço usado nos arquivos da comunidade'
                : 'Servidor de arquivos não configurado'}
            </span>
          </div>

          <div className="stack-sm">
            <div className="tabs-scroll" role="tablist" aria-label="Filtrar arquivos por tipo">
              {(
                [
                  ['all', 'Todos'],
                  ['images', 'Imagens'],
                  ['documents', 'Documentos'],
                  ['videos', 'Vídeos'],
                ] as const
              ).map(([key, label]) => {
                const isSelected = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={isSelected ? 'discord-tab discord-tab--active' : 'discord-tab'}
                    style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="btn-row" style={{ justifyContent: 'space-between', gap: 10 }}>
              <input
                className="input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nome, assunto ou proposta..."
                aria-label="Buscar arquivos da comunidade"
                style={{ flex: '1 1 240px', minWidth: 0 }}
              />

              <label
                htmlFor="files-include-drafts"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  minHeight: 44,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <input
                  id="files-include-drafts"
                  type="checkbox"
                  checked={includeDrafts}
                  onChange={(e) => setIncludeDrafts(e.target.checked)}
                />
                <span className="md-label-medium">Incluir rascunhos</span>
              </label>
            </div>
          </div>

          {filteredMedia.length === 0 && filteredVideos.length === 0 ? (
            <div className="empty-state">
              <MaterialIcon name="folder_open" />
              <h2 className="md-title-medium">Nenhum arquivo encontrado</h2>
              <p className="md-body-medium">
                Anexe imagens, documentos ou links de vídeo em propostas para compor os arquivos da
                comunidade.
              </p>
            </div>
          ) : (
            <div className="entity-list" role="list">
              {filteredMedia.map((file) => {
                const isImage = file.mimeType === 'image/webp';
                const isExpanded = expandedPreviewSha === file.sha256;
                const isDownloading = downloadingSha === file.sha256;
                const rowError = downloadErrors[file.sha256];

                const overflowItems: OverflowMenuItem[] = [
                  ...(isImage
                    ? [
                        {
                          id: 'download-image',
                          label: isDownloading ? 'Baixando...' : 'Baixar arquivo',
                          icon: 'download',
                          disabled: isDownloading || !activeMediaServerUrl,
                          onSelect: () => void handleDownloadFile(file),
                        },
                      ]
                    : []),
                  {
                    id: 'copy-sha',
                    label: 'Copiar código SHA-256',
                    icon: 'content_copy',
                    onSelect: () => void copySha(file.sha256),
                  },
                ];

                return (
                  <article key={file.sha256} className="proposal-list-row" role="listitem">
                    <div className="stack-xs" style={{ flex: 1, minWidth: 0 }}>
                      <div className="proposal-list-row__head" style={{ minWidth: 0 }}>
                        <MaterialIcon name={getMediaIcon(file.mimeType)} />
                        <span
                          className="proposal-list-row__title"
                          style={{ minWidth: 0, overflowWrap: 'anywhere' }}
                        >
                          {file.latestLabel}
                        </span>
                        <span
                          className={file.isPinnedInPublishedProposal ? 'chip chip--memb' : 'chip'}
                        >
                          {file.isPinnedInPublishedProposal ? 'Em proposta' : 'Rascunho'}
                        </span>
                      </div>

                      <div className="proposal-list-row__sub">
                        <span
                          className="proposal-list-row__meta gov-tabular"
                          style={{ minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'normal' }}
                        >
                          {formatFileTypeLabel(file.mimeType)} ·{' '}
                          {formatBytesCompact(file.sizeBytes)} · {formatDateMs(file.lastSeenMs)} ·{' '}
                          {file.usageCount} {file.usageCount === 1 ? 'uso' : 'usos'}
                        </span>
                      </div>

                      {renderUsagesList(file.usages)}

                      {rowError && (
                        <span
                          className="md-body-small"
                          style={{ color: 'var(--md-sys-color-error)' }}
                        >
                          {rowError}
                        </span>
                      )}

                      {isImage && isExpanded && (
                        <VerifiedMediaPreview
                          file={file}
                          serverUrl={activeMediaServerUrl}
                          downloading={isDownloading}
                          onDownload={() => void handleDownloadFile(file)}
                        />
                      )}
                    </div>

                    <div className="proposal-list-row__actions">
                      {isImage ? (
                        <button
                          type="button"
                          className={
                            isExpanded ? 'btn btn--tonal btn--sm' : 'btn btn--outlined btn--sm'
                          }
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedPreviewSha((curr) =>
                              curr === file.sha256 ? null : file.sha256,
                            )
                          }
                        >
                          <MaterialIcon name={isExpanded ? 'visibility_off' : 'visibility'} />
                          <span>{isExpanded ? 'Ocultar' : 'Visualizar'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn--outlined btn--sm"
                          disabled={isDownloading || !activeMediaServerUrl}
                          onClick={() => void handleDownloadFile(file)}
                          title={
                            activeMediaServerUrl
                              ? 'Baixar arquivo'
                              : 'Configure o servidor de arquivos'
                          }
                        >
                          <MaterialIcon name="download" />
                          <span>{isDownloading ? 'Baixando...' : 'Baixar'}</span>
                        </button>
                      )}

                      <OverflowMenu
                        items={overflowItems}
                        label={`Mais ações de ${file.latestLabel}`}
                      />
                    </div>
                  </article>
                );
              })}

              {filteredVideos.map((video) => {
                const videoOverflowItems: OverflowMenuItem[] = [
                  {
                    id: 'copy-video-url',
                    label: 'Copiar link do vídeo',
                    icon: 'content_copy',
                    onSelect: () => void copyVideoUrl(video.url),
                  },
                ];

                return (
                  <article key={video.url} className="proposal-list-row" role="listitem">
                    <div className="stack-xs" style={{ flex: 1, minWidth: 0 }}>
                      <div className="proposal-list-row__head" style={{ minWidth: 0 }}>
                        <MaterialIcon name="smart_display" />
                        <span
                          className="proposal-list-row__title"
                          style={{ minWidth: 0, overflowWrap: 'anywhere' }}
                        >
                          {video.latestLabel}
                        </span>
                        <span className="chip chip--stze">{video.provider}</span>
                      </div>

                      <div className="proposal-list-row__sub" style={{ minWidth: 0 }}>
                        <a
                          href={video.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="md-label-medium"
                          style={{
                            minWidth: 0,
                            overflowWrap: 'anywhere',
                            color: 'var(--gov-primary)',
                            textDecoration: 'none',
                          }}
                        >
                          {video.url}
                        </a>
                        <span className="proposal-list-row__meta gov-tabular">
                          · {video.usageCount} {video.usageCount === 1 ? 'uso' : 'usos'}
                        </span>
                      </div>

                      {renderUsagesList(video.usages)}
                    </div>

                    <div className="proposal-list-row__actions">
                      <a
                        href={video.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn--outlined btn--sm"
                      >
                        <MaterialIcon name="open_in_new" />
                        <span>Abrir vídeo</span>
                      </a>
                      <OverflowMenu
                        items={videoOverflowItems}
                        label={`Mais ações de ${video.latestLabel}`}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {showServerConfig && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="media-server-modal-heading"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowServerConfig(false);
            }
          }}
        >
          <div className="modal-card stack">
            <div className="composer-card__header" style={{ marginBottom: 0 }}>
              <h2 id="media-server-modal-heading" className="md-title-large">
                Servidor de arquivos
              </h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowServerConfig(false)}
                aria-label="Fechar modal"
              >
                <MaterialIcon name="close" />
              </button>
            </div>

            <div className="stack-xs">
              <span className="md-body-small" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                {activeMediaServerUrl
                  ? `Servidor ativo: ${activeMediaServerUrl}`
                  : 'Nenhum servidor de arquivos configurado no momento.'}
              </span>
              <span className="md-body-small">
                Arquivos sem uso em propostas publicadas são mantidos por {orphanRetentionDays}{' '}
                dias.
              </span>
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="local-media-override">
                Endereço do servidor neste dispositivo (opcional)
              </label>
              <input
                id="local-media-override"
                className="input"
                type="url"
                value={serverOverrideInput}
                onChange={(e) => setServerOverrideInput(e.target.value)}
                placeholder="https://media.suacomunidade.org ou http://127.0.0.1:8787"
              />
              <span className="md-body-small" style={{ marginTop: 6, display: 'block' }}>
                Se a comunidade definir um servidor oficial nas regras aprovadas, ele terá
                prioridade sobre esta configuração local.
              </span>
            </div>

            <div className="btn-row">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  setMediaServerOverride(serverOverrideInput);
                  onNotifyStatus(
                    serverOverrideInput.trim()
                      ? `Servidor de arquivos salvo: ${serverOverrideInput.trim()}`
                      : 'Configuração local do servidor removida.',
                  );
                  setShowServerConfig(false);
                }}
              >
                Salvar
              </button>
              <button
                type="button"
                className="btn btn--outlined"
                onClick={() => setShowServerConfig(false)}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
