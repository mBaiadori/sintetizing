import type { ProposalFieldView, ProposalTemplateSummaryView } from '@sintetizing/domain';
import type { DraftFieldInput } from '@sintetizing/storage';

/** Gera identificador único para um rascunho local de proposta. */
export function generateLocalDraftId(subjectScope: string): string {
  const randomBytes = crypto.getRandomValues(new Uint8Array(6));
  const suffix = Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `local:${subjectScope}:${Date.now().toString(36)}-${suffix}`;
}

/** Clona blocos de rascunho/proposta preservando imutabilidade entre estado e IndexedDB. */
export function cloneDraftFields(
  fields: readonly (ProposalFieldView | DraftFieldInput)[],
): ProposalFieldView[] {
  return fields.map((field) =>
    field.kind === 'TABLE'
      ? {
          ...field,
          columns: [...field.columns],
          rows: field.rows.map((row) => [...row]),
        }
      : { ...field },
  );
}

/** Verifica se o compositor possui algum conteúdo preenchido que justifique salvar rascunho. */
export function hasDraftContent(input: {
  readonly title: string;
  readonly fields: readonly ProposalFieldView[];
  readonly appliedTemplate: ProposalTemplateSummaryView | null;
  readonly deadlineInput: string;
  readonly defaultDeadlineInput: string;
}): boolean {
  if (input.title.trim().length > 0) {
    return true;
  }
  if (input.appliedTemplate !== null) {
    return true;
  }
  if (input.deadlineInput !== input.defaultDeadlineInput) {
    return true;
  }
  return input.fields.some((field) => {
    switch (field.kind) {
      case 'SUBTITLE':
        return field.label.trim().length > 0;
      case 'TEXT':
      case 'SUMMARY':
      case 'ARTICLE':
        return field.text.trim().length > 0;
      case 'VALUE':
        return field.amountCents > 0 || field.label.trim().length > 0;
      case 'LINK':
        return field.url.trim().length > 0 || field.label.trim().length > 0;
      case 'MEDIA':
        return field.sha256.trim().length > 0 || field.label.trim().length > 0;
      case 'TABLE':
        return (
          field.label.trim().length > 0 ||
          field.rows.some((row) => row.some((cell) => cell.trim().length > 0))
        );
      case 'METRIC':
        return field.label.trim().length > 0 || field.value !== 0;
      case 'CITATION':
        return (
          field.reference.trim().length > 0 ||
          (field.targetDocIdHex?.trim().length ?? 0) > 0 ||
          (field.url?.trim().length ?? 0) > 0
        );
    }
  });
}

/** Formata data de atualização do rascunho de forma curta para listas minimalistas. */
export function formatDraftUpdatedAt(updatedAtMs: number): string {
  const date = new Date(updatedAtMs);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) {
    return `hoje, ${time}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) {
    return `ontem, ${time}`;
  }

  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
