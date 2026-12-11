import { useMemo, useState } from 'react';
import { MaterialIcon } from './MaterialIcon.js';

export type TableChartKind = 'bar' | 'line' | 'pie' | 'scatter';

export interface TableChartInfo {
  readonly numericColIndices: readonly number[];
  readonly defaultXCol: number;
  readonly defaultYCols: readonly number[];
}

const CHART_PALETTE = [
  'var(--md-sys-color-primary, #1b6ef3)',
  '#0f9d58',
  '#f4b400',
  '#db4437',
  '#8e24aa',
  '#00acc1',
] as const;

/**
 * Converte células textuais comuns (incluindo `12,5`, `1.250,50`, `85%`, `R$ 100,00`) em número finito.
 */
export function parseTableNumericCell(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/^[R$€£¥\s]+/i, '')
    .replace(/%+$/g, '')
    .replace(/\s+/g, '');
  if (!cleaned || !/^[+-]?[\d.,]+$/.test(cleaned)) {
    return null;
  }

  let normalized = cleaned;
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // Último separador define o decimal
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = cleaned.split(',');
    normalized =
      parts.length === 2 && parts[1]!.length <= 6
        ? `${parts[0]}.${parts[1]}`
        : cleaned.replace(/,/g, '');
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

/**
 * Identifica se uma tabela possui colunas numéricas viáveis para visualização gráfica.
 */
export function analyzeTableChartability(
  columns: readonly string[],
  rows: readonly (readonly string[])[],
): TableChartInfo | null {
  if (columns.length === 0 || rows.length === 0) {
    return null;
  }

  const numericColIndices: number[] = [];
  for (let c = 0; c < columns.length; c += 1) {
    let validCount = 0;
    for (const row of rows) {
      if (parseTableNumericCell(row[c] ?? '') !== null) {
        validCount += 1;
      }
    }
    if (validCount > 0) {
      numericColIndices.push(c);
    }
  }

  if (numericColIndices.length === 0) {
    return null;
  }

  const nonNumericIndex = columns.findIndex((_, idx) => !numericColIndices.includes(idx));
  const defaultXCol = nonNumericIndex >= 0 ? nonNumericIndex : 0;
  const candidateY = numericColIndices.filter((c) => c !== defaultXCol);
  const defaultYCols = candidateY.length > 0 ? candidateY.slice(0, 4) : [numericColIndices[0]!];

  return {
    numericColIndices,
    defaultXCol,
    defaultYCols,
  };
}

