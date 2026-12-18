import { CitationRelation, type CitationRelationValue } from '@sintetizing/wire';
import {
  type DeliberationModeKind,
  detectExternalVideoProvider,
  type ProposalFieldView,
  type ProposalSummaryView,
} from '@sintetizing/domain';
import type { ProposalDraftRecord } from '@sintetizing/storage';
import { useEffect, useState, type ReactNode } from 'react';
import type { SaveDraftInput } from '../hooks/useExplorer.js';
import {
  formatDateMs,
  formatDeadlineShort,
  formatValueAmount,
  isSafeHttpUrl,
} from '../utils/format.js';
import {
  ACCEPTED_MEDIA_FILE_INPUT,
  fetchVerifiedMediaBytes,
  getExtensionForMime,
  getStagedMediaFile,
  stageMediaFileForUpload,
} from '../utils/media-client.js';
import { useMediaRuntime } from '../utils/media-context.js';
import {
  InlineMediaDocumentPreview,
  isPreviewableDocumentMime,
  MediaPreviewToggleButton,
} from './MediaDataPreview.js';
import { MaterialIcon } from './MaterialIcon.js';
import { InteractiveTableBlock } from './TableChartVisualizer.js';

export const FIELD_KIND_LABELS: Readonly<Record<ProposalFieldView['kind'], string>> = {
  SUBTITLE: 'Subtítulo',
  SUMMARY: 'Resumo',
  TEXT: 'Texto',
  VALUE: 'Valor',
  LINK: 'Link',
  MEDIA: 'Anexo',
  TABLE: 'Tabela',
  ARTICLE: 'Artigo',
  METRIC: 'Métrica',
  CITATION: 'Citação',
};

export const CITATION_RELATION_LABELS: Readonly<Record<CitationRelationValue, string>> = {
  [CitationRelation.CITES]: 'Cita',
  [CitationRelation.EXTENDS]: 'Estende',
  [CitationRelation.REPLICATES]: 'Replica',
  [CitationRelation.REFUTES]: 'Contesta',
};

export function formatMetricDisplay(
  value: number,
  uncertainty: number | undefined,
  unit: string,
): string {
  const uncPart = uncertainty !== undefined ? ` ± ${uncertainty}` : '';
  const unitPart = unit.trim() ? ` ${unit.trim()}` : '';
  return `${value}${uncPart}${unitPart}`;
}

function formatMediaTypeLabel(mimeType: string): string {
  if (mimeType.startsWith('image/')) {
    return 'Imagem';
  }
  if (mimeType === 'application/pdf') {
    return 'PDF';
  }
  if (mimeType === 'text/markdown') {
    return 'Markdown';
  }
  if (mimeType === 'text/plain') {
    return 'Texto';
  }
  if (mimeType === 'text/csv') {
    return 'Planilha CSV';
  }
  if (mimeType === 'application/json') {
    return 'Dados JSON';
  }
  if (mimeType === 'application/x-bibtex') {
    return 'Referências BibTeX';
  }
  if (mimeType === 'application/x-research-info-systems') {
    return 'Referências RIS';
  }
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel')) {
    return 'Planilha';
  }
  if (mimeType.includes('wordprocessing') || mimeType.includes('opendocument.text')) {
    return 'Documento';
  }
  return 'Arquivo';
}

function isRedundantTextLabel(label: string, text: string): boolean {
  const normalized = label.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  if (normalized === 'descrição' || normalized === 'texto') {
    return true;
  }
  return normalized === text.trim().toLowerCase();
}

export function ValueAmountInput({
  amountCents,
  onChangeAmountCents,
  className = 'input',
}: {
  readonly amountCents: number;
  readonly onChangeAmountCents: (nextCents: number) => void;
  readonly className?: string | undefined;
}) {
  const [raw, setRaw] = useState<string>(() =>
    amountCents === 0 ? '' : (amountCents / 100).toFixed(2),
  );
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setRaw(amountCents === 0 ? '' : (amountCents / 100).toFixed(2));
    }
  }, [amountCents, focused]);

  return (
    <input
      className={className}
      type="text"
      inputMode="decimal"
      aria-label="Quantia do valor"
      value={raw}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        const normalized = raw.trim().replace(',', '.');
        const parsed = normalized === '' ? 0 : Number(normalized);
        const cents = Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
        setRaw(cents === 0 ? '' : (cents / 100).toFixed(2));
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setRaw(nextRaw);
        const normalized = nextRaw.trim().replace(',', '.');
        const parsed = normalized === '' ? 0 : Number(normalized);
        onChangeAmountCents(Number.isFinite(parsed) ? Math.round(parsed * 100) : 0);
      }}
      placeholder="0.00"
    />
  );
}

export function MetricDecimalInput({
  value,
  allowNegative = true,
  placeholder = '0.000',
  ariaLabel = 'Valor numérico',
  onChangeValue,
  className = 'input',
}: {
  readonly value: number | undefined;
  readonly allowNegative?: boolean | undefined;
  readonly placeholder?: string | undefined;
  readonly ariaLabel?: string | undefined;
  readonly onChangeValue: (next: number | undefined) => void;
  readonly className?: string | undefined;
}) {
  const [raw, setRaw] = useState<string>(() => (value === undefined ? '' : String(value)));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setRaw(value === undefined ? '' : String(value));
    }
  }, [value, focused]);

  return (
    <input
      className={className}
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={raw}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        const normalized = raw.trim().replace(',', '.');
        if (!normalized) {
          onChangeValue(undefined);
          setRaw('');
          return;
        }
        const num = Number(normalized);
        if (Number.isFinite(num) && (allowNegative || num >= 0)) {
          onChangeValue(num);
          setRaw(String(num));
        } else {
          setRaw(value === undefined ? '' : String(value));
        }
      }}
      onChange={(e) => {
        setRaw(e.target.value);
        const normalized = e.target.value.trim().replace(',', '.');
        if (!normalized) {
          onChangeValue(undefined);
          return;
        }
        const num = Number(normalized);
        if (Number.isFinite(num) && (allowNegative || num >= 0)) {
          onChangeValue(num);
        }
      }}
      placeholder={placeholder}
    />
  );
}

function makeFieldId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

