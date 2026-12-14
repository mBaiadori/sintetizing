import { utf8ToBytes } from '@noble/hashes/utils';
import { CitationRelation, type CitationRelationValue, WIRE_CONSTANTS } from '@sintetizing/wire';
import type {
  ProposalFieldView,
  ProposalSummaryView,
  SubjectSummaryView,
  SubjectWorkshopView,
} from './types.js';

export const PROPOSAL_EXCHANGE_FORMAT = 'sintetize-proposal-v1';

const MAX_IMPORT_BYTES = WIRE_CONSTANTS.MAX_PACKET_SIZE; // 102.400 bytes
const MAX_IMPORT_FIELDS = 64;
const MAX_TITLE_BYTES = 160;
const MIN_TITLE_BYTES = 5;
const MAX_SUBTITLE_LABEL_BYTES = 160;
const MAX_FIELD_LABEL_BYTES = 120;
const MAX_FIELD_TEXT_BYTES = 4000;
const MAX_FIELD_SUMMARY_BYTES = 512;
const MAX_VALUE_UNIT_BYTES = 16;
const MIN_LINK_URL_BYTES = 8;
const MAX_LINK_URL_BYTES = 1024;
const MAX_TABLE_COLS = 12;
const MAX_TABLE_ROWS = 200;
const MAX_TABLE_CELL_BYTES = 500;
const MAX_TABLE_BLOCK_BYTES = 16384;
const MAX_ARTICLE_TEXT_BYTES = 2000;
const MAX_CITATION_REF_BYTES = 512;
const MAX_SYNTHESIS_NOTE_CHARS = 1000;

export interface ImportedProposalData {
  readonly title: string;
  readonly fields: readonly ProposalFieldView[];
  readonly synthesisNote: string | null;
}

export type ProposalImportResult =
  | { readonly ok: true; readonly proposal: ImportedProposalData }
  | { readonly ok: false; readonly errors: readonly string[] };

