import {
  type CommunityExternalVideoView,
  type CommunityMediaFileView,
  type CommunityProjection,
  detectExternalVideoProvider,
  projectCommunityFiles,
  type ProposalFieldView,
  type SubjectWorkshopView,
} from '@sintetizing/domain';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import type { CreateProposalInput, PublishSharedDraftInput } from '../hooks/useExplorer.js';
import { formatDateMs, isSafeHttpUrl } from '../utils/format.js';
import {
  ACCEPTED_MEDIA_FILE_INPUT,
  fetchVerifiedMediaBytes,
  getExtensionForMime,
  resolveMediaServerUrl,
} from '../utils/media-client.js';
import { type UploadCommunityMediaFn, useMediaRuntime } from '../utils/media-context.js';
import {
  InlineMediaDocumentPreview,
  isPreviewableDocumentMime,
  MediaPreviewToggleButton,
} from './MediaDataPreview.js';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';
import { OverflowMenu, type OverflowMenuItem } from './OverflowMenu.js';
import { SelectMenu, type SelectMenuOption } from './SelectMenu.js';
import { Button, Drawer, Field, Input, TabList, Textarea } from './ui/index.js';

type FilesFilterKind = 'all' | 'images' | 'documents' | 'videos';
type AttachKind = 'media' | 'video';
type DestinationKind = 'draft' | 'proposal';