export function createDefaultField(kind: ProposalFieldView['kind']): ProposalFieldView {
  switch (kind) {
    case 'SUBTITLE':
      return { kind: 'SUBTITLE', fieldId: makeFieldId('sub'), label: '' };
    case 'SUMMARY':
      return {
        kind: 'SUMMARY',
        fieldId: makeFieldId('sum'),
        label: '',
        text: '',
      };
    case 'TEXT':
      return {
        kind: 'TEXT',
        fieldId: makeFieldId('txt'),
        label: '',
        text: '',
      };
    case 'VALUE':
      return {
        kind: 'VALUE',
        fieldId: makeFieldId('val'),
        label: '',
        amountCents: 0,
        unit: 'BRL',
      };
    case 'LINK':
      return {
        kind: 'LINK',
        fieldId: makeFieldId('lnk'),
        label: '',
        url: '',
      };
    case 'MEDIA':
      return {
        kind: 'MEDIA',
        fieldId: makeFieldId('med'),
        label: '',
        sha256: '',
        mimeType: 'image/webp',
        sizeBytes: 0,
      };
    case 'TABLE':
      return {
        kind: 'TABLE',
        fieldId: makeFieldId('tbl'),
        label: '',
        columns: ['Item', 'Detalhe'],
        rows: [['', '']],
      };
    case 'ARTICLE':
      return {
        kind: 'ARTICLE',
        fieldId: makeFieldId('art'),
        label: 'Art. 1',
        articleNum: 1,
        text: '',
      };
    case 'METRIC':
      return {
        kind: 'METRIC',
        fieldId: makeFieldId('met'),
        label: '',
        value: 0,
        unit: '',
      };
    case 'CITATION':
      return {
        kind: 'CITATION',
        fieldId: makeFieldId('cit'),
        label: '',
        relation: CitationRelation.CITES,
        reference: '',
      };
  }
}

export function summarizeValueTotals(
  fields: readonly ProposalFieldView[],
): Array<{ readonly unit: string; readonly totalCents: number }> {
  const totals = new Map<string, number>();
  for (const field of fields) {
    if (field.kind === 'VALUE') {
      const unit = field.unit.trim().toUpperCase() || 'BRL';
      totals.set(unit, (totals.get(unit) ?? 0) + field.amountCents);
    }
  }
  return Array.from(totals.entries()).map(([unit, totalCents]) => ({
    unit,
    totalCents,
  }));
}

export function unixSecondsToLocalInput(unixSec: number | null): string {
  if (!unixSec) {
    return '';
  }
  const d = new Date(unixSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

export function localInputToUnixSeconds(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms) || ms <= 0) {
    return undefined;
  }
  return Math.floor(ms / 1000);
}