function byteLength(value: string): number {
  return utf8ToBytes(value).length;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatCents(amountCents: number): string {
  const num = amountCents / 100;
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

function formatFieldAsMarkdown(field: ProposalFieldView): string {
  switch (field.kind) {
    case 'SUBTITLE':
      return `#### ${field.label}`;
    case 'TEXT':
      return field.label.trim() ? `**${field.label}:**\n${field.text}` : field.text;
    case 'SUMMARY':
      return `> **Resumo:** ${field.text}`;
    case 'VALUE':
      return `- **${field.label}:** ${formatCents(field.amountCents)} ${field.unit}`;
    case 'LINK':
      return `- **${field.label || 'Link'}:** ${field.url}`;
    case 'MEDIA':
      return `- **Anexo (${field.mimeType}):** ${field.label || 'Arquivo'} (\`${field.sha256.slice(0, 12)}...\`, ${field.sizeBytes} bytes)`;
    case 'TABLE': {
      const header = `| ${field.columns.join(' | ')} |`;
      const sep = `| ${field.columns.map(() => '---').join(' | ')} |`;
      const rows = field.rows.map((row) => `| ${row.join(' | ')} |`).join('\n');
      const titleLine = field.label.trim() ? `**${field.label}:**\n` : '';
      return `${titleLine}${header}\n${sep}\n${rows}`;
    }
    case 'ARTICLE':
      return `**Art. ${field.articleNum}${field.label && field.label !== `Art. ${field.articleNum}` ? ` (${field.label})` : ''}:** ${field.text}`;
    case 'METRIC': {
      const unc = field.uncertainty !== undefined ? ` ± ${field.uncertainty}` : '';
      const unit = field.unit ? ` ${field.unit}` : '';
      return `- **${field.label}:** ${field.value}${unc}${unit}`;
    }
    case 'CITATION': {
      const relMap: Readonly<Record<CitationRelationValue, string>> = {
        1: 'Cita',
        2: 'Estende',
        3: 'Replica',
        4: 'Contesta',
      };
      const parts = [
        field.reference,
        field.targetDocIdHex ? `doc:${field.targetDocIdHex.slice(0, 12)}` : '',
        field.url ?? '',
      ].filter(Boolean);
      return `- **${relMap[field.relation]} (${field.label || 'Referência'}):** ${parts.join(' · ')}`;
    }
  }
}

export interface ProposalSchemaFieldDescriptor {
  readonly kind: Exclude<ProposalFieldView['kind'], 'MEDIA'>;
  readonly schemaExample: string;
  readonly description: string;
}

export const PROPOSAL_SCHEMA_FIELD_DESCRIPTORS: readonly ProposalSchemaFieldDescriptor[] = [
  {
    kind: 'SUBTITLE',
    schemaExample: '{ "kind": "SUBTITLE", "label": "Título da seção (1..160 bytes)" }',
    description: 'organize seções longas',
  },
  {
    kind: 'SUMMARY',
    schemaExample:
      '{ "kind": "SUMMARY", "text": "Resumo curto em texto puro (1..320 caracteres, máx. 512 bytes)" }',
    description: 'opcional (máx. 1 por proposta) para chamar atenção na listagem',
  },
  {
    kind: 'TEXT',
    schemaExample:
      '{ "kind": "TEXT", "label": "Rótulo (0..120 bytes)", "text": "Conteúdo (1..4000 bytes)" }',
    description: 'justificativa, contexto e detalhamento',
  },
  {
    kind: 'VALUE',
    schemaExample:
      '{ "kind": "VALUE", "label": "Rótulo (1..120 bytes)", "amount": 1450.5, "unit": "BRL (1..16 bytes)" }',
    description: 'orçamento, custos ou valores monetários (use decimais em `amount`)',
  },
  {
    kind: 'LINK',
    schemaExample: '{ "kind": "LINK", "label": "Rótulo (0..120 bytes)", "url": "https://..." }',
    description: 'links de apoio',
  },
  {
    kind: 'TABLE',
    schemaExample:
      '{ "kind": "TABLE", "label": "Rótulo (0..120 bytes)", "columns": ["Col 1", "Col 2"], "rows": [["A", "B"]] }',
    description: 'cronogramas, comparativos ou orçamentos tabulados (1..12 colunas, 1..200 linhas)',
  },
  {
    kind: 'ARTICLE',
    schemaExample:
      '{ "kind": "ARTICLE", "articleNum": 1, "label": "Art. 1", "text": "Regra (1..2000 bytes)" }',
    description: 'regras, cláusulas ou normas numeradas',
  },
  {
    kind: 'METRIC',
    schemaExample:
      '{ "kind": "METRIC", "label": "Rótulo (1..120 bytes)", "value": 0.0042, "uncertainty": 0.0005, "unit": "p (0..16 bytes)" }',
    description: 'indicadores quantitativos ou científicos (`uncertainty` opcional)',
  },
  {
    kind: 'CITATION',
    schemaExample:
      '{ "kind": "CITATION", "label": "Rótulo (0..120 bytes)", "relation": "CITES" | "EXTENDS" | "REPLICATES" | "REFUTES", "reference": "DOI / arXiv / Autor (Ano)", "targetDocIdHex": "opcional 64 hex", "url": "opcional https://..." }',
    description: 'fontes e referências verificáveis',
  },
];

export function buildSchemaPromptSection(): string {
  const fieldLines = PROPOSAL_SCHEMA_FIELD_DESCRIPTORS.map(
    (descriptor) =>
      `  - \`${descriptor.kind}\`: \`${descriptor.schemaExample}\` — ${descriptor.description}`,
  ).join('\n');

  return `## Como Conduzir Esta Conversa e Formato da Resposta

Responda sempre em **duas partes**, para que a pessoa possa discutir e ajustar a proposta com você antes de levá-la de volta ao Sintetize:

### Parte 1 — Análise e Conversa (para a pessoa)
- Comece apresentando uma leitura clara e humana do material: pontos de convergência, divergências ou trade-offs importantes, lacunas de informação e eventuais perguntas ou sugestões de melhoria.
- Convide a pessoa a conversar, questionar ou pedir ajustes.
- **Em todas as rodadas da conversa:** se a pessoa pedir mudanças, responda normalmente em texto claro e **sempre entregue ao final o bloco \`\`\`json ... \`\`\` atualizado** para que ela possa copiar sua resposta completa e colar no Sintetize quando estiver satisfeita.

### Parte 2 — Bloco Importável (Formato Obrigatório \`${PROPOSAL_EXCHANGE_FORMAT}\`)
Ao final da resposta, inclua **apenas 1 proposta** dentro de um único bloco \`\`\`json ... \`\`\` seguindo exatamente este contrato:

- \`format\`: sempre \`"${PROPOSAL_EXCHANGE_FORMAT}"\`
- \`title\`: string objetiva de 5 a 160 bytes UTF-8
- \`synthesisNote\`: (opcional) resumo curto de convergências e trade-offs atendidos (máx. ${MAX_SYNTHESIS_NOTE_CHARS} caracteres)
- \`fields\`: lista não vazia (até ${MAX_IMPORT_FIELDS} blocos) usando apenas os tipos abaixo:
${fieldLines}
- **Não** invente campos \`MEDIA\`. Preserve números, prazos e valores exatos presentes nos dados.

Exemplo do bloco ao final da sua resposta:

\`\`\`json
{
  "format": "${PROPOSAL_EXCHANGE_FORMAT}",
  "title": "Título conciso da proposta",
  "synthesisNote": "Integra os pontos de maior apoio preservando teto financeiro.",
  "fields": [
    { "kind": "SUBTITLE", "label": "Objetivo" },
    { "kind": "TEXT", "label": "Descrição", "text": "Texto claro da solução proposta." },
    { "kind": "VALUE", "label": "Orçamento Máximo", "amount": 1500, "unit": "BRL" }
  ]
}
\`\`\``;
}

function formatDeadline(deadlineUnixSeconds: number | null): string {
  if (deadlineUnixSeconds === null) {
    return 'Sem prazo fixado';
  }
  return new Date(deadlineUnixSeconds * 1000).toISOString();
}

export const DEFAULT_AI_INSTRUCTIONS_MD = [
  'Você é o **Secretário Neutro de Mediação** do Sintetize.',
  '',
  'Sua tarefa é analisar o assunto e o material abaixo, conversar com a pessoa sobre onde há convergência real e quais são os trade-offs objetivos, e ajudá-la a compor e refinar **1 única proposta de síntese equilibrada** que maximize consenso sem inventar números nem tomar partido.',
  '',
  '- Apresente uma leitura clara e humana do material: convergências, divergências, trade-offs e lacunas.',
  '- Convide a pessoa a conversar, questionar ou pedir ajustes antes de finalizar.',
].join('\n');

function buildUserInstructionsSection(
  customUserPromptMd: string | undefined,
  fallbackLines: readonly string[],
): string[] {
  const trimmed = customUserPromptMd?.trim();
  if (trimmed) {
    return [trimmed, ''];
  }
  return [...fallbackLines, ''];
}

/**
 * Gera um documento Markdown completo para o usuário anexar em qualquer IA externa
 * com o papel de Secretário Neutro e gerar 1 única proposta de síntese.
 */
export function buildSubjectSynthesisExportMarkdown(params: {
  readonly communityTitle?: string | undefined;
  readonly categoryTitle?: string | undefined;
  readonly subject: SubjectSummaryView;
  readonly proposals: readonly ProposalSummaryView[];
  readonly workshop?: SubjectWorkshopView | null | undefined;
  readonly includeWorkshop?: boolean | undefined;
  readonly customUserPromptMd?: string | undefined;
}): string {
  const {
    communityTitle,
    categoryTitle,
    subject,
    proposals,
    workshop,
    includeWorkshop = true,
    customUserPromptMd,
  } = params;

  const activeProposals = proposals
    .filter((p) => p.duplicateOfDocIdHex === null && p.supersededByDocIdHex === null)
    .slice()
    .sort((a, b) => b.pickCount - a.pickCount || a.timestampMs - b.timestampMs);

  const lines: string[] = [
    '# Solicitação de Síntese Neutra — Sintetize',
    '',
    ...buildUserInstructionsSection(customUserPromptMd, [
      'Você é o **Secretário Neutro de Mediação** do Sintetize.',
      'Sua tarefa é analisar o assunto e as propostas abaixo, conversar com a pessoa sobre onde há convergência real e quais são os trade-offs objetivos, e ajudá-la a compor e refinar **1 única proposta de síntese equilibrada** que maximize consenso sem inventar números nem tomar partido.',
    ]),
    buildSchemaPromptSection(),
    '',
    '---',
    '',
    '## Contexto do Assunto',
    '',
    ...(communityTitle ? [`- **Comunidade:** ${communityTitle}`] : []),
    ...(categoryTitle ? [`- **Categoria:** ${categoryTitle}`] : []),
    `- **Assunto:** ${subject.title}`,
    `- **Escopo:** \`${subject.scope}\``,
    `- **Modo de deliberação:** ${subject.deliberationMode === 'OPEN' ? 'Consulta aberta' : `Quórum (${subject.quorumPct ?? 0}% · mínimo ${subject.requiredVotes} apoios)`}`,
    `- **Prazo:** ${formatDeadline(subject.deadlineUnixSeconds)}`,
    '',
    ...(subject.body.trim() ? ['### Descrição do Problema', '', subject.body.trim(), ''] : []),
    '---',
    '',
    `## Propostas Ativas (${activeProposals.length})`,
    '',
  ];

  if (activeProposals.length === 0) {
    lines.push('_Nenhuma proposta oficial publicada ainda neste assunto._', '');
  } else {
    for (let i = 0; i < activeProposals.length; i += 1) {
      const p = activeProposals[i]!;
      const authorLabel = p.authorName?.trim() || p.authorPubHex.slice(0, 10);
      lines.push(`### Proposta #${i + 1}: ${p.title}`);
      lines.push(
        `- **ID:** \`${p.docIdHex.slice(0, 12)}\` · **Autor:** ${authorLabel} · **Apoios (Picks):** ${p.pickCount} · **Status:** ${p.status}`,
      );
      if (p.parentHashHex) {
        lines.push(`- **Derivada de:** \`${p.parentHashHex.slice(0, 12)}\``);
      }
      if (p.deadlineUnixSeconds !== null) {
        lines.push(`- **Prazo da proposta:** ${formatDeadline(p.deadlineUnixSeconds)}`);
      }
      lines.push('');
      if (p.fields.length > 0) {
        for (const field of p.fields) {
          lines.push(formatFieldAsMarkdown(field), '');
        }
      } else if (p.body.trim()) {
        lines.push(p.body.trim(), '');
      }
    }
  }

  if (
    includeWorkshop &&
    workshop &&
    (workshop.messages.length > 0 || workshop.activeDrafts.length > 0)
  ) {
    lines.push('---', '', '## Oficina de Conversa e Rascunhos', '');

    if (workshop.activeDrafts.length > 0) {
      lines.push(`### Rascunhos Compartilhados (${workshop.activeDrafts.length})`, '');
      for (const draft of workshop.activeDrafts) {
        const draftAuthor = draft.authorName?.trim() || draft.authorPubHex.slice(0, 10);
        lines.push(`#### Rascunho: ${draft.title || 'Sem título'} (por ${draftAuthor})`, '');
        if (draft.fields.length > 0) {
          for (const field of draft.fields) {
            lines.push(formatFieldAsMarkdown(field), '');
          }
        } else if (draft.body.trim()) {
          lines.push(draft.body.trim(), '');
        }
      }
    }

    if (workshop.messages.length > 0) {
      lines.push(`### Mensagens do Chat (${workshop.messages.length})`, '');
      for (const msg of workshop.messages) {
        const msgAuthor = msg.authorName?.trim() || msg.authorPubHex.slice(0, 10);
        lines.push(`- **${msgAuthor}:** ${msg.body.replace(/\s+/g, ' ').trim()}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

/**
 * Gera um documento Markdown focado na conversa do chat (Oficina) do assunto
 * para o usuário transformar o debate em 1 única proposta estruturada usando sua IA.
 */
export function buildChatSynthesisExportMarkdown(params: {
  readonly communityTitle?: string | undefined;
  readonly categoryTitle?: string | undefined;
  readonly subject: SubjectSummaryView;
  readonly workshop: SubjectWorkshopView | null;
  readonly customUserPromptMd?: string | undefined;
}): string {
  const { communityTitle, categoryTitle, subject, workshop, customUserPromptMd } = params;
  const messages = workshop?.messages ?? [];
  const activeDrafts = workshop?.activeDrafts ?? [];

  const lines: string[] = [
    '# Síntese de Conversa do Chat — Sintetize',
    '',
    ...buildUserInstructionsSection(customUserPromptMd, [
      'Você é o **Secretário Neutro de Mediação** do Sintetize.',
      'Sua tarefa é ler a conversa abaixo, filtrar ruídos emocionais e mensagens paralelas, conversar com a pessoa sobre os pontos levantados (fatos, números, restrições e ideias em comum) e ajudá-la a transformar tudo em **1 única proposta clara e objetiva**.',
    ]),
    buildSchemaPromptSection(),
    '',
    '---',
    '',
    '## Contexto do Assunto',
    '',
    ...(communityTitle ? [`- **Comunidade:** ${communityTitle}`] : []),
    ...(categoryTitle ? [`- **Categoria:** ${categoryTitle}`] : []),
    `- **Assunto:** ${subject.title}`,
    `- **Modo de deliberação:** ${subject.deliberationMode === 'OPEN' ? 'Consulta aberta' : `Quórum (${subject.quorumPct ?? 0}% · mínimo ${subject.requiredVotes} apoios)`}`,
    `- **Prazo:** ${formatDeadline(subject.deadlineUnixSeconds)}`,
    '',
    ...(subject.body.trim() ? ['### Descrição do Problema', '', subject.body.trim(), ''] : []),
    '---',
    '',
    `## Conversa do Chat (${messages.length} mensagens)`,
    '',
  ];

  if (messages.length === 0) {
    lines.push('_Nenhuma mensagem registrada ainda._', '');
  } else {
    for (const msg of messages) {
      const msgAuthor = msg.authorName?.trim() || msg.authorPubHex.slice(0, 10);
      lines.push(`- **${msgAuthor}:** ${msg.body.replace(/\s+/g, ' ').trim()}`);
    }
    lines.push('');
  }

  if (activeDrafts.length > 0) {
    lines.push('---', '', `## Rascunhos Relacionados (${activeDrafts.length})`, '');
    for (const draft of activeDrafts) {
      const draftAuthor = draft.authorName?.trim() || draft.authorPubHex.slice(0, 10);
      lines.push(`### Rascunho: ${draft.title || 'Sem título'} (por ${draftAuthor})`, '');
      if (draft.fields.length > 0) {
        for (const field of draft.fields) {
          lines.push(formatFieldAsMarkdown(field), '');
        }
      } else if (draft.body.trim()) {
        lines.push(draft.body.trim(), '');
      }
    }
  }

  return lines.join('\n');
}

/**
 * Gera um documento Markdown enxuto a partir do editor de proposta para o usuário
 * redigir, estruturar ou refinar 1 proposta usando qualquer IA externa.
 */
export function buildProposalDraftExportMarkdown(params: {
  readonly subject: SubjectSummaryView;
  readonly currentTitle: string;
  readonly currentFields: readonly ProposalFieldView[];
  readonly baseProposal?: ProposalSummaryView | null | undefined;
  readonly templateTitle?: string | null | undefined;
  readonly customUserPromptMd?: string | undefined;
}): string {
  const { subject, currentTitle, currentFields, baseProposal, templateTitle, customUserPromptMd } =
    params;

  const lines: string[] = [
    '# Assistente de Redação de Proposta — Sintetize',
    '',
    ...buildUserInstructionsSection(customUserPromptMd, [
      'Ajude-me a discutir, redigir e aprimorar **1 proposta clara, estruturada e objetiva** para o assunto abaixo, conversando comigo sobre melhorias antes e durante o refinamento.',
    ]),
    buildSchemaPromptSection(),
    '',
    '---',
    '',
    '## Contexto do Assunto',
    '',
    `- **Assunto:** ${subject.title}`,
    `- **Modo:** ${subject.deliberationMode === 'OPEN' ? 'Consulta aberta' : `Quórum (${subject.quorumPct ?? 0}%)`}`,
    `- **Prazo:** ${formatDeadline(subject.deadlineUnixSeconds)}`,
    ...(templateTitle ? [`- **Modelo aplicado:** ${templateTitle}`] : []),
    ...(baseProposal
      ? [
          `- **Ramificação da proposta:** ${baseProposal.title} (\`${baseProposal.docIdHex.slice(0, 12)}\`)`,
        ]
      : []),
    '',
    ...(subject.body.trim() ? ['### Descrição do Assunto', '', subject.body.trim(), ''] : []),
    '---',
    '',
    '## Rascunho Atual do Editor',
    '',
    `- **Título atual:** ${currentTitle.trim() || '(ainda em branco)'}`,
    '',
  ];

  if (currentFields.length > 0) {
    for (const field of currentFields) {
      lines.push(formatFieldAsMarkdown(field), '');
    }
  } else {
    lines.push('_Sem campos preenchidos ainda._', '');
  }

  return lines.join('\n');
}

function extractJsonCandidates(rawText: string): readonly string[] {
  const candidates: string[] = [];

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null = fenceRegex.exec(rawText);
  while (match !== null) {
    const inner = match[1]?.trim() ?? '';
    if (inner) {
      candidates.push(inner);
    }
    match = fenceRegex.exec(rawText);
  }

  const trimmed = rawText.trim();
  if (trimmed) {
    candidates.push(trimmed);
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  return candidates;
}

function tryParseJsonObject(rawText: string): Record<string, unknown> | null {
  for (const candidate of extractJsonCandidates(rawText)) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (isPlainRecord(parsed)) {
        return parsed;
      }
    } catch {
      // tenta próximo candidato
    }
  }
  return null;
}

function validateHttpUrl(rawUrl: string): boolean {
  const clean = rawUrl.trim();
  const len = byteLength(clean);
  if (len < MIN_LINK_URL_BYTES || len > MAX_LINK_URL_BYTES) {
    return false;
  }
  if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
    return false;
  }
  try {
    const url = new URL(clean);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Faz parsing e validação estrita na borda de uma proposta JSON exportada/gerada por IA.
 * Respeita o teto de 100 KB (`WIRE_CONSTANTS.MAX_PACKET_SIZE`) e os limites TLV de `@sintetizing/wire`.
 */
export function parseImportedProposalFromText(rawText: string): ProposalImportResult {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, errors: ['Cole a resposta da IA ou selecione um arquivo válido.'] };
  }

  if (byteLength(rawText) > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      errors: [
        `O conteúdo excede o limite máximo permitido de ${MAX_IMPORT_BYTES} bytes (100 KB).`,
      ],
    };
  }

  const root = tryParseJsonObject(rawText);
  if (!root) {
    return {
      ok: false,
      errors: [
        'Não foi possível encontrar um objeto JSON válido na resposta. Garanta que a IA devolveu o bloco ```json ... ```.',
      ],
    };
  }

  const errors: string[] = [];

  if (root.format !== undefined && root.format !== PROPOSAL_EXCHANGE_FORMAT) {
    errors.push(
      `Campo "format" inválido: esperado "${PROPOSAL_EXCHANGE_FORMAT}", recebido "${String(root.format)}".`,
    );
  }

  let title = '';
  if (typeof root.title !== 'string') {
    errors.push('Campo "title" é obrigatório e deve ser texto.');
  } else {
    title = root.title.trim();
    const titleBytes = byteLength(title);
    if (titleBytes < MIN_TITLE_BYTES || titleBytes > MAX_TITLE_BYTES) {
      errors.push(
        `Título inválido: ${titleBytes} bytes UTF-8 fora do intervalo [${MIN_TITLE_BYTES}..${MAX_TITLE_BYTES}].`,
      );
    }
  }

  let synthesisNote: string | null = null;
  if (root.synthesisNote !== undefined && root.synthesisNote !== null) {
    if (typeof root.synthesisNote !== 'string') {
      errors.push('Campo "synthesisNote" deve ser texto.');
    } else {
      const cleanNote = root.synthesisNote.trim();
      if (cleanNote.length > 0) {
        synthesisNote =
          cleanNote.length > MAX_SYNTHESIS_NOTE_CHARS
            ? `${cleanNote.slice(0, MAX_SYNTHESIS_NOTE_CHARS - 1)}…`
            : cleanNote;
      }
    }
  }

  const parsedFields: ProposalFieldView[] = [];
  if (!Array.isArray(root.fields) || root.fields.length === 0) {
    errors.push('Campo "fields" deve ser uma lista não vazia com pelo menos 1 bloco.');
  } else if (root.fields.length > MAX_IMPORT_FIELDS) {
    errors.push(`Número máximo de blocos excedido (${root.fields.length} > ${MAX_IMPORT_FIELDS}).`);
  } else {
    for (let i = 0; i < root.fields.length; i += 1) {
      const item: unknown = root.fields[i];
      const idxLabel = `Campo #${i + 1}`;
      if (!isPlainRecord(item)) {
        errors.push(`${idxLabel}: deve ser um objeto.`);
        continue;
      }

      const kind = item.kind;
      const fieldId = `imp_${i + 1}`;

      if (kind === 'SUBTITLE') {
        const label = typeof item.label === 'string' ? item.label.trim() : '';
        const labelBytes = byteLength(label);
        if (labelBytes < 1 || labelBytes > MAX_SUBTITLE_LABEL_BYTES) {
          errors.push(
            `${idxLabel} (SUBTITLE): "label" deve ter entre 1 e ${MAX_SUBTITLE_LABEL_BYTES} bytes.`,
          );
          continue;
        }
        parsedFields.push({ kind: 'SUBTITLE', fieldId, label });
      } else if (kind === 'TEXT') {
        const label = typeof item.label === 'string' ? item.label.trim() : 'Descrição';
        if (byteLength(label) > MAX_FIELD_LABEL_BYTES) {
          errors.push(`${idxLabel} (TEXT): "label" excede ${MAX_FIELD_LABEL_BYTES} bytes.`);
          continue;
        }
        const text = typeof item.text === 'string' ? item.text.trim() : '';
        const textBytes = byteLength(text);
        if (textBytes < 1 || textBytes > MAX_FIELD_TEXT_BYTES) {
          errors.push(
            `${idxLabel} (TEXT): "text" deve ter entre 1 e ${MAX_FIELD_TEXT_BYTES} bytes.`,
          );
          continue;
        }
        parsedFields.push({ kind: 'TEXT', fieldId, label, text });
      } else if (kind === 'SUMMARY') {
        const text = typeof item.text === 'string' ? item.text.trim() : '';
        const textBytes = byteLength(text);
        if (textBytes < 1 || textBytes > MAX_FIELD_SUMMARY_BYTES) {
          errors.push(
            `${idxLabel} (SUMMARY): "text" deve ter entre 1 e ${MAX_FIELD_SUMMARY_BYTES} bytes.`,
          );
          continue;
        }
        parsedFields.push({ kind: 'SUMMARY', fieldId, label: '', text });
      } else if (kind === 'VALUE') {
        const label = typeof item.label === 'string' ? item.label.trim() : '';
        const labelBytes = byteLength(label);
        if (labelBytes < 1 || labelBytes > MAX_FIELD_LABEL_BYTES) {
          errors.push(
            `${idxLabel} (VALUE): "label" deve ter entre 1 e ${MAX_FIELD_LABEL_BYTES} bytes.`,
          );
          continue;
        }
        const unit = typeof item.unit === 'string' ? item.unit.trim() : '';
        const unitBytes = byteLength(unit);
        if (unitBytes < 1 || unitBytes > MAX_VALUE_UNIT_BYTES) {
          errors.push(
            `${idxLabel} (VALUE): "unit" deve ter entre 1 e ${MAX_VALUE_UNIT_BYTES} bytes.`,
          );
          continue;
        }
        let amountCents: number | null = null;
        if (typeof item.amount === 'number' && Number.isFinite(item.amount)) {
          amountCents = Math.round(item.amount * 100);
        } else if (typeof item.amountCents === 'number' && Number.isSafeInteger(item.amountCents)) {
          amountCents = item.amountCents;
        }
        if (amountCents === null || !Number.isSafeInteger(amountCents)) {
          errors.push(`${idxLabel} (VALUE): informe um número válido em "amount".`);
          continue;
        }
        parsedFields.push({ kind: 'VALUE', fieldId, label, amountCents, unit });
      } else if (kind === 'LINK') {
        const label = typeof item.label === 'string' ? item.label.trim() : 'Link';
        if (byteLength(label) > MAX_FIELD_LABEL_BYTES) {
          errors.push(`${idxLabel} (LINK): "label" excede ${MAX_FIELD_LABEL_BYTES} bytes.`);
          continue;
        }
        const url = typeof item.url === 'string' ? item.url.trim() : '';
        if (!validateHttpUrl(url)) {
          errors.push(
            `${idxLabel} (LINK): "url" deve iniciar com http:// ou https:// e ser válida.`,
          );
          continue;
        }
        parsedFields.push({ kind: 'LINK', fieldId, label, url });
      } else if (kind === 'TABLE') {
        const label = typeof item.label === 'string' ? item.label.trim() : 'Tabela';
        if (byteLength(label) > MAX_FIELD_LABEL_BYTES) {
          errors.push(`${idxLabel} (TABLE): "label" excede ${MAX_FIELD_LABEL_BYTES} bytes.`);
          continue;
        }
        if (
          !Array.isArray(item.columns) ||
          item.columns.length < 1 ||
          item.columns.length > MAX_TABLE_COLS
        ) {
          errors.push(
            `${idxLabel} (TABLE): "columns" deve ter entre 1 e ${MAX_TABLE_COLS} colunas.`,
          );
          continue;
        }
        const columns: string[] = [];
        let tableError = false;
        let totalCellBytes = 0;
        for (const col of item.columns) {
          if (typeof col !== 'string' || !col.trim()) {
            errors.push(`${idxLabel} (TABLE): toda coluna deve ser texto não vazio.`);
            tableError = true;
            break;
          }
          const cleanCol = col.trim();
          const colBytes = byteLength(cleanCol);
          if (colBytes > MAX_TABLE_CELL_BYTES) {
            errors.push(
              `${idxLabel} (TABLE): nome de coluna excede ${MAX_TABLE_CELL_BYTES} bytes.`,
            );
            tableError = true;
            break;
          }
          totalCellBytes += 2 + colBytes;
          columns.push(cleanCol);
        }
        if (tableError) {
          continue;
        }
        if (
          !Array.isArray(item.rows) ||
          item.rows.length < 1 ||
          item.rows.length > MAX_TABLE_ROWS
        ) {
          errors.push(`${idxLabel} (TABLE): "rows" deve ter entre 1 e ${MAX_TABLE_ROWS} linhas.`);
          continue;
        }
        const rows: string[][] = [];
        for (let r = 0; r < item.rows.length; r += 1) {
          const rawRow: unknown = item.rows[r];
          if (!Array.isArray(rawRow) || rawRow.length !== columns.length) {
            errors.push(
              `${idxLabel} (TABLE): linha ${r + 1} deve ter exatamente ${columns.length} células.`,
            );
            tableError = true;
            break;
          }
          const row: string[] = [];
          for (const cell of rawRow) {
            if (typeof cell !== 'string') {
              errors.push(`${idxLabel} (TABLE): células da linha ${r + 1} devem ser texto.`);
              tableError = true;
              break;
            }
            const cleanCell = cell.trim();
            const cellBytes = byteLength(cleanCell);
            if (cellBytes > MAX_TABLE_CELL_BYTES) {
              errors.push(
                `${idxLabel} (TABLE): célula da linha ${r + 1} excede ${MAX_TABLE_CELL_BYTES} bytes.`,
              );
              tableError = true;
              break;
            }
            totalCellBytes += 2 + cellBytes;
            row.push(cleanCell);
          }
          if (tableError) {
            break;
          }
          rows.push(row);
        }
        if (tableError) {
          continue;
        }
        const estimatedBlockBytes =
          2 + byteLength(fieldId) + byteLength(label) + 3 + totalCellBytes;
        if (estimatedBlockBytes > MAX_TABLE_BLOCK_BYTES) {
          errors.push(
            `${idxLabel} (TABLE): tabela excede o limite de ${MAX_TABLE_BLOCK_BYTES} bytes.`,
          );
          continue;
        }
        parsedFields.push({ kind: 'TABLE', fieldId, label, columns, rows });
      } else if (kind === 'ARTICLE') {
        const articleNum = item.articleNum;
        if (
          typeof articleNum !== 'number' ||
          !Number.isInteger(articleNum) ||
          articleNum < 1 ||
          articleNum > 65535
        ) {
          errors.push(`${idxLabel} (ARTICLE): "articleNum" deve ser inteiro entre 1 e 65535.`);
          continue;
        }
        const label =
          typeof item.label === 'string' && item.label.trim()
            ? item.label.trim()
            : `Art. ${articleNum}`;
        if (byteLength(label) > MAX_FIELD_LABEL_BYTES) {
          errors.push(`${idxLabel} (ARTICLE): "label" excede ${MAX_FIELD_LABEL_BYTES} bytes.`);
          continue;
        }
        const text = typeof item.text === 'string' ? item.text.trim() : '';
        const textBytes = byteLength(text);
        if (textBytes < 1 || textBytes > MAX_ARTICLE_TEXT_BYTES) {
          errors.push(
            `${idxLabel} (ARTICLE): "text" deve ter entre 1 e ${MAX_ARTICLE_TEXT_BYTES} bytes.`,
          );
          continue;
        }
        parsedFields.push({ kind: 'ARTICLE', fieldId, label, articleNum, text });
      } else if (kind === 'METRIC') {
        const label = typeof item.label === 'string' ? item.label.trim() : '';
        const labelBytes = byteLength(label);
        if (labelBytes < 1 || labelBytes > MAX_FIELD_LABEL_BYTES) {
          errors.push(
            `${idxLabel} (METRIC): "label" deve ter entre 1 e ${MAX_FIELD_LABEL_BYTES} bytes.`,
          );
          continue;
        }
        const unit = typeof item.unit === 'string' ? item.unit.trim() : '';
        if (byteLength(unit) > MAX_VALUE_UNIT_BYTES) {
          errors.push(`${idxLabel} (METRIC): "unit" excede ${MAX_VALUE_UNIT_BYTES} bytes.`);
          continue;
        }
        if (typeof item.value !== 'number' || !Number.isFinite(item.value)) {
          errors.push(`${idxLabel} (METRIC): informe um número finito em "value".`);
          continue;
        }
        let uncertainty: number | undefined;
        if (item.uncertainty !== undefined && item.uncertainty !== null) {
          if (
            typeof item.uncertainty !== 'number' ||
            !Number.isFinite(item.uncertainty) ||
            item.uncertainty < 0
          ) {
            errors.push(`${idxLabel} (METRIC): "uncertainty" deve ser número >= 0.`);
            continue;
          }
          uncertainty = item.uncertainty;
        }
        parsedFields.push({
          kind: 'METRIC',
          fieldId,
          label,
          value: item.value,
          ...(uncertainty !== undefined ? { uncertainty } : {}),
          unit,
        });
      } else if (kind === 'CITATION') {
        const label = typeof item.label === 'string' ? item.label.trim() : 'Referência';
        if (byteLength(label) > MAX_FIELD_LABEL_BYTES) {
          errors.push(`${idxLabel} (CITATION): "label" excede ${MAX_FIELD_LABEL_BYTES} bytes.`);
          continue;
        }
        const rawRel =
          typeof item.relation === 'string' ? item.relation.trim().toUpperCase() : 'CITES';
        const relMap: Readonly<Record<string, CitationRelationValue>> = {
          CITES: CitationRelation.CITES,
          EXTENDS: CitationRelation.EXTENDS,
          REPLICATES: CitationRelation.REPLICATES,
          REFUTES: CitationRelation.REFUTES,
        };
        const relation = relMap[rawRel] ?? CitationRelation.CITES;
        const reference = typeof item.reference === 'string' ? item.reference.trim() : '';
        if (byteLength(reference) > MAX_CITATION_REF_BYTES) {
          errors.push(
            `${idxLabel} (CITATION): "reference" excede ${MAX_CITATION_REF_BYTES} bytes.`,
          );
          continue;
        }
        const rawTarget =
          typeof item.targetDocIdHex === 'string' ? item.targetDocIdHex.trim().toLowerCase() : '';
        if (rawTarget.length > 0 && !/^[0-9a-f]{64}$/.test(rawTarget)) {
          errors.push(`${idxLabel} (CITATION): "targetDocIdHex" deve ter 64 hex chars.`);
          continue;
        }
        const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
        if (rawUrl.length > 0 && !validateHttpUrl(rawUrl)) {
          errors.push(`${idxLabel} (CITATION): "url" inválida.`);
          continue;
        }
        if (!rawTarget && !reference && !rawUrl) {
          errors.push(`${idxLabel} (CITATION): informe "reference", "targetDocIdHex" ou "url".`);
          continue;
        }
        parsedFields.push({
          kind: 'CITATION',
          fieldId,
          label,
          relation,
          ...(rawTarget ? { targetDocIdHex: rawTarget } : {}),
          reference,
          ...(rawUrl ? { url: rawUrl } : {}),
        });
      } else if (kind === 'MEDIA') {
        errors.push(
          `${idxLabel} (MEDIA): anexos de mídia não podem ser importados via JSON de IA; anexe arquivos manualmente no editor.`,
        );
      } else {
        errors.push(`${idxLabel}: tipo "${String(kind)}" não suportado.`);
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    proposal: {
      title,
      fields: parsedFields,
      synthesisNote,
    },
  };
}
