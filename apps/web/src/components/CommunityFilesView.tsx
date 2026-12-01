import {
  type CommunityExternalVideoView,
  type CommunityMediaFileView,
  type CommunityProjection,
  projectCommunityFiles,
  type SubjectWorkshopView,
} from '@sintetizing/domain';
import { useEffect, useMemo, useState } from 'react';
import { formatDateMs, shortHex } from '../utils/format.js';
import {
  fetchVerifiedMediaBytes,
  getExtensionForMime,
  getMediaServerOverride,
  resolveMediaServerUrl,
  setMediaServerOverride,
} from '../utils/media-client.js';
import { MaterialIcon } from './MaterialIcon.js';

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

function VerifiedMediaPreview({
  file,
  serverUrl,
}: {
  readonly file: CommunityMediaFileView;
  readonly serverUrl: string;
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
          setError(err instanceof Error ? err.message : 'Indisponível');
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

  const handleDownload = async () => {
    if (!serverUrl) {
      setError('Configure um servidor de mídia para baixar este arquivo.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const bytes = await fetchVerifiedMediaBytes(serverUrl, file.sha256);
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
      setError(err instanceof Error ? err.message : 'Falha ao baixar arquivo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="stack-sm">
      {file.mimeType === 'image/webp' && objectUrl && (
        <div
          style={{
            borderRadius: 8,
            overflow: 'hidden',
            border: '1px solid var(--outline-variant)',
            background: 'var(--surface-container-low)',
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

      {error && (
        <span className="md-label-medium" style={{ color: 'var(--error)' }}>
          {error}
        </span>
      )}

      <div className="btn-row">
        <button
          type="button"
          className="btn btn--outlined btn--sm"
          disabled={loading || !serverUrl}
          onClick={() => void handleDownload()}
          title={
            serverUrl
              ? 'Baixar e validar SHA-256 localmente'
              : 'Nenhum servidor de mídia configurado'
          }
        >
          <MaterialIcon name="download" />
          <span>{loading ? 'Verificando...' : 'Baixar verificado'}</span>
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

  const cmntMediaServerUrl = projection?.activeConfig?.mediaServerUrl ?? null;
  const cmntOrphanDays = projection?.activeConfig?.mediaOrphanDays ?? 15;
  const activeMediaServerUrl = resolveMediaServerUrl(cmntMediaServerUrl);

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
        video.provider.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [filesIndex.externalVideos, filter, normalizedQuery]);

  const copySha = async (sha: string) => {
    try {
      await navigator.clipboard.writeText(sha);
      onNotifyStatus(`Hash #${sha.slice(0, 12)} copiado para reutilização.`);
    } catch {
      onNotifyStatus(`Hash: ${sha}`);
    }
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
            <h1 className="channel-title">Arquivos · {communityTitle}</h1>
          </div>
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => setShowServerConfig((prev) => !prev)}
          >
            <MaterialIcon name="tune" />
            <span>Servidor de mídia</span>
          </button>
        </div>
      </header>

      <div className="subview-scroll">
        <div className="subview-container stack-md">
          <section className="card">
            <div className="kv-grid">
              <div className="kv-box">
                <span className="md-label-medium">Arquivos únicos (CAS)</span>
                <strong className="md-title-medium gov-tabular">
                  {filesIndex.mediaFiles.length}
                </strong>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Imagens WebP · Docs</span>
                <strong className="md-title-medium gov-tabular">
                  {filesIndex.imageCount} img · {filesIndex.documentCount} doc
                </strong>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Vídeos externos (Links)</span>
                <strong className="md-title-medium gov-tabular">{filesIndex.videoCount}</strong>
              </div>
              <div className="kv-box">
                <span className="md-label-medium">Volume deduplicado</span>
                <strong className="md-title-medium gov-tabular">
                  {formatBytesCompact(filesIndex.totalBytesUnique)}
                </strong>
              </div>
            </div>

            <div className="btn-row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
              <span className="chip">Retenção de órfãos (.cmnt): {cmntOrphanDays} dias</span>
              <span className="chip">
                {activeMediaServerUrl
                  ? `Endpoint ativo: ${activeMediaServerUrl}`
                  : 'Nenhum endpoint de mídia configurado'}
              </span>
            </div>

            {showServerConfig && (
              <div className="kv-box" style={{ marginTop: 12 }}>
                <div className="field" style={{ marginBottom: 8 }}>
                  <label htmlFor="local-media-override">
                    Override local do servidor de mídia (opcional — quando o .cmnt não define
                    `MEDIA_SERVER_URL`)
                  </label>
                  <div className="row-2">
                    <input
                      id="local-media-override"
                      className="input"
                      type="url"
                      value={serverOverrideInput}
                      onChange={(e) => setServerOverrideInput(e.target.value)}
                      placeholder="https://media.suacomunidade.org ou http://127.0.0.1:8787"
                    />
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => {
                        setMediaServerOverride(serverOverrideInput);
                        onNotifyStatus(
                          serverOverrideInput.trim()
                            ? `Endpoint local de mídia salvo: ${serverOverrideInput.trim()}`
                            : 'Override local removido.',
                        );
                      }}
                    >
                      Salvar endpoint
                    </button>
                  </div>
                </div>
                <span className="md-label-medium">
                  Se a comunidade definir `MEDIA_SERVER_URL` no `.cmnt` (aprovado por quórum), ele
                  tem prioridade sobre este override local.
                </span>
              </div>
            )}
          </section>

          <section className="card">
            <div className="btn-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <div className="btn-row" style={{ flexWrap: 'wrap' }}>
                {(
                  [
                    ['all', 'Todos'],
                    ['images', 'Imagens'],
                    ['documents', 'Documentos'],
                    ['videos', 'Vídeos (Links)'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={
                      filter === key ? 'btn btn--primary btn--sm' : 'btn btn--outlined btn--sm'
                    }
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <label
                htmlFor="files-include-drafts"
                style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
              >
                <input
                  id="files-include-drafts"
                  type="checkbox"
                  checked={includeDrafts}
                  onChange={(e) => setIncludeDrafts(e.target.checked)}
                />
                <span className="md-label-medium">Incluir rascunhos (.chat)</span>
              </label>
            </div>

            <div className="field" style={{ marginTop: 12, marginBottom: 0 }}>
              <input
                className="input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nome, hash SHA-256, assunto ou proposta..."
              />
            </div>
          </section>

          {filteredMedia.length === 0 && filteredVideos.length === 0 ? (
            <div className="empty-state">
              <MaterialIcon name="folder_open" />
              <h2 className="md-title-medium">Nenhum arquivo encontrado</h2>
              <p className="md-body-medium">
                Anexe imagens (WebP até 500 KB), documentos (PDF, MD, TXT, CSV, DOCX, XLSX, ODT,
                ODS) ou links de vídeo em propostas para compor a biblioteca deduplicada da
                comunidade.
              </p>
            </div>
          ) : (
            <div className="stack-md">
              {filteredMedia.map((file) => (
                <article key={file.sha256} className="card stack-sm">
                  <div className="card__header">
                    <div className="btn-row">
                      <MaterialIcon
                        name={file.mimeType === 'application/pdf' ? 'picture_as_pdf' : 'image'}
                      />
                      <div>
                        <h3 className="md-title-medium">{file.latestLabel}</h3>
                        <span className="md-label-medium gov-tabular">
                          #{shortHex(file.sha256)} · {file.mimeType} ·{' '}
                          {formatBytesCompact(file.sizeBytes)} · {formatDateMs(file.lastSeenMs)}
                        </span>
                      </div>
                    </div>
                    <div className="btn-row">
                      <span
                        className={file.isPinnedInPublishedProposal ? 'chip chip--memb' : 'chip'}
                      >
                        {file.isPinnedInPublishedProposal
                          ? `Fixado (${file.proposalCount} proposta${file.proposalCount > 1 ? 's' : ''})`
                          : `Rascunho (${file.draftCount})`}
                      </span>
                      <button
                        type="button"
                        className="btn btn--outlined btn--sm"
                        onClick={() => void copySha(file.sha256)}
                        title="Copiar SHA-256 para reusar em proposta"
                      >
                        <MaterialIcon name="content_copy" />
                        <span>Copiar SHA-256</span>
                      </button>
                    </div>
                  </div>

                  <VerifiedMediaPreview file={file} serverUrl={activeMediaServerUrl} />

                  <div className="stack-xs">
                    <span className="md-label-medium">Referenciado em ({file.usageCount}):</span>
                    <div className="btn-row" style={{ flexWrap: 'wrap' }}>
                      {file.usages.map((usage) => (
                        <button
                          key={`${usage.sourceKind}-${usage.docIdHex}`}
                          type="button"
                          className="btn btn--outlined btn--sm"
                          onClick={() => {
                            if (usage.sourceKind === 'PROPOSAL') {
                              onOpenProposal(usage.subjectScope, usage.docIdHex);
                            } else {
                              onOpenSubject(usage.subjectScope);
                            }
                          }}
                        >
                          <span>
                            {usage.sourceKind === 'PROPOSAL' ? 'Proposta' : 'Rascunho'}:{' '}
                            {usage.title} ({usage.subjectTitle})
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </article>
              ))}

              {filteredVideos.map((video) => (
                <article key={video.url} className="card stack-sm">
                  <div className="card__header">
                    <div className="btn-row">
                      <MaterialIcon name="smart_display" />
                      <div>
                        <h3 className="md-title-medium">{video.latestLabel}</h3>
                        <a
                          href={video.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="md-label-medium"
                        >
                          {video.url}
                        </a>
                      </div>
                    </div>
                    <div className="btn-row">
                      <span className="chip chip--stze">Vídeo externo · {video.provider}</span>
                      <a
                        href={video.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn--outlined btn--sm"
                      >
                        <MaterialIcon name="open_in_new" />
                        <span>Abrir vídeo</span>
                      </a>
                    </div>
                  </div>

                  <div className="btn-row" style={{ flexWrap: 'wrap' }}>
                    {video.usages.map((usage) => (
                      <button
                        key={`${usage.sourceKind}-${usage.docIdHex}`}
                        type="button"
                        className="btn btn--outlined btn--sm"
                        onClick={() => {
                          if (usage.sourceKind === 'PROPOSAL') {
                            onOpenProposal(usage.subjectScope, usage.docIdHex);
                          } else {
                            onOpenSubject(usage.subjectScope);
                          }
                        }}
                      >
                        <span>
                          {usage.sourceKind === 'PROPOSAL' ? 'Proposta' : 'Rascunho'}: {usage.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
