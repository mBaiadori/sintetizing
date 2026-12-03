import { PickEventRecord, VerifiedEnvelope } from './projection-helpers.js';
import type { EpochCurationView, InvestmentView, ProposalSummaryView, SnapshotCurationItemView, SubjectSummaryView } from './types.js';
export interface SnapshotCurationComputation {
    readonly keptIdsSorted: readonly string[];
    readonly prunedIdsSorted: readonly string[];
    readonly keptMerkleRootHex: string;
    readonly prunedMerkleRootHex: string;
    readonly keptItems: readonly SnapshotCurationItemView[];
    readonly prunedItems: readonly SnapshotCurationItemView[];
}
/**
 * Classifica de forma pura, determinística e conservadora os documentos até o corte:
 * regras (.cmnt), membros, snapshots, decisões aprovadas, itens abertos, itens com apoio,
 * ancestrais DAG (`PARENT_HASH`) e votos finais são SEMPRE mantidos em `KEPT_MERKLE_ROOT`.
 * Apenas ruído expirado sem apoio e trocas intermediárias de voto em pautas já encerradas
 * entram em `PRUNED_MERKLE_ROOT`.
 */
export declare function computeDeterministicCuration(params: {
    readonly envelopes: readonly VerifiedEnvelope[];
    readonly genesisTimestampMs: number;
    readonly epochDays: number;
    readonly subjects: readonly SubjectSummaryView[];
    readonly proposals: readonly ProposalSummaryView[];
    readonly investments: readonly InvestmentView[];
    readonly subjectPicksRaw: readonly PickEventRecord[];
    readonly communityPicksRaw: readonly PickEventRecord[];
    readonly validInvestmentPickIds: ReadonlySet<string>;
    readonly cutoffTimestampMs?: number | undefined;
}): SnapshotCurationComputation;
/**
 * Constrói o panorama completo de Época & Curadoria de Snapshot para a comunidade.
 */
export declare function buildEpochCurationView(params: {
    readonly envelopes: readonly VerifiedEnvelope[];
    readonly genesisTimestampMs: number;
    readonly epochDays: number;
    readonly graceDays: number;
    readonly maxSubjectsPerEpoch: number;
    readonly maxProposalsPerEpoch: number;
    readonly maxInvtPerEpoch: number;
    readonly myPubHex?: string | undefined;
    readonly lastSealedEpochIndex: number | null;
    readonly nowMs: number;
    readonly subjects: readonly SubjectSummaryView[];
    readonly proposals: readonly ProposalSummaryView[];
    readonly investments: readonly InvestmentView[];
    readonly subjectPicksRaw: readonly PickEventRecord[];
    readonly communityPicksRaw: readonly PickEventRecord[];
    readonly validInvestmentPickIds: ReadonlySet<string>;
}): EpochCurationView;
//# sourceMappingURL=epoch-curation.d.ts.map