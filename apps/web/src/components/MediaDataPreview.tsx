import { useEffect, useState } from 'react';
import { fetchVerifiedMediaBytes } from '../utils/media-client.js';
import { MaterialIcon } from './MaterialIcon.js';
import { InteractiveTableBlock, parseCsvPreview } from './TableChartVisualizer.js';

const TEXT_PREVIEW_MIMES = new Set([
  'text/markdown',
  'text/plain',
  'application/json',
  'application/x-bibtex',
  'application/x-research-info-systems',
]);

const MAX_TEXT_PREVIEW_CHARS = 80_000;

export function isPreviewableDocumentMime(mimeType: string): boolean {
  return (
    mimeType === 'application/pdf' || mimeType === 'text/csv' || TEXT_PREVIEW_MIMES.has(mimeType)
  );
}

type PreviewPayload =
  | { readonly kind: 'pdf'; readonly url: string }
  | {
      readonly kind: 'csv';
      readonly columns: readonly string[];
      readonly rows: readonly (readonly string[])[];
      readonly truncated: boolean;
    }
  | { readonly kind: 'text'; readonly content: string; readonly truncated: boolean };

/**
 * Visualizador sob demanda (verifica SHA-256) para CSV (tabela + gráfico), JSON, MD, TXT, BIB, RIS e PDF.
 */
export function InlineMediaDocumentPreview({
  sha256,
  mimeType,
  label,
  serverUrl,
  open,
}: {
  readonly sha256: string;
  readonly mimeType: string;
  readonly label: string;
  readonly serverUrl: string;
  readonly open: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<PreviewPayload | null>(null);

  useEffect(() => {
    if (!open || !serverUrl || !sha256) {
      return;
    }

    let active = true;
    let pdfObjectUrl: string | null = null;
    setLoading(true);
    setError(null);
    setPayload(null);

    void fetchVerifiedMediaBytes(serverUrl, sha256)
      .then((bytes) => {
        if (!active) {
          return;
        }
        if (mimeType === 'application/pdf') {
          const blob = new Blob([new Uint8Array(bytes).buffer], { type: 'application/pdf' });
          pdfObjectUrl = URL.createObjectURL(blob);
          setPayload({ kind: 'pdf', url: pdfObjectUrl });
          return;
        }

        const rawText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (mimeType === 'text/csv') {
          const parsed = parseCsvPreview(rawText);
          if (!parsed) {
            throw new Error('Arquivo CSV vazio ou sem cabeçalho legível.');
          }
          setPayload({
            kind: 'csv',
            columns: parsed.columns,
            rows: parsed.rows,
            truncated: parsed.truncated,
          });
          return;
        }

        let formatted = rawText;
        if (mimeType === 'application/json') {
          try {
            formatted = JSON.stringify(JSON.parse(rawText), null, 2);
          } catch {
            formatted = rawText;
          }
        }
        const truncated = formatted.length > MAX_TEXT_PREVIEW_CHARS;
        setPayload({
          kind: 'text',
          content: truncated ? formatted.slice(0, MAX_TEXT_PREVIEW_CHARS) : formatted,
          truncated,
        });
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Falha ao carregar prévia do arquivo.');
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      if (pdfObjectUrl) {
        URL.revokeObjectURL(pdfObjectUrl);
      }
    };
  }, [mimeType, open, serverUrl, sha256]);

  if (!open) {
    return null;
  }

  return (
    <div className="stack-xs rounded-[var(--radius-sm)] border border-outline-variant bg-surface p-2">
      {loading && (
        <span className="md-body-small text-muted">Carregando e verificando SHA-256...</span>
      )}
      {error && <span className="md-body-small text-removal">{error}</span>}

      {payload?.kind === 'pdf' && (
        <iframe
          src={payload.url}
          sandbox=""
          title={label || 'Visualização de PDF'}
          className="h-[360px] w-full rounded-[var(--radius-xs)] border border-outline-variant bg-white"
        />
      )}

      {payload?.kind === 'csv' && (
        <div className="stack-xs">
          <InteractiveTableBlock
            columns={payload.columns}
            rows={payload.rows}
            title={
              <span className="md-label-small text-muted">
                Prévia CSV ({payload.rows.length} {payload.rows.length === 1 ? 'linha' : 'linhas'}
                {payload.truncated ? ' — exibindo primeiras 200' : ''})
              </span>
            }
            tableNode={
              <table className="proposal-field-table">
                <thead>
                  <tr>
                    {payload.columns.map((col, colIdx) => (
                      <th key={colIdx}>{col || `Col ${colIdx + 1}`}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {payload.rows.slice(0, 50).map((row, rowIdx) => (
                    <tr key={rowIdx}>
                      {payload.columns.map((_, colIdx) => (
                        <td key={colIdx}>{row[colIdx] ?? ''}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          />
          {payload.rows.length > 50 && (
            <span className="md-body-small text-muted">
              Tabela exibindo 50 de {payload.rows.length} linhas carregadas (gráfico usa todas as{' '}
              {payload.rows.length}). Baixe o arquivo para ver completo.
            </span>
          )}
        </div>
      )}

      {payload?.kind === 'text' && (
        <div className="stack-xs">
          <pre className="max-h-[300px] overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-xs)] bg-surface-subtle p-2 text-xs leading-relaxed">
            {payload.content}
          </pre>
          {payload.truncated && (
            <span className="md-body-small text-muted">
              Prévia limitada aos primeiros 80 KB. Use “Baixar” para acessar o arquivo inteiro.
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function MediaPreviewToggleButton({
  open,
  onToggle,
}: {
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-muted opacity-80 transition hover:bg-surface-subtle hover:opacity-100 cursor-pointer"
      onClick={onToggle}
      title={open ? 'Ocultar prévia' : 'Visualizar conteúdo'}
    >
      <MaterialIcon name={open ? 'visibility_off' : 'preview'} className="gov-icon-xs" />
      <span>{open ? 'Ocultar' : 'Ver'}</span>
    </button>
  );
}
