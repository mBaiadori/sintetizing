import type { ProposalSummaryView } from '@sintetizing/domain';
import type { DocUniverse } from '@sintetizing/wire';

export const GENERAL_CATEGORY_ID = '__general__';

export function shortHex(hex: string): string {
  return hex.length > 14 ? `${hex.slice(0, 8)}...${hex.slice(-4)}` : hex;
}

export function getInitials(label: string | null | undefined, fallback = 'SZ'): string {
  if (!label) {
    return fallback;
  }
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return fallback;
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

export function formatDateMs(ms: number | null): string {
  if (!ms) {
    return 'sem data';
  }
  return new Date(ms).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function universeChipClass(universe: DocUniverse): string {
  switch (universe) {
    case 'cmnt':
      return 'chip chip--cmnt';
    case 'memb':
      return 'chip chip--memb';
    case 'stze':
      return 'chip chip--stze';
    case 'snap':
      return 'chip chip--snap';
    case 'chat':
      return 'chip chip--cmnt';
    case 'invt':
      return 'chip chip--stze';
  }
}

export interface HeatInfo {
  readonly quorumProgressPct: number;
  readonly quorumReached: boolean;
}

export function computeHeatInfo(pickCount: number, requiredVotes: number): HeatInfo {
  const quorumProgressPct =
    requiredVotes > 0 ? Math.min(100, Math.round((pickCount / requiredVotes) * 100)) : 0;
  return {
    quorumProgressPct,
    quorumReached: requiredVotes > 0 && pickCount >= requiredVotes,
  };
}

export function formatValueAmount(amountCents: number, unit: string): string {
  const amount = amountCents / 100;
  const formatted = amount.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${formatted} ${unit}`;
}

export function formatDeadlineShort(deadlineUnixSeconds: number): string {
  return formatDateMs(deadlineUnixSeconds * 1000);
}

export interface PickLockNotice {
  readonly tone: 'warning' | 'info';
  readonly title: string;
  readonly description: string;
}

/**
 * Explica por que uma proposta não aceita novo pick (prazo encerrado ou pick já registrado).
 */
export function getPickLockNotice(
  proposal: Pick<
    ProposalSummaryView,
    'isVotingOpen' | 'deadlineUnixSeconds' | 'status' | 'quorumPct'
  >,
  isMyPick: boolean,
): PickLockNotice | null {
  if (!proposal.isVotingOpen) {
    const deadlineLabel =
      proposal.deadlineUnixSeconds !== null
        ? formatDeadlineShort(proposal.deadlineUnixSeconds)
        : null;
    const statusLabel =
      proposal.status === 'APPROVED'
        ? 'Aprovada no encerramento'
        : proposal.quorumPct === null
          ? 'Encerrada sem votos vencedores'
          : 'Expirada sem atingir o quórum';
    const baseDesc = deadlineLabel
      ? `Prazo encerrado em ${deadlineLabel} (${statusLabel}). Novas manifestações de apoio ficam bloqueadas após o término do prazo.`
      : `Esta proposta já foi encerrada (${statusLabel}) e não aceita novos picks.`;
    return {
      tone: 'warning',
      title: 'Votação encerrada',
      description: isMyPick
        ? `${baseDesc} Você apoiou esta proposta antes do encerramento.`
        : baseDesc,
    };
  }

  if (isMyPick) {
    return {
      tone: 'info',
      title: 'Você já deu pick nesta proposta',
      description:
        'Cada membro mantém 1 pick ativo por assunto. Para trocar seu apoio, dê pick em outra proposta aberta deste assunto.',
    };
  }

  return null;
}

/**
 * Defesa em profundidade na camada de renderização: garante que links externos
 * utilizem exclusivamente esquemas `http:` ou `https:` válidos.
 */
export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw) {
    return false;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}
