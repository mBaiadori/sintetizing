import { ConfigTimelineEntry, MutableMemberState, VerifiedEnvelope } from './projection-helpers.js';
import type { CommunityConfigVersion, InvestmentLedgerView, InvestmentPickActionKind } from './types.js';
export interface InvestmentPickRecord {
    readonly docIdHex: string;
    readonly scope: string;
    readonly authorPubHex: string;
    readonly authorName: string | null;
    readonly targetHex: string;
    readonly action: InvestmentPickActionKind;
    readonly seq: number;
    readonly timestampMs: number;
}
/**
 * Coleta registros crus de INVESTMENT_PICK válidos em estrutura dentro da comunidade.
 */
export declare function collectInvestmentPickRecords(communityId: string, verified: readonly VerifiedEnvelope[], membersMap: ReadonlyMap<string, MutableMemberState>, nowMs: number): InvestmentPickRecord[];
/**
 * Projeta de forma pura e determinística o livro de investimentos (.invt),
 * incluindo aprovação cronológica com selamento de cadeia, trilha de auditoria,
 * invariante de saldo não-negativo em resgates e cálculo dinâmico de participações.
 */
export declare function projectInvestmentLedger(params: {
    readonly communityId: string;
    readonly sortedVerified: readonly VerifiedEnvelope[];
    readonly membersMap: ReadonlyMap<string, MutableMemberState>;
    readonly timeline: readonly ConfigTimelineEntry[];
    readonly configVersions: readonly CommunityConfigVersion[];
    readonly investmentPicks: readonly InvestmentPickRecord[];
    readonly nowMs: number;
}): {
    readonly ledger: InvestmentLedgerView;
    readonly validInvestmentPickIds: ReadonlySet<string>;
    readonly investmentTitlesById: ReadonlyMap<string, string>;
};
//# sourceMappingURL=investment-engine.d.ts.map