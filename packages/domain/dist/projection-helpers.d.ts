import { BinaryDocument, type CommunityAdvancedParamsPatch, InvitePolicyValue } from '@sintetizing/wire';
import type { InspectedDocument, ProposalFieldView } from './types.js';
export declare const DAY_MS = 86400000;
export declare const MAX_CLOCK_SKEW_MS: number;
export interface VerifiedEnvelope {
    readonly docIdHex: string;
    readonly doc: BinaryDocument;
    readonly inspected: InspectedDocument;
    readonly scope: string;
    readonly timestampMs: number;
    readonly authorPubHex: string;
}
export interface PickEventRecord {
    readonly docIdHex: string;
    readonly scope: string;
    readonly authorPubHex: string;
    readonly seq: number;
    readonly timestampMs: number;
    readonly targetHex: string;
}
export interface ParsedCmntDraft {
    readonly docIdHex: string;
    readonly parentHashHex: string | null;
    readonly authorPubHex: string;
    readonly scope: string;
    readonly title: string;
    readonly body: string;
    readonly quorumPct: number;
    readonly inactivityDays: number;
    readonly invitePolicy: InvitePolicyValue;
    readonly parentCommunityHashHex: string | null;
    readonly invtEnabled: boolean;
    readonly invtQuorumPct: number | null;
    readonly mediaServerUrl: string | null;
    readonly mediaOrphanDays: number;
    readonly advancedParamsPatch: CommunityAdvancedParamsPatch;
    readonly timestampMs: number;
    readonly seq: number;
}
export interface ConfigTimelineEntry {
    readonly draft: ParsedCmntDraft;
    readonly activatedAtMs: number;
}
export interface MutableMemberState {
    pubHex: string;
    displayName: string | null;
    displayNameTs: number;
    isFounder: boolean;
    invitedByPubHex: string | null;
    endorsedByPubHex: string | null;
    joinedAtMs: number;
    lastActivityMs: number;
    activityTimestamps: number[];
    joinSeq: number;
    joinDocIdHex: string;
    leftAtMs: number | null;
    leftSeq: number | null;
    pickCount: number;
}
/**
 * Calcula quantos apoios são necessários para atingir o quórum percentual arredondado para cima.
 */
export declare function computeQuorumRequired(activeCount: number, quorumPct: number): number;
export declare function compareChronological(a: {
    timestampMs: number;
    seq?: number;
    docIdHex: string;
}, b: {
    timestampMs: number;
    seq?: number;
    docIdHex: string;
}): number;
/**
 * Desempate determinístico de Picks/Eventos do mesmo autor.
 * - `seq` maior sempre vence.
 * - Em caso de equivocação (`candidate.seq === current.seq`, dois pacotes diferentes
 *   com o mesmo seq), desempata exclusivamente pelo menor `docIdHex` lexicográfico
 *   (independente da ordem de chegada ou de timestamp forjado).
 */
export declare function isNewerSeqOrTime(candidate: {
    seq: number;
    timestampMs: number;
    docIdHex: string;
}, current: {
    seq: number;
    timestampMs: number;
    docIdHex: string;
}): boolean;
/**
 * Calcula o índice inteiro da época (0, 1, 2...) a partir do timestamp do gênesis
 * e da duração `epochDays` configurada no `.cmnt` vigente.
 */
export declare function computeEpochIndex(timestampMs: number, genesisMs: number, epochDays: number): number;
export declare function getLastActivityAt(member: MutableMemberState, targetMs: number): number | null;
export declare function getActiveMembersSetAt(membersMap: ReadonlyMap<string, MutableMemberState>, inactivityDays: number, targetMs: number): Set<string>;
export declare function getConfigEntryActiveAt(timeline: readonly ConfigTimelineEntry[], targetMs: number): ConfigTimelineEntry | null;
export declare function extractProposalFields(doc: BinaryDocument, rawBody: string): ProposalFieldView[];
//# sourceMappingURL=projection-helpers.d.ts.map