function ProposalMediaFieldView({
  field,
}: {
  readonly field: Extract<ProposalFieldView, { readonly kind: 'MEDIA' }>;
}) {
  const { mediaServerUrl } = useMediaRuntime();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [docPreviewOpen, setDocPreviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setPreviewUrl(null);
    setError(null);

    if ((field.mimeType !== 'image/webp' && field.mimeType !== 'image/png') || !mediaServerUrl) {
      return;
    }

    void fetchVerifiedMediaBytes(mediaServerUrl, field.sha256)
      .then((bytes) => {
        if (!active) {
          return;
        }
        const blob = new Blob([new Uint8Array(bytes).buffer], { type: field.mimeType });
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Imagem indisponível');
        }
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [field.mimeType, field.sha256, mediaServerUrl]);

  const handleDownload = async () => {
    if (!mediaServerUrl) {
      setError('Servidor de mídia não configurado.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const bytes = await fetchVerifiedMediaBytes(mediaServerUrl, field.sha256);
      const blob = new Blob([new Uint8Array(bytes).buffer], { type: field.mimeType });
      const url = URL.createObjectURL(blob);
      const ext = getExtensionForMime(field.mimeType);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${(field.label || 'arquivo').replace(/[^\w.-]+/g, '_')}.${ext}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Falha ao baixar arquivo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-sm">
      <div className="proposal-field-link">
        <MaterialIcon name={field.mimeType === 'application/pdf' ? 'picture_as_pdf' : 'image'} />
        <div className="proposal-field-link__main">
          <span className="proposal-field-link__label">{field.label || 'Arquivo'}</span>
          <span className="proposal-field-link__url gov-tabular">
            {formatMediaTypeLabel(field.mimeType)} ·{' '}
            {Math.max(1, Math.round(field.sizeBytes / 1024))} KB
          </span>
        </div>
        {mediaServerUrl && isPreviewableDocumentMime(field.mimeType) && (
          <MediaPreviewToggleButton
            open={docPreviewOpen}
            onToggle={() => setDocPreviewOpen((prev) => !prev)}
          />
        )}
        {mediaServerUrl && (
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            disabled={busy}
            onClick={() => void handleDownload()}
            title="Baixar arquivo"
          >
            <MaterialIcon name="download" />
            <span>{busy ? '...' : 'Baixar'}</span>
          </button>
        )}
      </div>

      {mediaServerUrl && isPreviewableDocumentMime(field.mimeType) && (
        <InlineMediaDocumentPreview
          sha256={field.sha256}
          mimeType={field.mimeType}
          label={field.label}
          serverUrl={mediaServerUrl}
          open={docPreviewOpen}
        />
      )}

      {previewUrl && (
        <img
          src={previewUrl}
          alt={field.label || 'Imagem anexada'}
          className="max-h-[280px] max-w-full rounded-[var(--radius-sm)] border border-outline-variant object-contain"
        />
      )}

      {error && <span className="md-label-medium text-removal">{error}</span>}
    </div>
  );
}

export function ProposalMediaFieldEditor({
  field,
  onChange,
  variant = 'default',
}: {
  readonly field: Extract<ProposalFieldView, { readonly kind: 'MEDIA' }>;
  readonly onChange: (next: Extract<ProposalFieldView, { readonly kind: 'MEDIA' }>) => void;
  readonly variant?: 'default' | 'seamless' | undefined;
}) {
  const { communityMediaFiles, mediaServerUrl } = useMediaRuntime();
  const [uploading, setUploading] = useState(false);
  const [uploadInfo, setUploadInfo] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showReuseSelect, setShowReuseSelect] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setPreviewUrl(null);
    if ((field.mimeType !== 'image/webp' && field.mimeType !== 'image/png') || !field.sha256) {
      return;
    }
    const staged = getStagedMediaFile(field.sha256);
    if (staged) {
      const blob = new Blob([new Uint8Array(staged.bytes).buffer], { type: field.mimeType });
      objectUrl = URL.createObjectURL(blob);
      setPreviewUrl(objectUrl);
      return () => {
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
        }
      };
    }
    if (!mediaServerUrl) {
      return;
    }
    void fetchVerifiedMediaBytes(mediaServerUrl, field.sha256)
      .then((bytes) => {
        if (!active) {
          return;
        }
        const blob = new Blob([new Uint8Array(bytes).buffer], { type: field.mimeType });
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        // Preview opcional no editor
      });
    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [field.mimeType, field.sha256, mediaServerUrl]);

  const handleFileChange = async (file: File | null) => {
    if (!file) {
      return;
    }
    setUploading(true);
    setUploadError(null);
    setUploadInfo(null);
    try {
      const prepared = await stageMediaFileForUpload(file);
      const origKb = Math.max(1, Math.round(prepared.originalSizeBytes / 1024));
      const finalKb = Math.max(1, Math.round(prepared.sizeBytes / 1024));
      onChange({
        ...field,
        label:
          field.label.trim() === 'Arquivo anexo' || !field.label.trim()
            ? prepared.label
            : field.label,
        sha256: prepared.sha256,
        mimeType: prepared.mimeType,
        sizeBytes: prepared.sizeBytes,
      });
      setUploadInfo(
        `Pronto para envio: ${origKb} KB → ${finalKb} KB (${prepared.mimeType}) · #${prepared.sha256.slice(0, 10)}`,
      );
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Erro ao preparar mídia.');
    } finally {
      setUploading(false);
    }
  };

  if (variant === 'seamless') {
    const hasFile = Boolean(field.sha256);
    const iconName = !hasFile
      ? 'upload_file'
      : field.mimeType === 'application/pdf'
        ? 'picture_as_pdf'
        : field.mimeType.startsWith('image/')
          ? 'image'
          : 'description';

    return (
      <div className="stack-sm">
        <div className="proposal-field-link proposal-notion-media-row">
          <MaterialIcon name={iconName} />
          <div className="proposal-field-link__main flex-1">
            <input
              type="text"
              data-primary-input="true"
              className="proposal-field-link__label proposal-notion-media__label"
              aria-label="Legenda do anexo"
              placeholder="Nome ou legenda do anexo"
              value={field.label}
              onChange={(e) => onChange({ ...field, label: e.target.value })}
            />
            <span className="proposal-field-link__url gov-tabular">
              {hasFile
                ? `${formatMediaTypeLabel(field.mimeType)} · ${Math.max(1, Math.round(field.sizeBytes / 1024))} KB`
                : mediaServerUrl
                  ? 'Nenhum arquivo selecionado'
                  : 'Servidor de mídia não configurado'}
            </span>
          </div>

          <label
            className={
              uploading
                ? 'btn btn--tonal btn--sm cursor-wait shrink-0'
                : 'btn btn--tonal btn--sm cursor-pointer shrink-0'
            }
          >
            <span>{uploading ? 'Preparando...' : hasFile ? 'Trocar' : 'Anexar'}</span>
            <input
              type="file"
              accept={ACCEPTED_MEDIA_FILE_INPUT}
              disabled={uploading || !mediaServerUrl}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                void handleFileChange(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {previewUrl && (
          <img
            src={previewUrl}
            alt={field.label || 'Prévia da imagem'}
            className="max-h-[240px] max-w-full rounded-[var(--radius-sm)] border border-outline-variant object-contain"
          />
        )}

        {communityMediaFiles.length > 0 && (
          <div className="proposal-notion-media-reuse">
            {!showReuseSelect ? (
              <button
                type="button"
                className="proposal-notion-ghost-btn"
                onClick={() => setShowReuseSelect(true)}
              >
                Reutilizar arquivo da comunidade
              </button>
            ) : (
              <select
                className="select"
                aria-label="Reutilizar arquivo da comunidade"
                value={
                  communityMediaFiles.some((f) => f.sha256 === field.sha256) ? field.sha256 : ''
                }
                onChange={(e) => {
                  const picked = communityMediaFiles.find((f) => f.sha256 === e.target.value);
                  if (!picked) {
                    return;
                  }
                  onChange({
                    ...field,
                    label: field.label.trim() ? field.label : picked.latestLabel,
                    sha256: picked.sha256,
                    mimeType: picked.mimeType,
                    sizeBytes: picked.sizeBytes,
                  });
                  setShowReuseSelect(false);
                  setUploadError(null);
                }}
              >
                <option value="">Escolha um arquivo da comunidade...</option>
                {communityMediaFiles.map((f) => (
                  <option key={f.sha256} value={f.sha256}>
                    {f.latestLabel} ({formatMediaTypeLabel(f.mimeType)} ·{' '}
                    {Math.max(1, Math.round(f.sizeBytes / 1024))} KB)
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {uploadError && <span className="md-label-medium text-removal">{uploadError}</span>}
      </div>
    );
  }

  return (
    <div className="stack-sm">
      <div className="row-2">
        <input
          className="input"
          aria-label="Legenda do arquivo"
          value={field.label}
          onChange={(e) => onChange({ ...field, label: e.target.value })}
          placeholder="Legenda / nome do arquivo"
        />
        <label
          className={
            uploading
              ? 'btn btn--primary btn--sm cursor-wait justify-center'
              : 'btn btn--primary btn--sm cursor-pointer justify-center'
          }
        >
          <MaterialIcon name="upload_file" />
          <span>
            {uploading
              ? 'Comprimindo...'
              : mediaServerUrl
                ? 'Selecionar imagem ou documento'
                : 'Servidor de mídia não configurado'}
          </span>
          <input
            type="file"
            accept={ACCEPTED_MEDIA_FILE_INPUT}
            disabled={uploading || !mediaServerUrl}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              void handleFileChange(file);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {previewUrl && (
        <img
          src={previewUrl}
          alt={field.label || 'Prévia da imagem'}
          className="max-h-[180px] max-w-full rounded-[var(--radius-sm)] border border-outline-variant object-contain"
        />
      )}

      {communityMediaFiles.length > 0 && (
        <select
          className="select"
          aria-label="Reutilizar arquivo da comunidade"
          value={communityMediaFiles.some((f) => f.sha256 === field.sha256) ? field.sha256 : ''}
          onChange={(e) => {
            const picked = communityMediaFiles.find((f) => f.sha256 === e.target.value);
            if (!picked) {
              return;
            }
            onChange({
              ...field,
              label: picked.latestLabel,
              sha256: picked.sha256,
              mimeType: picked.mimeType,
              sizeBytes: picked.sizeBytes,
            });
            setUploadInfo(`Reutilizado da comunidade (#${picked.sha256.slice(0, 10)})`);
            setUploadError(null);
          }}
        >
          <option value="">Ou reutilize um arquivo já enviado na comunidade...</option>
          {communityMediaFiles.map((f) => (
            <option key={f.sha256} value={f.sha256}>
              {f.latestLabel} (#{f.sha256.slice(0, 8)} ·{' '}
              {Math.max(1, Math.round(f.sizeBytes / 1024))} KB · {f.mimeType})
            </option>
          ))}
        </select>
      )}

      {field.sha256 && (
        <span className="md-label-medium gov-tabular">
          SHA-256: {field.sha256} ({field.mimeType} ·{' '}
          {Math.max(1, Math.round(field.sizeBytes / 1024))} KB)
        </span>
      )}
      {uploadInfo && <span className="md-label-medium text-primary">{uploadInfo}</span>}
      {uploadError && <span className="md-label-medium text-removal">{uploadError}</span>}
    </div>
  );
}

export function ProposalSingleFieldRenderer({
  field,
  renderedLabel,
  renderedText,
  renderedAmount,
  renderedArticleNum,
  renderedTable,
  highlightClassName,
  forceShowLabel = false,
  resolveProposalById,
  onNavigateProposal,
}: {
  readonly field: ProposalFieldView;
  readonly renderedLabel?: ReactNode;
  readonly renderedText?: ReactNode;
  readonly renderedAmount?: ReactNode;
  readonly renderedArticleNum?: ReactNode;
  readonly renderedTable?: ReactNode;
  readonly highlightClassName?: string | undefined;
  readonly forceShowLabel?: boolean | undefined;
  readonly resolveProposalById?: ((docIdHex: string) => ProposalSummaryView | null) | undefined;
  readonly onNavigateProposal?: ((docIdHex: string) => void) | undefined;
}) {
  const markText = (content: string): ReactNode =>
    highlightClassName && content.length > 0 ? (
      <mark className={highlightClassName}>{content}</mark>
    ) : (
      content
    );

  switch (field.kind) {
    case 'SUBTITLE':
      return <h2 className="proposal-field__subtitle">{renderedLabel ?? markText(field.label)}</h2>;
    case 'TEXT':
      return (
        <section className="proposal-field-card">
          {(forceShowLabel || !isRedundantTextLabel(field.label, field.text)) && (
            <h3 className="proposal-field-card__label">{renderedLabel ?? markText(field.label)}</h3>
          )}
          <p className="proposal-field-card__text">{renderedText ?? markText(field.text)}</p>
        </section>
      );
    case 'SUMMARY':
      return (
        <section className="proposal-field-card proposal-field-card--summary">
          <h3 className="proposal-field-card__label">Resumo</h3>
          <p className="proposal-field-card__text">{renderedText ?? markText(field.text)}</p>
        </section>
      );
    case 'VALUE':
      return (
        <div className="proposal-field-value">
          <span className="proposal-field-value__label">
            {renderedLabel ?? markText(field.label)}
          </span>
          <strong className="proposal-field-value__amount gov-tabular">
            {renderedAmount ?? markText(formatValueAmount(field.amountCents, field.unit))}
          </strong>
        </div>
      );
    case 'LINK': {
      const videoProvider = detectExternalVideoProvider(field.url);
      const linkTitle =
        field.label || (videoProvider ? `Vídeo (${videoProvider})` : 'Link externo');
      return (
        <div className="proposal-field-link">
          <MaterialIcon name={videoProvider ? 'smart_display' : 'link'} />
          <div className="proposal-field-link__main">
            <span className="proposal-field-link__label">
              {renderedLabel ?? markText(linkTitle)}
              {videoProvider ? ` · Vídeo externo (${videoProvider})` : ''}
            </span>
            {isSafeHttpUrl(field.url) ? (
              <a
                href={field.url}
                target="_blank"
                rel="noopener noreferrer"
                className="proposal-field-link__url"
              >
                {markText(field.url)}
              </a>
            ) : (
              <span className="proposal-field-link__url">{markText(field.url)}</span>
            )}
          </div>
        </div>
      );
    }
    case 'MEDIA':
      return <ProposalMediaFieldView field={field} />;
    case 'TABLE':
      return (
        <section className="proposal-field-card">
          <InteractiveTableBlock
            columns={field.columns}
            rows={field.rows}
            title={
              field.label || renderedLabel ? (
                <h3 className="proposal-field-card__label">
                  {renderedLabel ?? markText(field.label)}
                </h3>
              ) : undefined
            }
            tableNode={
              renderedTable ?? (
                <table className="proposal-field-table">
                  <thead>
                    <tr>
                      {field.columns.map((col, colIdx) => (
                        <th key={colIdx}>{markText(col || `Coluna ${colIdx + 1}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {field.rows.map((row, rowIdx) => (
                      <tr key={rowIdx}>
                        {field.columns.map((_, colIdx) => (
                          <td key={colIdx}>{markText(row[colIdx] ?? '')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            }
          />
        </section>
      );
    case 'ARTICLE':
      return (
        <section className="proposal-field-card proposal-field-card--article">
          <h3 className="proposal-field-card__label">
            Artigo {renderedArticleNum ?? markText(String(field.articleNum))}
          </h3>
          <p className="proposal-field-card__text">{renderedText ?? markText(field.text)}</p>
        </section>
      );
    case 'METRIC':
      return (
        <div className="proposal-field-value">
          <span className="proposal-field-value__label">
            {renderedLabel ?? markText(field.label)}
          </span>
          <strong className="proposal-field-value__amount gov-tabular">
            {renderedAmount ??
              markText(formatMetricDisplay(field.value, field.uncertainty, field.unit))}
          </strong>
        </div>
      );
    case 'CITATION': {
      const targetDocId = field.targetDocIdHex?.trim().toLowerCase();
      const targetProposal = targetDocId ? (resolveProposalById?.(targetDocId) ?? null) : null;
      return (
        <div className="proposal-field-link">
          <MaterialIcon name="science" />
          <div className="proposal-field-link__main">
            <span className="proposal-field-link__label">
              <span className="chip mr-1.5 text-[11px]">
                {CITATION_RELATION_LABELS[field.relation]}
              </span>
              {renderedLabel ?? markText(field.label || 'Referência')}
            </span>
            {field.reference && (
              <span className="proposal-field-card__text text-xs">{markText(field.reference)}</span>
            )}
            {targetDocId &&
              (targetProposal && onNavigateProposal ? (
                <button
                  type="button"
                  className="proposal-citation-target-btn"
                  onClick={() => onNavigateProposal(targetProposal.docIdHex)}
                >
                  <MaterialIcon name="description" className="gov-icon-xs" />
                  <span className="proposal-citation-target-btn__title">
                    {targetProposal.title}
                  </span>
                  <span className="proposal-citation-target-btn__id gov-tabular">
                    #{targetDocId.slice(0, 8)}
                  </span>
                  <MaterialIcon name="chevron_right" className="gov-icon-xs" />
                </button>
              ) : (
                <span className="proposal-field-link__url gov-tabular text-xs">
                  Documento #{targetDocId.slice(0, 12)}
                  {resolveProposalById ? ' (não sincronizado localmente)' : ''}
                </span>
              ))}
            {field.url &&
              (isSafeHttpUrl(field.url) ? (
                <a
                  href={field.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="proposal-field-link__url"
                >
                  {markText(field.url)}
                </a>
              ) : (
                <span className="proposal-field-link__url">{markText(field.url)}</span>
              ))}
          </div>
        </div>
      );
    }
  }
}

export function ProposalFieldsRenderer({
  fields,
  resolveProposalById,
  onNavigateProposal,
}: {
  readonly fields: readonly ProposalFieldView[];
  readonly resolveProposalById?: ((docIdHex: string) => ProposalSummaryView | null) | undefined;
  readonly onNavigateProposal?: ((docIdHex: string) => void) | undefined;
}) {
  if (fields.length === 0) {
    return null;
  }

  return (
    <div className="proposal-fields-view">
      {fields.map((field) => (
        <div
          key={field.fieldId}
          id={`proposal-field-${field.fieldId}`}
          className="proposal-field-anchor"
        >
          <ProposalSingleFieldRenderer
            field={field}
            resolveProposalById={resolveProposalById}
            onNavigateProposal={onNavigateProposal}
          />
        </div>
      ))}
    </div>
  );
}

export function validateProposalDocument(params: {
  readonly title: string;
  readonly fields: readonly ProposalFieldView[];
  readonly deadlineUnixSeconds?: number | undefined;
  readonly checkFutureDeadline?: boolean | undefined;
  readonly allowTitleOnly?: boolean | undefined;
}): string | null {
  const {
    title,
    fields,
    deadlineUnixSeconds,
    checkFutureDeadline = false,
    allowTitleOnly = false,
  } = params;
  if (title.trim().length < 5) {
    return 'O título da proposta deve ter pelo menos 5 caracteres.';
  }
  if (
    checkFutureDeadline &&
    deadlineUnixSeconds !== undefined &&
    deadlineUnixSeconds * 1000 <= Date.now()
  ) {
    return 'O prazo limite informado precisa estar no futuro.';
  }
  if (!allowTitleOnly && fields.length === 0) {
    return 'Adicione pelo menos 1 campo ao documento da proposta.';
  }
  const summaryCount = fields.filter((f) => f.kind === 'SUMMARY').length;
  if (summaryCount > 1) {
    return 'Use no máximo 1 bloco de resumo por proposta.';
  }
  for (const f of fields) {
    if (f.kind === 'SUBTITLE' && !f.label.trim()) {
      return 'Todo subtítulo precisa ter um texto.';
    }
    if (f.kind === 'SUMMARY') {
      const clean = f.text.trim();
      if (!clean) {
        return 'O bloco de resumo não pode ficar vazio.';
      }
      if (clean.length > 320 || new TextEncoder().encode(clean).length > 512) {
        return 'O resumo deve ter no máximo 320 caracteres (512 bytes).';
      }
    }
    if (f.kind === 'TEXT' && !allowTitleOnly && !f.text.trim()) {
      return `O bloco de texto "${f.label || 'sem rótulo'}" não pode ficar vazio.`;
    }
    if (f.kind === 'VALUE' && (!f.label.trim() || !f.unit.trim())) {
      return 'Campos de valor precisam de rótulo e moeda/unidade.';
    }
    if (f.kind === 'LINK') {
      const cleanUrl = f.url.trim();
      if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
        return `O link "${f.label || cleanUrl}" deve iniciar com http:// ou https://.`;
      }
    }
    if (f.kind === 'MEDIA') {
      if (!/^[0-9a-f]{64}$/i.test(f.sha256.trim()) || f.sizeBytes < 1) {
        return `O anexo "${f.label || 'Mídia'}" precisa de um hash SHA-256 válido.`;
      }
    }
    if (f.kind === 'ARTICLE' && (!f.text.trim() || f.articleNum < 1)) {
      return 'Artigos precisam de número >= 1 e texto.';
    }
    if (f.kind === 'METRIC') {
      if (!f.label.trim() || !Number.isFinite(f.value)) {
        return 'Campos de métrica precisam de rótulo e valor numérico válido.';
      }
      if (f.uncertainty !== undefined && (!Number.isFinite(f.uncertainty) || f.uncertainty < 0)) {
        return 'A incerteza (±) da métrica deve ser um número maior ou igual a zero.';
      }
    }
    if (f.kind === 'CITATION') {
      const target = f.targetDocIdHex?.trim() ?? '';
      const ref = f.reference.trim();
      const url = f.url?.trim() ?? '';
      if (!target && !ref && !url) {
        return 'Campos de citação precisam de referência (DOI/texto), hash do documento ou URL.';
      }
      if (target && !/^[0-9a-f]{64}$/i.test(target)) {
        return `Hash de documento na citação "${f.label || 'Referência'}" deve ter 64 caracteres hexadecimais.`;
      }
      if (url && !url.startsWith('http://') && !url.startsWith('https://')) {
        return `A URL da citação "${f.label || url}" deve iniciar com http:// ou https://.`;
      }
    }
  }
  return null;
}

export interface ProposalDocumentComposerProps {
  readonly modeLabel: string;
  readonly submitLabel: string;
  readonly submitIcon: 'send' | 'fork_right' | 'save';
  readonly deliberationMode: DeliberationModeKind;
  readonly quorumPct: number | null;
  readonly subjectScope: string;
  readonly parentHashHex: string | null;
  readonly draftId: string;
  readonly existingDrafts: readonly ProposalDraftRecord[];
  readonly title: string;
  readonly deadlineInput: string;
  readonly fields: readonly ProposalFieldView[];
  readonly busy: boolean;
  readonly skipConfirm?: boolean | undefined;
  readonly hideLocalDraftActions?: boolean | undefined;
  readonly hideDeadlineInput?: boolean | undefined;
  readonly titleLabel?: string | undefined;
  readonly titlePlaceholder?: string | undefined;
  readonly titleAdornment?: ReactNode | undefined;
  readonly onChangeTitle: (value: string) => void;
  readonly onChangeDeadlineInput: (value: string) => void;
  readonly onChangeFields: (fields: readonly ProposalFieldView[]) => void;
  readonly onSaveDraft: (input: SaveDraftInput) => Promise<void>;
  readonly onDeleteDraft: (draftId: string) => Promise<void>;
  readonly onLoadDraft: (draft: ProposalDraftRecord) => void;
  readonly onSubmitPublish: (payload: {
    readonly title: string;
    readonly body: string;
    readonly deadlineUnixSeconds?: number | undefined;
    readonly fields: readonly ProposalFieldView[];
  }) => Promise<boolean>;
  readonly onCancel: () => void;
}

export function ProposalDocumentComposer({
  modeLabel,
  submitLabel,
  submitIcon,
  deliberationMode,
  quorumPct,
  subjectScope,
  parentHashHex,
  draftId,
  existingDrafts,
  title,
  deadlineInput,
  fields,
  busy,
  skipConfirm = false,
  hideLocalDraftActions = false,
  hideDeadlineInput = false,
  titleLabel = 'Título da proposta (mín. 5 caracteres)',
  titlePlaceholder = 'Ex.: Instalar 12 luminárias LED',
  titleAdornment,
  onChangeTitle,
  onChangeDeadlineInput,
  onChangeFields,
  onSaveDraft,
  onDeleteDraft,
  onLoadDraft,
  onSubmitPublish,
  onCancel,
}: ProposalDocumentComposerProps) {
  const [confirming, setConfirming] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [draftSavedMsg, setDraftSavedMsg] = useState<string | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);

  const updateFieldAt = (index: number, nextField: ProposalFieldView) => {
    const next = [...fields];
    next[index] = nextField;
    onChangeFields(next);
  };

  const moveField = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) {
      return;
    }
    const next = [...fields];
    const tmp = next[index]!;
    next[index] = next[target]!;
    next[target] = tmp;
    onChangeFields(next);
  };

  const removeField = (index: number) => {
    onChangeFields(fields.filter((_, i) => i !== index));
  };

  const addField = (kind: ProposalFieldView['kind']) => {
    onChangeFields([...fields, createDefaultField(kind)]);
  };

  const validateForReview = (): string | null => validateProposalDocument({ title, fields });

  const handleEnterConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateForReview();
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    if (skipConfirm) {
      void handleConfirmPublish();
      return;
    }
    setConfirming(true);
  };

  const handleConfirmPublish = async () => {
    const deadlineUnixSeconds = localInputToUnixSeconds(deadlineInput);
    const summaryField = fields.find((f) => f.kind === 'SUMMARY');
    const firstText = fields.find((f) => f.kind === 'TEXT');
    const summaryBody =
      summaryField && summaryField.kind === 'SUMMARY'
        ? summaryField.text.slice(0, 320)
        : firstText && firstText.kind === 'TEXT'
          ? firstText.text.slice(0, 300)
          : title.trim();

    const ok = await onSubmitPublish({
      title: title.trim(),
      body: summaryBody,
      ...(deadlineUnixSeconds !== undefined ? { deadlineUnixSeconds } : {}),
      fields,
    });
    if (ok && activeDraftId) {
      await onDeleteDraft(activeDraftId);
      setActiveDraftId(null);
    }
    if (ok) {
      setConfirming(false);
    }
  };

  const handleSaveDraftClick = async (asNew = false) => {
    const deadlineUnixSeconds = localInputToUnixSeconds(deadlineInput) ?? null;
    const summaryField = fields.find((f) => f.kind === 'SUMMARY');
    const firstText = fields.find((f) => f.kind === 'TEXT');
    const targetDraftId = !asNew && activeDraftId ? activeDraftId : `${draftId}:${Date.now()}`;
    await onSaveDraft({
      draftId: targetDraftId,
      subjectScope,
      parentHashHex,
      title,
      body:
        summaryField && summaryField.kind === 'SUMMARY'
          ? summaryField.text
          : firstText && firstText.kind === 'TEXT'
            ? firstText.text
            : '',
      deadlineUnixSeconds,
      fields,
    });
    setActiveDraftId(targetDraftId);
    setDraftSavedMsg(asNew ? 'Novo rascunho salvo localmente.' : 'Rascunho salvo localmente.');
    setTimeout(() => setDraftSavedMsg(null), 2500);
  };

  const previewDeadlineSec = localInputToUnixSeconds(deadlineInput) ?? null;

  const renderDraftBanner = (draft: ProposalDraftRecord) => (
    <div key={draft.draftId} className="draft-restore-banner">
      <div className="draft-restore-banner__info">
        <MaterialIcon name="save" />
        <span>
          {activeDraftId === draft.draftId ? 'Editando: ' : 'Rascunho: '}
          {draft.title.trim() ? `“${draft.title.trim()}”` : 'Sem título'} ·{' '}
          {formatDateMs(draft.updatedAtMs)}
        </span>
      </div>
      <div className="btn-row">
        <button
          type="button"
          className="btn btn--tonal btn--sm"
          onClick={() => {
            setActiveDraftId(draft.draftId);
            onLoadDraft(draft);
          }}
        >
          Carregar
        </button>
        <button
          type="button"
          className="btn btn--outlined btn--sm"
          onClick={() => {
            if (activeDraftId === draft.draftId) {
              setActiveDraftId(null);
            }
            void onDeleteDraft(draft.draftId);
          }}
        >
          Descartar
        </button>
      </div>
    </div>
  );

  if (confirming) {
    return (
      <div className="stack">
        <div className="confirm-publish-banner">
          <MaterialIcon name="verified_user" />
          <div>
            <strong>Revisão antes de publicar</strong>
            <p className="md-body-medium">
              Depois de publicada, esta proposta fica registrada no histórico da comunidade. Ajustes
              futuros podem ser feitos criando uma nova síntese.
            </p>
          </div>
        </div>

        <section className="proposal-preview-card">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="chip chip--stze">{modeLabel}</span>
            <span className="chip">
              {deliberationMode === 'OPEN'
                ? 'Assunto aberto (sem quórum)'
                : `Quórum da comunidade: ${quorumPct ?? 51}%`}
            </span>
            {previewDeadlineSec !== null && (
              <span className="chip">Prazo: {formatDeadlineShort(previewDeadlineSec)}</span>
            )}
          </div>

          <h2 className="md-title-large mt-2.5">{title.trim()}</h2>

          <ProposalFieldsRenderer fields={fields} />
        </section>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => void handleConfirmPublish()}
          >
            <MaterialIcon name={submitIcon} />
            <span>Confirmar e publicar</span>
          </button>
          <button
            type="button"
            className="btn btn--outlined"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            Voltar e editar
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="stack" onSubmit={handleEnterConfirm}>
      {!hideLocalDraftActions &&
        existingDrafts.length === 1 &&
        renderDraftBanner(existingDrafts[0]!)}
      {!hideLocalDraftActions && existingDrafts.length > 1 && (
        <details className="progressive-details">
          <summary>
            <span>Rascunhos salvos ({existingDrafts.length})</span>
            <MaterialIcon name="expand_more" />
          </summary>
          <div className="progressive-details__body">{existingDrafts.map(renderDraftBanner)}</div>
        </details>
      )}

      {validationError && (
        <div className="banner banner--error" role="alert">
          <MaterialIcon name="warning" />
          <span>{validationError}</span>
        </div>
      )}

      {draftSavedMsg && (
        <div className="banner banner--info" role="status">
          <MaterialIcon name="check_circle" />
          <span>{draftSavedMsg}</span>
        </div>
      )}

      <div className={hideDeadlineInput ? 'stack' : 'row-2'}>
        <div className="field">
          <label htmlFor={`prop-title-${draftId}`}>{titleLabel}</label>
          <div className="relative w-full">
            <input
              id={`prop-title-${draftId}`}
              className={titleAdornment ? 'input !pr-11' : 'input'}
              minLength={5}
              required
              autoFocus={typeof window !== 'undefined' && window.innerWidth > 900}
              value={title}
              onChange={(e) => onChangeTitle(e.target.value)}
              placeholder={titlePlaceholder}
            />
            {titleAdornment && (
              <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
                {titleAdornment}
              </div>
            )}
          </div>
        </div>

        {!hideDeadlineInput && (
          <div className="field">
            <label htmlFor={`prop-deadline-${draftId}`}>Prazo limite da proposta (opcional)</label>
            <input
              id={`prop-deadline-${draftId}`}
              type="datetime-local"
              className="input"
              value={deadlineInput}
              onChange={(e) => onChangeDeadlineInput(e.target.value)}
            />
          </div>
        )}
      </div>

      <div className="composer-blocks-header">
        <span className="md-label-medium">Campos do documento ({fields.length})</span>
        <div className="composer-blocks-toolbar">
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => addField('SUBTITLE')}
          >
            + Subtítulo
          </button>
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => addField('TEXT')}
          >
            + Texto
          </button>
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            disabled={fields.some((f) => f.kind === 'SUMMARY')}
            onClick={() => addField('SUMMARY')}
          >
            + Resumo
          </button>
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => addField('VALUE')}
          >
            + Valor
          </button>
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => addField('LINK')}
          >
            <MaterialIcon name="smart_display" />
            <span>Link / Vídeo</span>
          </button>
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => addField('MEDIA')}
          >
            <MaterialIcon name="image" />
            <span>Imagem / Doc</span>
          </button>
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => addField('TABLE')}
          >
            + Tabela
          </button>
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => addField('ARTICLE')}
          >
            + Artigo
          </button>
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => addField('METRIC')}
          >
            + Métrica
          </button>
          <button
            type="button"
            className="btn btn--outlined btn--sm"
            onClick={() => addField('CITATION')}
          >
            + Citação
          </button>
        </div>
      </div>

      <div className="composer-blocks-list">
        {fields.map((field, idx) => (
          <div key={field.fieldId} className="composer-block-card">
            <div className="composer-block-card__head">
              <span className="chip">{FIELD_KIND_LABELS[field.kind]}</span>
              <div className="btn-row">
                <button
                  type="button"
                  className="icon-btn icon-btn--xs"
                  disabled={idx === 0}
                  onClick={() => moveField(idx, -1)}
                  title="Mover para cima"
                  aria-label="Mover campo para cima"
                >
                  <MaterialIcon name="arrow_upward" />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--xs"
                  disabled={idx === fields.length - 1}
                  onClick={() => moveField(idx, 1)}
                  title="Mover para baixo"
                  aria-label="Mover campo para baixo"
                >
                  <MaterialIcon name="arrow_downward" />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--xs"
                  onClick={() => removeField(idx)}
                  title="Remover campo"
                  aria-label="Remover campo"
                >
                  <MaterialIcon name="delete" />
                </button>
              </div>
            </div>

            {field.kind === 'SUBTITLE' && (
              <input
                className="input"
                aria-label="Título da seção"
                value={field.label}
                onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                placeholder="Título da seção"
              />
            )}

            {field.kind === 'TEXT' && (
              <div className="stack-sm">
                <input
                  className="input"
                  aria-label="Rótulo do texto"
                  value={field.label}
                  onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                  placeholder="Rótulo (ex.: Justificativa)"
                />
                <textarea
                  className="textarea"
                  aria-label="Conteúdo do texto"
                  value={field.text}
                  onChange={(e) => updateFieldAt(idx, { ...field, text: e.target.value })}
                  placeholder="Texto da seção..."
                />
              </div>
            )}

            {field.kind === 'SUMMARY' && (
              <div className="stack-sm">
                <textarea
                  className="textarea"
                  aria-label="Resumo da proposta"
                  maxLength={320}
                  value={field.text}
                  onChange={(e) => updateFieldAt(idx, { ...field, text: e.target.value })}
                  placeholder="Resumo curto em texto puro (até 320 caracteres) para destacar a proposta..."
                />
                <span className="muted text-xs gov-tabular">
                  {field.text.length} / 320 caracteres
                </span>
              </div>
            )}

            {field.kind === 'VALUE' && (
              <div className="row-3">
                <input
                  className="input"
                  aria-label="Descrição do valor"
                  value={field.label}
                  onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                  placeholder="Descrição do valor"
                />
                <ValueAmountInput
                  amountCents={field.amountCents}
                  onChangeAmountCents={(amountCents) =>
                    updateFieldAt(idx, { ...field, amountCents })
                  }
                />
                <input
                  className="input"
                  aria-label="Moeda ou unidade"
                  maxLength={12}
                  value={field.unit}
                  onChange={(e) => updateFieldAt(idx, { ...field, unit: e.target.value })}
                  placeholder="BRL"
                />
              </div>
            )}

            {field.kind === 'LINK' && (
              <div className="row-2">
                <input
                  className="input"
                  aria-label="Rótulo do link"
                  value={field.label}
                  onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                  placeholder="Rótulo do link"
                />
                <input
                  className="input"
                  aria-label="URL do link"
                  type="url"
                  value={field.url}
                  onChange={(e) => updateFieldAt(idx, { ...field, url: e.target.value })}
                  placeholder="https://..."
                />
              </div>
            )}

            {field.kind === 'MEDIA' && (
              <ProposalMediaFieldEditor
                field={field}
                onChange={(next) => updateFieldAt(idx, next)}
              />
            )}

            {field.kind === 'METRIC' && (
              <div className="stack-sm">
                <div className="row-2">
                  <input
                    className="input"
                    aria-label="Nome da métrica"
                    value={field.label}
                    onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                    placeholder="Métrica (ex.: p-valor, Acurácia)"
                  />
                  <input
                    className="input"
                    aria-label="Unidade da métrica"
                    maxLength={16}
                    value={field.unit}
                    onChange={(e) => updateFieldAt(idx, { ...field, unit: e.target.value })}
                    placeholder="Unidade (ex.: %, mg/L, p)"
                  />
                </div>
                <div className="row-2">
                  <MetricDecimalInput
                    value={field.value}
                    ariaLabel="Valor numérico da métrica"
                    placeholder="Valor (ex.: 0.0042)"
                    onChangeValue={(val) => updateFieldAt(idx, { ...field, value: val ?? 0 })}
                  />
                  <MetricDecimalInput
                    value={field.uncertainty}
                    allowNegative={false}
                    ariaLabel="Incerteza (±) opcional"
                    placeholder="± Incerteza (opcional)"
                    onChangeValue={(unc) =>
                      updateFieldAt(idx, {
                        ...field,
                        uncertainty: unc,
                      })
                    }
                  />
                </div>
              </div>
            )}

            {field.kind === 'CITATION' && (
              <div className="stack-sm">
                <div className="row-2">
                  <select
                    className="input"
                    aria-label="Relação da citação"
                    value={field.relation}
                    onChange={(e) =>
                      updateFieldAt(idx, {
                        ...field,
                        relation: Number(e.target.value) as CitationRelationValue,
                      })
                    }
                  >
                    <option value={CitationRelation.CITES}>Cita</option>
                    <option value={CitationRelation.EXTENDS}>Estende</option>
                    <option value={CitationRelation.REPLICATES}>Replica</option>
                    <option value={CitationRelation.REFUTES}>Contesta</option>
                  </select>
                  <input
                    className="input"
                    aria-label="Rótulo da citação"
                    value={field.label}
                    onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                    placeholder="Título / Autor (Ano)"
                  />
                </div>
                <input
                  className="input"
                  aria-label="Referência ou DOI"
                  value={field.reference}
                  onChange={(e) => updateFieldAt(idx, { ...field, reference: e.target.value })}
                  placeholder="DOI: 10.1038/... ou referência textual"
                />
                <div className="row-2">
                  <input
                    className="input"
                    aria-label="URL da citação (opcional)"
                    type="url"
                    value={field.url ?? ''}
                    onChange={(e) =>
                      updateFieldAt(idx, {
                        ...field,
                        url: e.target.value || undefined,
                      })
                    }
                    placeholder="https://doi.org/... (opcional)"
                  />
                  <input
                    className="input"
                    aria-label="Hash SHA-256 do documento no Sintetize (opcional)"
                    value={field.targetDocIdHex ?? ''}
                    onChange={(e) =>
                      updateFieldAt(idx, {
                        ...field,
                        targetDocIdHex: e.target.value.trim() || undefined,
                      })
                    }
                    placeholder="Hash 64 hex no Sintetize (opcional)"
                  />
                </div>
              </div>
            )}

            {field.kind === 'ARTICLE' && (
              <div className="stack-sm">
                <div className="row-2">
                  <input
                    className="input"
                    aria-label="Número do artigo"
                    type="number"
                    min={1}
                    value={field.articleNum}
                    onChange={(e) => {
                      const n = Math.max(1, Math.floor(Number(e.target.value) || 1));
                      updateFieldAt(idx, {
                        ...field,
                        articleNum: n,
                        label: `Art. ${n}`,
                      });
                    }}
                    placeholder="Número"
                  />
                </div>
                <textarea
                  className="textarea"
                  aria-label="Texto do artigo"
                  value={field.text}
                  onChange={(e) => updateFieldAt(idx, { ...field, text: e.target.value })}
                  placeholder="Texto do artigo ou regra..."
                />
              </div>
            )}

            {field.kind === 'TABLE' && (
              <div className="stack-sm">
                <input
                  className="input"
                  aria-label="Título da tabela"
                  value={field.label}
                  onChange={(e) => updateFieldAt(idx, { ...field, label: e.target.value })}
                  placeholder="Título da tabela"
                />
                <div className="proposal-field-table-wrap">
                  <table className="proposal-field-table proposal-field-table--edit">
                    <thead>
                      <tr>
                        {field.columns.map((col, colIdx) => (
                          <th key={colIdx}>
                            <input
                              className="input input--xs"
                              aria-label={`Nome da coluna ${colIdx + 1}`}
                              value={col}
                              onChange={(e) => {
                                const cols = [...field.columns];
                                cols[colIdx] = e.target.value;
                                updateFieldAt(idx, { ...field, columns: cols });
                              }}
                              placeholder={`Col ${colIdx + 1}`}
                            />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {field.rows.map((row, rowIdx) => (
                        <tr key={rowIdx}>
                          {field.columns.map((_, colIdx) => (
                            <td key={colIdx}>
                              <input
                                className="input input--xs"
                                aria-label={`Linha ${rowIdx + 1}, ${
                                  field.columns[colIdx] || `Coluna ${colIdx + 1}`
                                }`}
                                value={row[colIdx] ?? ''}
                                onChange={(e) => {
                                  const nextRows = field.rows.map((r, rI) =>
                                    rI === rowIdx
                                      ? field.columns.map((__, cI) =>
                                          cI === colIdx ? e.target.value : (r[cI] ?? ''),
                                        )
                                      : [...r],
                                  );
                                  updateFieldAt(idx, { ...field, rows: nextRows });
                                }}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn--outlined btn--sm"
                    onClick={() =>
                      updateFieldAt(idx, {
                        ...field,
                        rows: [...field.rows, field.columns.map(() => '')],
                      })
                    }
                  >
                    + Linha
                  </button>
                  {field.rows.length > 1 && (
                    <button
                      type="button"
                      className="btn btn--sm"
                      aria-label="Remover última linha"
                      onClick={() =>
                        updateFieldAt(idx, {
                          ...field,
                          rows: field.rows.slice(0, -1),
                        })
                      }
                    >
                      − Linha
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--outlined btn--sm"
                    onClick={() =>
                      updateFieldAt(idx, {
                        ...field,
                        columns: [...field.columns, `Coluna ${field.columns.length + 1}`],
                        rows: field.rows.map((r) => [...r, '']),
                      })
                    }
                  >
                    + Coluna
                  </button>
                  {field.columns.length > 1 && (
                    <button
                      type="button"
                      className="btn btn--sm"
                      aria-label="Remover última coluna"
                      onClick={() =>
                        updateFieldAt(idx, {
                          ...field,
                          columns: field.columns.slice(0, -1),
                          rows: field.rows.map((r) => r.slice(0, -1)),
                        })
                      }
                    >
                      − Coluna
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          <MaterialIcon name={skipConfirm ? submitIcon : 'preview'} />
          <span>{skipConfirm ? submitLabel : `Revisar e ${submitLabel}`}</span>
        </button>
        {!hideLocalDraftActions && (
          <>
            <button
              type="button"
              className="btn btn--tonal"
              disabled={busy}
              onClick={() => void handleSaveDraftClick(false)}
            >
              <MaterialIcon name="save" />
              <span>{activeDraftId ? 'Atualizar rascunho' : 'Salvar rascunho local'}</span>
            </button>
            {activeDraftId && (
              <button
                type="button"
                className="btn btn--outlined"
                disabled={busy}
                onClick={() => void handleSaveDraftClick(true)}
              >
                <MaterialIcon name="add" />
                <span>Salvar como novo</span>
              </button>
            )}
          </>
        )}
        <button type="button" className="btn btn--outlined" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