export interface CommunityFilesViewProps {
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly workshopsByScope: Readonly<Record<string, SubjectWorkshopView>>;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onOpenProposal: (subjectScope: string, proposalDocIdHex: string) => void;
  readonly onOpenSubject: (subjectScope: string) => void;
  readonly onCreateProposal: (input: CreateProposalInput) => Promise<string | null>;
  readonly onPublishSharedDraft: (input: PublishSharedDraftInput) => Promise<string | null>;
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
    case 'image/png':
      return 'Imagem PNG';
    case 'application/pdf':
      return 'PDF';
    case 'text/markdown':
      return 'Markdown';
    case 'text/plain':
      return 'Texto';
    case 'text/csv':
      return 'Planilha CSV';
    case 'application/json':
      return 'Dados JSON';
    case 'application/x-bibtex':
      return 'Referências BibTeX';
    case 'application/x-research-info-systems':
      return 'Referências RIS';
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
  if (mimeType === 'image/webp' || mimeType === 'image/png') {
    return 'image';
  }
  if (mimeType === 'application/pdf') {
    return 'picture_as_pdf';
  }
  if (
    mimeType === 'text/csv' ||
    mimeType === 'application/json' ||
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
  const [docPreviewOpen, setDocPreviewOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setObjectUrl(null);
    setError(null);

    if ((file.mimeType !== 'image/webp' && file.mimeType !== 'image/png') || !serverUrl) {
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
    <div className="stack-sm mt-1.5">
      {!serverUrl && (
        <span className="md-body-small text-removal">
          Configure um servidor de arquivos para visualizar esta imagem.
        </span>
      )}

      {loading && <span className="md-body-small">Carregando imagem...</span>}

      {error && <span className="md-body-small text-removal">{error}</span>}

      {(file.mimeType === 'image/webp' || file.mimeType === 'image/png') && objectUrl && (
        <div className="flex max-h-[220px] justify-center overflow-hidden rounded-[var(--radius-sm)] border border-outline-variant bg-surface-subtle">
          <img
            src={objectUrl}
            alt={file.latestLabel}
            className="max-h-[220px] max-w-full object-contain"
          />
        </div>
      )}

      <div className="btn-row">
        <Button
          variant="outlined"
          size="sm"
          disabled={downloading || !serverUrl}
          onClick={onDownload}
        >
          <MaterialIcon name="download" />
          <span>{downloading ? 'Baixando...' : 'Baixar arquivo'}</span>
        </Button>
        {serverUrl && isPreviewableDocumentMime(file.mimeType) && (
          <MediaPreviewToggleButton
            open={docPreviewOpen}
            onToggle={() => setDocPreviewOpen((prev) => !prev)}
          />
        )}
      </div>

      {serverUrl && isPreviewableDocumentMime(file.mimeType) && (
        <InlineMediaDocumentPreview
          sha256={file.sha256}
          mimeType={file.mimeType}
          label={file.latestLabel}
          serverUrl={serverUrl}
          open={docPreviewOpen}
        />
      )}
    </div>
  );
}

export function CommunityFilesView({
  communityTitle,
  projection,
  workshopsByScope,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onOpenProposal,
  onOpenSubject,
  onCreateProposal,
  onPublishSharedDraft,
  onNotifyStatus,
}: CommunityFilesViewProps) {
  const { onUploadMedia } = useMediaRuntime();
  const [filter, setFilter] = useState<FilesFilterKind>('all');
  const [includeDrafts, setIncludeDrafts] = useState(true);
  const [query, setQuery] = useState('');
  const [expandedPreviewSha, setExpandedPreviewSha] = useState<string | null>(null);
  const [downloadingSha, setDownloadingSha] = useState<string | null>(null);
  const [downloadErrors, setDownloadErrors] = useState<Readonly<Record<string, string>>>({});

  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
  const [attachKind, setAttachKind] = useState<AttachKind>('media');
  const [destinationKind, setDestinationKind] = useState<DestinationKind>('draft');
  const [targetSubjectScope, setTargetSubjectScope] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [docBody, setDocBody] = useState('');
  const [mediaLabel, setMediaLabel] = useState('');
  const [uploadedMedia, setUploadedMedia] = useState<Awaited<
    ReturnType<UploadCommunityMediaFn>
  > | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoLabel, setVideoLabel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const configuredMediaServerUrl = projection?.activeConfig?.mediaServerUrl ?? null;
  const activeMediaServerUrl = resolveMediaServerUrl(configuredMediaServerUrl);

  const subjectOptions: readonly SelectMenuOption[] = useMemo(
    () =>
      (projection?.subjects ?? []).map((subj) => ({
        value: subj.scope,
        label: subj.title,
      })),
    [projection?.subjects],
  );

  const detectedVideoProvider = useMemo(
    () => (videoUrl.trim() ? detectExternalVideoProvider(videoUrl) : null),
    [videoUrl],
  );

  const openAddDrawer = () => {
    setAttachKind('media');
    setDestinationKind('draft');
    setTargetSubjectScope(subjectOptions[0]?.value ?? '');
    setDocTitle('');
    setDocBody('');
    setMediaLabel('');
    setUploadedMedia(null);
    setVideoUrl('');
    setVideoLabel('');
    setFormError(null);
    setAddDrawerOpen(true);
  };

  const handleSelectFile = async (file: File | null) => {
    if (!file || !onUploadMedia) {
      return;
    }
    setUploadingMedia(true);
    setFormError(null);
    try {
      const result = await onUploadMedia(file);
      setUploadedMedia(result);
      setMediaLabel((prev) => (prev.trim() ? prev : result.label));
      setDocTitle((prev) => (prev.trim() ? prev : result.label));
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Erro ao enviar arquivo.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSubmitAdd = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!targetSubjectScope) {
      setFormError('Selecione um assunto de destino.');
      return;
    }
    const cleanTitle = docTitle.trim();
    if (!cleanTitle) {
      setFormError('Informe um título para o rascunho ou proposta.');
      return;
    }

    let fields: ProposalFieldView[];
    if (attachKind === 'media') {
      if (!uploadedMedia) {
        setFormError('Selecione e envie um arquivo antes de publicar.');
        return;
      }
      fields = [
        {
          kind: 'MEDIA',
          fieldId: 'anexo-1',
          label: mediaLabel.trim() || uploadedMedia.label,
          sha256: uploadedMedia.sha256,
          mimeType: uploadedMedia.mimeType,
          sizeBytes: uploadedMedia.sizeBytes,
        },
      ];
    } else {
      const cleanUrl = videoUrl.trim();
      if (!cleanUrl || !detectedVideoProvider) {
        setFormError(
          'Informe um link de vídeo válido (YouTube, Vimeo, Odysee, Rumble ou PeerTube).',
        );
        return;
      }
      fields = [
        {
          kind: 'LINK',
          fieldId: 'video-1',
          label: videoLabel.trim() || `Vídeo (${detectedVideoProvider})`,
          url: cleanUrl,
        },
      ];
    }

    setSubmitting(true);
    try {
      const result =
        destinationKind === 'draft'
          ? await onPublishSharedDraft({
              subjectScope: targetSubjectScope,
              draftId: crypto.randomUUID(),
              title: cleanTitle,
              body: docBody.trim(),
              fields,
            })
          : await onCreateProposal({
              subjectScope: targetSubjectScope,
              title: cleanTitle,
              body: docBody.trim(),
              fields,
            });
      if (result) {
        setAddDrawerOpen(false);
      }
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Falha ao publicar anexo.');
    } finally {
      setSubmitting(false);
    }
  };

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
      if (filter === 'images' && file.mimeType !== 'image/webp' && file.mimeType !== 'image/png') {
        return false;
      }
      if (
        filter === 'documents' &&
        (file.mimeType === 'image/webp' || file.mimeType === 'image/png')
      ) {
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
      <div className="flex min-w-0 flex-wrap gap-x-3.5 gap-y-1">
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
            className="min-w-0 cursor-pointer border-0 bg-transparent py-0.5 text-left text-[0.8125rem] font-medium whitespace-normal text-primary [overflow-wrap:anywhere] hover:underline"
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
            <TabList
              tabs={[
                { id: 'all', label: 'Todos' },
                { id: 'images', label: 'Imagens' },
                { id: 'documents', label: 'Documentos' },
                { id: 'videos', label: 'Vídeos' },
              ]}
              activeId={filter}
              onChange={setFilter}
              ariaLabel="Filtrar arquivos por tipo"
            />

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nome, assunto ou proposta..."
                aria-label="Buscar arquivos da comunidade"
                className="min-w-0 flex-[1_1_240px]"
              />

              <label
                htmlFor="files-include-drafts"
                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 text-sm text-on-surface"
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
              {!normalizedQuery && subjectOptions.length > 0 && (
                <Button variant="primary" disabled={busy} onClick={openAddDrawer}>
                  <MaterialIcon name="add" />
                  <span>Adicionar arquivo</span>
                </Button>
              )}
            </div>
          ) : (
            <div className="entity-list" role="list">
              {filteredMedia.map((file) => {
                const isImage = file.mimeType === 'image/webp' || file.mimeType === 'image/png';
                const isExpanded = expandedPreviewSha === file.sha256;
                const isDownloading = downloadingSha === file.sha256;
                const rowError = downloadErrors[file.sha256];

                const overflowItems: OverflowMenuItem[] = [
                  ...(isImage
                    ? [
                        {
                          id: 'download-image',
                          label: isDownloading ? 'Baixando...' : 'Baixar arquivo',
                          icon: 'download' as const,
                          disabled: isDownloading || !activeMediaServerUrl,
                          onSelect: () => void handleDownloadFile(file),
                        },
                      ]
                    : []),
                  {
                    id: 'copy-sha',
                    label: 'Copiar código SHA-256',
                    icon: 'content_copy' as const,
                    onSelect: () => void copySha(file.sha256),
                  },
                ];

                return (
                  <article key={file.sha256} className="proposal-list-row" role="listitem">
                    <div className="stack-xs min-w-0 flex-1">
                      <div className="proposal-list-row__head min-w-0">
                        <MaterialIcon name={getMediaIcon(file.mimeType)} />
                        <span className="proposal-list-row__title min-w-0 [overflow-wrap:anywhere]">
                          {file.latestLabel}
                        </span>
                        <span
                          className={file.isPinnedInPublishedProposal ? 'chip chip--memb' : 'chip'}
                        >
                          {file.isPinnedInPublishedProposal ? 'Em proposta' : 'Rascunho'}
                        </span>
                      </div>

                      <div className="proposal-list-row__sub">
                        <span className="proposal-list-row__meta gov-tabular min-w-0 whitespace-normal [overflow-wrap:anywhere]">
                          {formatFileTypeLabel(file.mimeType)} ·{' '}
                          {formatBytesCompact(file.sizeBytes)} · {formatDateMs(file.lastSeenMs)} ·{' '}
                          {file.usageCount} {file.usageCount === 1 ? 'uso' : 'usos'}
                        </span>
                      </div>

                      {renderUsagesList(file.usages)}

                      {rowError && <span className="md-body-small text-removal">{rowError}</span>}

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
                    <div className="stack-xs min-w-0 flex-1">
                      <div className="proposal-list-row__head min-w-0">
                        <MaterialIcon name="smart_display" />
                        <span className="proposal-list-row__title min-w-0 [overflow-wrap:anywhere]">
                          {video.latestLabel}
                        </span>
                        <span className="chip chip--stze">{video.provider}</span>
                      </div>

                      <div className="proposal-list-row__sub min-w-0">
                        {isSafeHttpUrl(video.url) ? (
                          <a
                            href={video.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="md-label-medium min-w-0 text-primary no-underline [overflow-wrap:anywhere] hover:underline"
                          >
                            {video.url}
                          </a>
                        ) : (
                          <span className="md-label-medium min-w-0 [overflow-wrap:anywhere]">
                            {video.url}
                          </span>
                        )}
                        <span className="proposal-list-row__meta gov-tabular">
                          · {video.usageCount} {video.usageCount === 1 ? 'uso' : 'usos'}
                        </span>
                      </div>

                      {renderUsagesList(video.usages)}
                    </div>

                    <div className="proposal-list-row__actions">
                      {isSafeHttpUrl(video.url) && (
                        <a
                          href={video.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn--outlined btn--sm"
                        >
                          <MaterialIcon name="open_in_new" />
                          <span>Abrir vídeo</span>
                        </a>
                      )}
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

      <div className="workshop-corner-docks" aria-label="Adicionar arquivo">
        <button
          type="button"
          className="workshop-corner-btn workshop-corner-btn--primary"
          aria-label="Adicionar arquivo"
          title="Adicionar arquivo"
          disabled={busy || !projection}
          onClick={openAddDrawer}
        >
          <MaterialIcon name="add" />
        </button>
      </div>

      <Drawer
        open={addDrawerOpen}
        onOpenChange={setAddDrawerOpen}
        title="Adicionar arquivo"
        size="md"
        preventClose={uploadingMedia || submitting}
      >
        {subjectOptions.length === 0 ? (
          <div className="empty-state">
            <MaterialIcon name="forum" />
            <h2 className="md-title-medium">Nenhum assunto na comunidade</h2>
            <p className="md-body-medium">
              Os arquivos da comunidade ficam vinculados a propostas ou rascunhos. Crie um assunto
              primeiro para poder anexar arquivos ou vídeos.
            </p>
          </div>
        ) : (
          <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmitAdd(e)}>
            <TabList
              tabs={[
                { id: 'media', label: 'Arquivo' },
                { id: 'video', label: 'Link de vídeo' },
              ]}
              activeId={attachKind}
              onChange={(next) => {
                setAttachKind(next);
                setFormError(null);
              }}
              ariaLabel="Tipo de anexo"
            />

            <Field label="Assunto de destino">
              <SelectMenu
                value={targetSubjectScope}
                options={subjectOptions}
                onChange={setTargetSubjectScope}
                icon="category"
                variant="pill"
                ariaLabel="Selecionar assunto de destino"
              />
            </Field>

            <Field
              label="Salvar em"
              hint="O arquivo fica vinculado a um rascunho ou proposta deste assunto e disponível para reutilização em outras propostas."
            >
              <TabList
                tabs={[
                  { id: 'draft', label: 'Rascunho' },
                  { id: 'proposal', label: 'Proposta' },
                ]}
                activeId={destinationKind}
                onChange={setDestinationKind}
                ariaLabel="Destino do anexo"
              />
            </Field>

            {attachKind === 'media' ? (
              <div className="flex flex-col gap-3">
                <Field
                  label="Arquivo (imagem ou documento)"
                  hint={
                    activeMediaServerUrl
                      ? 'Imagens são convertidas para WebP; documentos até 2 MB.'
                      : 'Configure um servidor de mídia nas regras da comunidade ou em Armazenamento.'
                  }
                >
                  <label
                    className={
                      uploadingMedia || !onUploadMedia || !activeMediaServerUrl
                        ? 'btn btn--outlined cursor-not-allowed justify-center opacity-55'
                        : 'btn btn--primary cursor-pointer justify-center'
                    }
                  >
                    <MaterialIcon name="upload_file" />
                    <span>
                      {uploadingMedia
                        ? 'Comprimindo e enviando...'
                        : uploadedMedia
                          ? 'Substituir arquivo'
                          : 'Selecionar arquivo'}
                    </span>
                    <input
                      type="file"
                      accept={ACCEPTED_MEDIA_FILE_INPUT}
                      disabled={uploadingMedia || !onUploadMedia || !activeMediaServerUrl}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        void handleSelectFile(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </Field>

                {uploadedMedia && (
                  <div className="kv-strip">
                    <span className="md-label-medium gov-tabular">
                      {formatFileTypeLabel(uploadedMedia.mimeType)} ·{' '}
                      {formatBytesCompact(uploadedMedia.sizeBytes)}
                    </span>
                    <span className="md-body-small gov-tabular">
                      #{uploadedMedia.sha256.slice(0, 12)}
                      {uploadedMedia.deduplicated ? ' (já existente)' : ''}
                    </span>
                  </div>
                )}

                <Field label="Nome / legenda do arquivo" htmlFor="files-add-media-label">
                  <Input
                    id="files-add-media-label"
                    value={mediaLabel}
                    onChange={(e) => setMediaLabel(e.target.value)}
                    placeholder="Ex.: Planta baixa atualizada.pdf"
                  />
                </Field>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <Field
                  label="URL do vídeo"
                  htmlFor="files-add-video-url"
                  hint={
                    detectedVideoProvider
                      ? `Plataforma detectada: ${detectedVideoProvider}`
                      : 'Suporta YouTube, Vimeo, Odysee, Rumble e PeerTube.'
                  }
                >
                  <Input
                    id="files-add-video-url"
                    type="url"
                    value={videoUrl}
                    onChange={(e) => setVideoUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                  />
                </Field>

                <Field label="Título / legenda do vídeo" htmlFor="files-add-video-label">
                  <Input
                    id="files-add-video-label"
                    value={videoLabel}
                    onChange={(e) => setVideoLabel(e.target.value)}
                    placeholder="Ex.: Gravação da assembleia"
                  />
                </Field>
              </div>
            )}

            <Field
              label={destinationKind === 'draft' ? 'Título do rascunho' : 'Título da proposta'}
              htmlFor="files-add-doc-title"
            >
              <Input
                id="files-add-doc-title"
                required
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Ex.: Documentação de referência"
              />
            </Field>

            <Field label="Descrição (opcional)" htmlFor="files-add-doc-body">
              <Textarea
                id="files-add-doc-body"
                value={docBody}
                onChange={(e) => setDocBody(e.target.value)}
                placeholder="Contexto sobre este arquivo..."
              />
            </Field>

            {formError && (
              <p className="text-xs font-medium text-removal" role="alert">
                {formError}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="submit"
                variant="primary"
                disabled={busy || submitting || uploadingMedia}
              >
                <MaterialIcon name="send" />
                <span>
                  {submitting
                    ? 'Publicando...'
                    : destinationKind === 'draft'
                      ? 'Publicar rascunho'
                      : 'Publicar proposta'}
                </span>
              </Button>
              <Button
                type="button"
                variant="outlined"
                disabled={uploadingMedia || submitting}
                onClick={() => setAddDrawerOpen(false)}
              >
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </Drawer>
    </div>
  );
}