function formatTickValue(val: number): string {
  const abs = Math.abs(val);
  if (abs === 0) {
    return '0';
  }
  if (abs >= 1_000_000) {
    return `${(val / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 10_000) {
    return `${(val / 1_000).toFixed(1)}k`;
  }
  if (abs < 0.01) {
    return val.toExponential(1);
  }
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, '');
}

function truncateLabel(raw: string, maxLen = 14): string {
  const clean = raw.trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export function TableChartView({
  columns,
  rows,
  chartInfo,
}: {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly chartInfo: TableChartInfo;
}) {
  const [chartKind, setChartKind] = useState<TableChartKind>('bar');
  const [xCol, setXCol] = useState<number>(chartInfo.defaultXCol);
  const [yCols, setYCols] = useState<readonly number[]>(chartInfo.defaultYCols);

  const activeYCols = useMemo(() => {
    const valid = yCols.filter((c) => chartInfo.numericColIndices.includes(c));
    return valid.length > 0 ? valid : [chartInfo.numericColIndices[0]!];
  }, [chartInfo.numericColIndices, yCols]);

  const canScatter = chartInfo.numericColIndices.includes(xCol) && activeYCols.length >= 1;

  const effectiveKind: TableChartKind = chartKind === 'scatter' && !canScatter ? 'bar' : chartKind;

  const toggleYCol = (colIdx: number) => {
    setYCols((prev) => {
      if (prev.includes(colIdx)) {
        return prev.length > 1 ? prev.filter((c) => c !== colIdx) : prev;
      }
      return [...prev, colIdx].slice(0, 6);
    });
  };

  // Dados preparados
  const xLabels = useMemo(
    () => rows.map((row, idx) => row[xCol]?.trim() || `#${idx + 1}`),
    [rows, xCol],
  );

  const seriesData = useMemo(
    () =>
      activeYCols.map((colIdx, sIdx) => ({
        colIdx,
        name: columns[colIdx]?.trim() || `Série ${colIdx + 1}`,
        color: CHART_PALETTE[sIdx % CHART_PALETTE.length]!,
        values: rows.map((row) => parseTableNumericCell(row[colIdx] ?? '')),
      })),
    [activeYCols, columns, rows],
  );

  // Pizza usa a primeira série selecionada com valores positivos
  const pieItems = useMemo(() => {
    const firstSeries = seriesData[0];
    if (!firstSeries) {
      return [];
    }
    const items: Array<{ label: string; value: number; color: string }> = [];
    for (let i = 0; i < rows.length; i += 1) {
      const val = firstSeries.values[i];
      if (val !== null && val !== undefined && val > 0) {
        items.push({
          label: xLabels[i] ?? `#${i + 1}`,
          value: val,
          color: CHART_PALETTE[items.length % CHART_PALETTE.length]!,
        });
      }
    }
    return items;
  }, [rows.length, seriesData, xLabels]);

  const allNumericValues = useMemo(() => {
    const nums: number[] = [];
    for (const s of seriesData) {
      for (const v of s.values) {
        if (v !== null) {
          nums.push(v);
        }
      }
    }
    return nums;
  }, [seriesData]);

  const minVal = allNumericValues.length > 0 ? Math.min(0, ...allNumericValues) : 0;
  const maxVal = allNumericValues.length > 0 ? Math.max(0, ...allNumericValues) : 1;
  const span = maxVal - minVal || 1;

  const svgWidth = 560;
  const svgHeight = 230;
  const padLeft = 52;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 38;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const yToPx = (val: number) => padTop + plotH - ((val - minVal) / span) * plotH;
  const zeroY = yToPx(0);

  return (
    <div className="stack-sm rounded-[var(--radius-sm)] border border-outline-variant bg-surface-subtle p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label="Tipo de gráfico"
        >
          {(
            [
              ['bar', 'Colunas'],
              ['line', 'Linhas'],
              ['pie', 'Pizza'],
              ...(chartInfo.numericColIndices.length >= 2
                ? [['scatter', 'Dispersão'] as const]
                : []),
            ] as const
          ).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              className={
                effectiveKind === kind
                  ? 'chip chip--active text-xs cursor-pointer'
                  : 'chip text-xs cursor-pointer opacity-80 hover:opacity-100'
              }
              onClick={() => {
                if (kind === 'scatter' && !chartInfo.numericColIndices.includes(xCol)) {
                  setXCol(chartInfo.numericColIndices[0]!);
                }
                setChartKind(kind);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <label className="flex items-center gap-1">
            <span>Eixo X:</span>
            <select
              className="rounded border border-outline-variant bg-surface px-1.5 py-0.5 text-xs"
              value={xCol}
              onChange={(e) => setXCol(Number(e.target.value))}
            >
              {columns.map((col, idx) => (
                <option key={idx} value={idx}>
                  {col || `Col ${idx + 1}`}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {chartInfo.numericColIndices.length > 1 && effectiveKind !== 'pie' && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted">Séries:</span>
          {chartInfo.numericColIndices.map((colIdx) => {
            const active = activeYCols.includes(colIdx);
            const sIndex = activeYCols.indexOf(colIdx);
            const dotColor = active
              ? CHART_PALETTE[sIndex % CHART_PALETTE.length]
              : 'var(--md-sys-color-outline)';
            return (
              <button
                key={colIdx}
                type="button"
                className={active ? 'chip chip--active text-xs' : 'chip text-xs opacity-65'}
                onClick={() => toggleYCol(colIdx)}
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: dotColor }}
                />
                <span>{columns[colIdx] || `Col ${colIdx + 1}`}</span>
              </button>
            );
          })}
        </div>
      )}

      {effectiveKind === 'pie' ? (
        pieItems.length === 0 ? (
          <p className="md-body-small text-muted">
            O gráfico de pizza requer valores positivos na série selecionada.
          </p>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-4 py-1">
            <svg
              viewBox="0 0 180 180"
              className="h-[170px] w-[170px] shrink-0"
              role="img"
              aria-label="Gráfico de pizza da tabela"
            >
              {(() => {
                const total = pieItems.reduce((acc, item) => acc + item.value, 0);
                let cumAngle = -Math.PI / 2;
                const cx = 90;
                const cy = 90;
                const r = 74;
                return pieItems.map((item, idx) => {
                  const sliceAngle = (item.value / total) * Math.PI * 2;
                  const startAngle = cumAngle;
                  const endAngle = cumAngle + sliceAngle;
                  cumAngle = endAngle;
                  if (pieItems.length === 1) {
                    return (
                      <circle key={idx} cx={cx} cy={cy} r={r} fill={item.color}>
                        <title>{`${item.label}: ${item.value} (100%)`}</title>
                      </circle>
                    );
                  }
                  const x1 = cx + r * Math.cos(startAngle);
                  const y1 = cy + r * Math.sin(startAngle);
                  const x2 = cx + r * Math.cos(endAngle);
                  const y2 = cy + r * Math.sin(endAngle);
                  const largeArc = sliceAngle > Math.PI ? 1 : 0;
                  const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
                  const pct = ((item.value / total) * 100).toFixed(1);
                  return (
                    <path key={idx} d={d} fill={item.color} stroke="white" strokeWidth={1.2}>
                      <title>{`${item.label}: ${item.value} (${pct}%)`}</title>
                    </path>
                  );
                });
              })()}
            </svg>
            <div className="stack-xs max-w-[260px] text-xs">
              {(() => {
                const total = pieItems.reduce((acc, item) => acc + item.value, 0);
                return pieItems.slice(0, 12).map((item, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate">{item.label}</span>
                    <span className="ml-auto font-medium gov-tabular">
                      {formatTickValue(item.value)} ({((item.value / total) * 100).toFixed(1)}%)
                    </span>
                  </div>
                ));
              })()}
            </div>
          </div>
        )
      ) : (
        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="h-auto min-w-[360px] w-full"
            role="img"
            aria-label="Visualização gráfica da tabela"
          >
            {/* Linhas de grade horizontais */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const val = minVal + span * t;
              const y = yToPx(val);
              return (
                <g key={t}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={svgWidth - padRight}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={0.1}
                  />
                  <text
                    x={padLeft - 6}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="10"
                    fill="currentColor"
                    opacity={0.65}
                  >
                    {formatTickValue(val)}
                  </text>
                </g>
              );
            })}

            {/* Eixo zero */}
            <line
              x1={padLeft}
              y1={zeroY}
              x2={svgWidth - padRight}
              y2={zeroY}
              stroke="currentColor"
              strokeOpacity={0.25}
            />

            {effectiveKind === 'bar' &&
              rows.map((_, rowIdx) => {
                const groupWidth = plotW / Math.max(1, rows.length);
                const barSlot = groupWidth * 0.76;
                const singleBarW = Math.max(4, barSlot / Math.max(1, seriesData.length));
                const groupStart = padLeft + rowIdx * groupWidth + (groupWidth - barSlot) / 2;

                return (
                  <g key={rowIdx}>
                    {seriesData.map((s, sIdx) => {
                      const val = s.values[rowIdx];
                      if (val === null || val === undefined) {
                        return null;
                      }
                      const yVal = yToPx(val);
                      const top = Math.min(yVal, zeroY);
                      const height = Math.max(1.5, Math.abs(zeroY - yVal));
                      const x = groupStart + sIdx * singleBarW;
                      return (
                        <rect
                          key={s.colIdx}
                          x={x}
                          y={top}
                          width={Math.max(2, singleBarW - 1)}
                          height={height}
                          rx={2}
                          fill={s.color}
                        >
                          <title>{`${xLabels[rowIdx]} · ${s.name}: ${val}`}</title>
                        </rect>
                      );
                    })}
                    {(rows.length <= 12 ||
                      rowIdx % Math.ceil(rows.length / 8) === 0 ||
                      rowIdx === rows.length - 1) && (
                      <text
                        x={padLeft + rowIdx * groupWidth + groupWidth / 2}
                        y={svgHeight - 12}
                        textAnchor="middle"
                        fontSize="10"
                        fill="currentColor"
                        opacity={0.7}
                      >
                        {truncateLabel(xLabels[rowIdx] ?? '')}
                      </text>
                    )}
                  </g>
                );
              })}

            {effectiveKind === 'line' &&
              seriesData.map((s) => {
                const pts: Array<{ x: number; y: number; val: number; idx: number }> = [];
                const step = rows.length > 1 ? plotW / (rows.length - 1) : 0;
                for (let i = 0; i < rows.length; i += 1) {
                  const val = s.values[i];
                  if (val === null || val === undefined) {
                    continue;
                  }
                  const x = rows.length === 1 ? padLeft + plotW / 2 : padLeft + i * step;
                  pts.push({ x, y: yToPx(val), val, idx: i });
                }
                if (pts.length === 0) {
                  return null;
                }
                const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
                return (
                  <g key={s.colIdx}>
                    <path d={pathD} fill="none" stroke={s.color} strokeWidth={2} />
                    {pts.map((p) => (
                      <circle key={p.idx} cx={p.x} cy={p.y} r={3.5} fill={s.color}>
                        <title>{`${xLabels[p.idx]} · ${s.name}: ${p.val}`}</title>
                      </circle>
                    ))}
                  </g>
                );
              })}

            {effectiveKind === 'line' &&
              rows.map((_, rowIdx) => {
                if (
                  rows.length > 12 &&
                  rowIdx % Math.ceil(rows.length / 8) !== 0 &&
                  rowIdx !== rows.length - 1
                ) {
                  return null;
                }
                const step = rows.length > 1 ? plotW / (rows.length - 1) : 0;
                const x = rows.length === 1 ? padLeft + plotW / 2 : padLeft + rowIdx * step;
                return (
                  <text
                    key={rowIdx}
                    x={x}
                    y={svgHeight - 12}
                    textAnchor="middle"
                    fontSize="10"
                    fill="currentColor"
                    opacity={0.7}
                  >
                    {truncateLabel(xLabels[rowIdx] ?? '')}
                  </text>
                );
              })}

            {effectiveKind === 'scatter' &&
              (() => {
                const xNums = rows.map((row) => parseTableNumericCell(row[xCol] ?? ''));
                const validXs = xNums.filter((n): n is number => n !== null);
                if (validXs.length === 0) {
                  return null;
                }
                const xMin = Math.min(...validXs);
                const xMax = Math.max(...validXs);
                const xSpan = xMax - xMin || 1;
                const xToPx = (v: number) => padLeft + ((v - xMin) / xSpan) * plotW;
                return (
                  <g>
                    {[0, 0.5, 1].map((t) => {
                      const xv = xMin + xSpan * t;
                      return (
                        <text
                          key={t}
                          x={xToPx(xv)}
                          y={svgHeight - 12}
                          textAnchor="middle"
                          fontSize="10"
                          fill="currentColor"
                          opacity={0.7}
                        >
                          {formatTickValue(xv)}
                        </text>
                      );
                    })}
                    {seriesData.map((s) =>
                      rows.map((_, rowIdx) => {
                        const xv = xNums[rowIdx];
                        const yv = s.values[rowIdx];
                        if (xv === null || xv === undefined || yv === null || yv === undefined) {
                          return null;
                        }
                        return (
                          <circle
                            key={`${s.colIdx}-${rowIdx}`}
                            cx={xToPx(xv)}
                            cy={yToPx(yv)}
                            r={4}
                            fill={s.color}
                            fillOpacity={0.85}
                          >
                            <title>{`${s.name}: (${xv}, ${yv})`}</title>
                          </circle>
                        );
                      }),
                    )}
                  </g>
                );
              })()}
          </svg>
        </div>
      )}

      {effectiveKind !== 'pie' && seriesData.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {seriesData.map((s) => (
            <span key={s.colIdx} className="flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: s.color }}
              />
              <span>{s.name}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Wrapper sutil para tabelas com opção discreta de alternar entre Tabela e Gráfico.
 */
export function InteractiveTableBlock({
  columns,
  rows,
  title,
  tableNode,
}: {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly title?: React.ReactNode;
  readonly tableNode: React.ReactNode;
}) {
  const [showChart, setShowChart] = useState(false);
  const chartInfo = useMemo(() => analyzeTableChartability(columns, rows), [columns, rows]);

  return (
    <div className="stack-xs">
      {(title || chartInfo) && (
        <div className="flex items-center justify-between gap-2">
          <div>{title}</div>
          {chartInfo && (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted opacity-75 transition hover:bg-surface-subtle hover:opacity-100 cursor-pointer"
              onClick={() => setShowChart((prev) => !prev)}
              title={showChart ? 'Voltar para tabela' : 'Visualizar dados em gráfico'}
            >
              <MaterialIcon name={showChart ? 'list' : 'leaderboard'} className="gov-icon-xs" />
              <span>{showChart ? 'Tabela' : 'Gráfico'}</span>
            </button>
          )}
        </div>
      )}

      {showChart && chartInfo ? (
        <TableChartView columns={columns} rows={rows} chartInfo={chartInfo} />
      ) : (
        <div className="proposal-field-table-wrap">{tableNode}</div>
      )}
    </div>
  );
}

/**
 * Parser CSV leve (suporta aspas e separador `,` ou `;`) limitado a 200 linhas / 12 colunas para prévia segura.
 */
export function parseCsvPreview(
  rawText: string,
  maxRows = 200,
  maxCols = 12,
): {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly truncated: boolean;
} | null {
  const lines = rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return null;
  }

  const firstLine = lines[0]!;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const semiCount = (firstLine.match(/;/g) ?? []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const parseLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
        if (cells.length >= maxCols) {
          break;
        }
      } else {
        current += ch;
      }
    }
    if (cells.length < maxCols) {
      cells.push(current.trim());
    }
    return cells;
  };

  const columns = parseLine(firstLine);
  if (columns.length === 0) {
    return null;
  }

  const dataLines = lines.slice(1, 1 + maxRows);
  const rows = dataLines.map((line) => {
    const parsed = parseLine(line);
    return columns.map((_, idx) => parsed[idx] ?? '');
  });

  return {
    columns,
    rows,
    truncated: lines.length - 1 > maxRows,
  };
}
