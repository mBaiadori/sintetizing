import type {
  CitationRelationValue,
  CommunityAdvancedParams,
  CommunityAdvancedParamsPatch,
  DocUniverse,
  InvitePolicyValue,
  MediaMimeType,
} from '@sintetizing/wire';

export interface DecodedBlockView {
  readonly tag: number;
  readonly tagName: string;
  readonly byteLength: number;
  readonly displayValue: string;
}

export interface InspectedDocument {
  readonly docIdHex: string;
  readonly universe: DocUniverse;
  readonly docType: number;
  readonly docTypeLabel: string;
  readonly authorPubHex: string;
  readonly seq: number;
  readonly byteLength: number;
  readonly scope: string | null;
  readonly timestampMs: number | null;
  readonly parentHashHex: string | null;
  readonly blocks: readonly DecodedBlockView[];
}

export type ConfigVersionStatus = 'ACTIVE' | 'SUPERSEDED' | 'PENDING';

export type DeliberationModeKind = 'QUORUM' | 'OPEN';

export type ProposalStatus = 'OPEN' | 'CONSENSUS' | 'APPROVED' | 'EXPIRED';

export type ProposalFieldView =
  | { readonly kind: 'SUBTITLE'; readonly fieldId: string; readonly label: string }
  | {
      readonly kind: 'TEXT';
      readonly fieldId: string;
      readonly label: string;
      readonly text: string;
    }
  | {
      readonly kind: 'VALUE';
      readonly fieldId: string;
      readonly label: string;
      readonly amountCents: number;
      readonly unit: string;
    }
  | {
      readonly kind: 'LINK';
      readonly fieldId: string;
      readonly label: string;
      readonly url: string;
    }
  | {
      readonly kind: 'MEDIA';
      readonly fieldId: string;
      readonly label: string;
      readonly sha256: string;
      readonly mimeType: MediaMimeType;
      readonly sizeBytes: number;
    }
  | {
      readonly kind: 'TABLE';
      readonly fieldId: string;
      readonly label: string;
      readonly columns: readonly string[];
      readonly rows: readonly (readonly string[])[];
    }
  | {
      readonly kind: 'ARTICLE';
      readonly fieldId: string;
      readonly label: string;
      readonly articleNum: number;
      readonly text: string;
    }
  | {
      readonly kind: 'METRIC';
      readonly fieldId: string;
      readonly label: string;
      readonly value: number;
      readonly uncertainty?: number | undefined;
      readonly unit: string;
    }
  | {
      readonly kind: 'CITATION';
      readonly fieldId: string;
      readonly label: string;
      readonly relation: CitationRelationValue;
      readonly targetDocIdHex?: string | undefined;
      readonly reference: string;
      readonly url?: string | undefined;
    }
  | {
      readonly kind: 'SUMMARY';
      readonly fieldId: string;
      readonly label: string;
      readonly text: string;
    };

export interface CommunityConfigVersion {
  readonly docIdHex: string;
  readonly versionIndex: number;
  readonly parentHashHex: string | null;
  readonly authorPubHex: string;
  readonly scope: string;
  readonly title: string;
  readonly body: string;
  readonly quorumPct: number;
  readonly inactivityDays: number;
  readonly invitePolicy: InvitePolicyValue;
  readonly inviteEndorsements: number;
  readonly parentCommunityHashHex: string | null;
  readonly invtEnabled: boolean;
  readonly invtQuorumPct: number | null;
  readonly mediaServerUrl: string | null;
  readonly mediaOrphanDays: number;
  readonly advancedParamsPatch: CommunityAdvancedParamsPatch;
  readonly advancedParams: CommunityAdvancedParams;
  readonly timestampMs: number;
  readonly activatedAtMs: number | null;
  readonly supportCount: number;
  readonly supporterPubs: readonly string[];
  readonly requiredSupports: number;
  readonly status: ConfigVersionStatus;
}

export type MemberStatus = 'ACTIVE' | 'INACTIVE' | 'LEFT';

export interface MemberView {
  readonly pubHex: string;
  readonly displayName: string | null;
  readonly avatarSha256: string | null;
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
  readonly isFounder: boolean;
  readonly invitedByPubHex: string | null;
  readonly endorsedByPubHex: string | null;
  readonly endorsedByPubHexs: readonly string[];
  readonly joinedAtMs: number;
  readonly lastActivityMs: number;
  readonly status: MemberStatus;
  readonly pickCount: number;
  readonly joinDocIdHex: string;
}

export interface InvitePolicyRulesView {
  readonly bootstrapMaxMembers: number;
  readonly requiredEndorsementsConfigured: number;
  readonly requiredEndorsementsEffective: number;
  readonly requiresEndorsement: boolean;
  readonly rotationWindowSize: number;
  readonly cooldownInviterPubs: readonly string[];
}

export interface CategorySummaryView {
  readonly docIdHex: string;
  readonly scope: string;
  readonly title: string;
  readonly body: string;
  readonly parentCategoryHashHex: string | null;
  readonly absorbedIntoHashHex: string | null;
  readonly authorPubHex: string;
  readonly timestampMs: number;
  readonly subjectCount: number;
}

export interface TemplateCategorySummaryView {
  readonly docIdHex: string;
  readonly scope: string;
  readonly title: string;
  readonly body: string;
  readonly parentCategoryHashHex: string | null;
  readonly absorbedIntoHashHex: string | null;
  readonly authorPubHex: string;
  readonly timestampMs: number;
  readonly templateCount: number;
  readonly isBuiltIn: boolean;
}

export type OrgSuggestionActionKind =
  'MOVE_SUBJECT' | 'REPARENT_CATEGORY' | 'RENAME_CATEGORY' | 'ABSORB_CATEGORY';

export type OrgSuggestionStatus = 'PENDING' | 'APPROVED' | 'SUPERSEDED';

export interface OrgSuggestionSummaryView {
  readonly docIdHex: string;
  readonly scope: string;
  readonly action: OrgSuggestionActionKind;
  readonly targetDocIdHex: string;
  readonly targetCategoryHashHex: string | null;
  readonly title: string;
  readonly body: string;
  readonly authorPubHex: string;
  readonly timestampMs: number;
  readonly pickCount: number;
  readonly supporterPubs: readonly string[];
  readonly requiredVotes: number;
  readonly status: OrgSuggestionStatus;
}

export interface ProposalTemplateSummaryView {
  readonly docIdHex: string;
  readonly scope: string;
  readonly categoryId: string;
  readonly categoryHashHex: string | null;
  readonly title: string;
  readonly body: string;
  readonly fields: readonly ProposalFieldView[];
  readonly authorPubHex: string;
  readonly authorName: string | null;
  readonly parentHashHex: string | null;
  readonly timestampMs: number;
  readonly pickCount: number;
  readonly supporterPubs: readonly string[];
  readonly isTopInCategory: boolean;
  readonly isBuiltIn: boolean;
  readonly originSubjectHashHex: string | null;
  readonly originSubjectTitle: string | null;
}

export interface SubjectSummaryView {
  readonly scope: string;
  readonly docIdHex: string;
  readonly categoryHashHex: string | null;
  readonly templateHashHex: string | null;
  readonly title: string;
  readonly body: string;
  readonly deliberationMode: DeliberationModeKind;
  readonly quorumPct: number | null;
  readonly requiredVotes: number;
  readonly deadlineUnixSeconds: number | null;
  readonly isExpired: boolean;
  readonly authorPubHex: string;
  readonly timestampMs: number;
  readonly proposalCount: number;
}

export interface ProposalSummaryView {
  readonly docIdHex: string;
  readonly scope: string;
  readonly title: string;
  readonly body: string;
  readonly fields: readonly ProposalFieldView[];
  readonly authorPubHex: string;
  readonly authorName: string | null;
  readonly parentHashHex: string | null;
  readonly timestampMs: number;
  readonly deadlineUnixSeconds: number | null;
  readonly deliberationMode: DeliberationModeKind;
  readonly quorumPct: number | null;
  readonly requiredVotes: number;
  readonly status: ProposalStatus;
  readonly isVotingOpen: boolean;
  readonly supersededByDocIdHex: string | null;
  readonly contentHashHex: string;
  readonly duplicateOfDocIdHex: string | null;
  readonly pickCount: number;
  readonly supporterPubs: readonly string[];
}

export type SnapshotStatus = 'APPROVED' | 'PENDING';

export interface SnapshotSummaryView {
  readonly docIdHex: string;
  readonly authorPubHex: string;
  readonly timestampMs: number;
  readonly epochIndex: number;
  readonly cutoffHashHex: string;
  readonly activeCmntHashHex: string;
  readonly keptMerkleRootHex: string | null;
  readonly prunedMerkleRootHex: string | null;
  readonly memberCount: number;
  readonly cosignatureCount: number;
  readonly supportCount: number;
  readonly supporterPubs: readonly string[];
  readonly requiredSupports: number;
  readonly status: SnapshotStatus;
  readonly matchesLocalRoots: boolean | null;
}

export type SnapshotDocDisposition = 'KEPT' | 'PRUNED';

export type SnapshotCurationReason =
  | 'RULE_CONFIG'
  | 'MEMBERSHIP_LOG'
  | 'SNAPSHOT_CHAIN'
  | 'OPEN_ITEM'
  | 'APPROVED_OR_CONSENSUS'
  | 'HAS_SUPPORT'
  | 'DAG_ANCESTOR'
  | 'FINAL_PICK'
  | 'TEMPLATE_OR_CATEGORY'
  | 'EXPIRED_NO_SUPPORT'
  | 'SUPERSEDED_PICK'
  | 'EMPTY_EXPIRED_SUBJECT'
  | 'EXPIRED_INVT_NO_SUPPORT'
  | 'EMPTY_CATEGORY'
  | 'UNUSED_ORG_SUGGESTION';

export interface SnapshotCurationItemView {
  readonly docIdHex: string;
  readonly docTypeName: string;
  readonly universe: string;
  readonly title: string;
  readonly epochIndex: number;
  readonly timestampMs: number;
  readonly disposition: SnapshotDocDisposition;
  readonly reason: SnapshotCurationReason;
  readonly reasonLabel: string;
}

export interface EpochCurationView {
  readonly genesisTimestampMs: number;
  readonly epochDays: number;
  readonly graceDays: number;
  readonly currentEpochIndex: number;
  readonly currentEpochStartMs: number;
  readonly currentEpochEndMs: number;
  readonly graceEndMs: number;
  readonly lastSealedEpochIndex: number | null;
  readonly nextSealableEpochIndex: number;
  readonly isNextEpochReadyToSeal: boolean;
  readonly targetCutoffHashHex: string | null;
  readonly targetCutoffTimestampMs: number | null;
  readonly candidateKeptRootHex: string;
  readonly candidatePrunedRootHex: string;
  readonly keptCount: number;
  readonly prunedCount: number;
  readonly keptItems: readonly SnapshotCurationItemView[];
  readonly prunedItems: readonly SnapshotCurationItemView[];
  readonly currentEpochQuotaUsed: {
    readonly subjects: number;
    readonly maxSubjects: number;
    readonly proposals: number;
    readonly maxProposals: number;
    readonly invt: number;
    readonly maxInvt: number;
  };
}

export type InvestmentStatus =
  'PENDING' | 'APPROVED' | 'EXPIRED' | 'SUPERSEDED' | 'INVALID_REDEMPTION';

export type InvestmentOperationKind = 'CONTRIBUTION' | 'REDEMPTION';

export type InvestmentPickActionKind = 'SUPPORT' | 'WITHDRAW';

export interface InvestmentAuditEventView {
  readonly pickDocIdHex: string;
  readonly authorPubHex: string;
  readonly authorName: string | null;
  readonly action: InvestmentPickActionKind;
  readonly seq: number;
  readonly timestampMs: number;
}

export interface InvestmentView {
  readonly docIdHex: string;
  readonly chainRootDocIdHex: string;
  readonly parentHashHex: string | null;
  readonly scope: string;
  readonly operation: InvestmentOperationKind;
  readonly units: number;
  readonly title: string;
  readonly body: string;
  readonly fields: readonly ProposalFieldView[];
  readonly authorPubHex: string;
  readonly authorName: string | null;
  readonly investorPubHex: string;
  readonly timestampMs: number;
  readonly deadlineUnixSeconds: number | null;
  readonly quorumPct: number;
  readonly requiredVotes: number;
  readonly status: InvestmentStatus;
  readonly supersededByDocIdHex: string | null;
  readonly pickCount: number;
  readonly supporterPubs: readonly string[];
  readonly approvedAtMs: number | null;
  readonly approvalActiveMembersCount: number | null;
  readonly approvalRequiredVotes: number | null;
  readonly policyAtApprovalDocIdHex: string | null;
  readonly policyAtApprovalVersionIndex: number | null;
  readonly policyAtApprovalTitle: string | null;
  readonly approverEvents: readonly InvestmentAuditEventView[];
  readonly invalidReason: string | null;
}

export interface InvestorShareView {
  readonly investorPubHex: string;
  readonly displayName: string | null;
  readonly memberStatus: MemberStatus | 'EXTERNAL';
  readonly contributedUnits: number;
  readonly redeemedUnits: number;
  readonly netUnits: number;
  readonly sharePct: number;
  readonly shareBps: number;
  readonly approvedCount: number;
  readonly lastActivityAtMs: number;
}

export interface InvestmentTimelinePoint {
  readonly docIdHex: string;
  readonly title: string;
  readonly operation: InvestmentOperationKind;
  readonly units: number;
  readonly investorPubHex: string;
  readonly approvedAtMs: number;
  readonly totalNetUnitsAfter: number;
}

export interface InvestmentLedgerView {
  readonly enabled: boolean;
  readonly effectiveQuorumPct: number;
  readonly totalContributedUnits: number;
  readonly totalRedeemedUnits: number;
  readonly totalNetUnits: number;
  readonly investorCount: number;
  readonly approvedCount: number;
  readonly pendingCount: number;
  readonly shares: readonly InvestorShareView[];
  readonly investments: readonly InvestmentView[];
  readonly timeline: readonly InvestmentTimelinePoint[];
}

export interface PickHistoryEntry {
  readonly docIdHex: string;
  readonly kind: 'PROPOSAL' | 'COMMUNITY' | 'TEMPLATE' | 'INVESTMENT' | 'ORG';
  readonly action?: InvestmentPickActionKind | undefined;
  readonly scope: string;
  readonly authorPubHex: string;
  readonly targetHashHex: string;
  readonly targetTitle: string | null;
  readonly seq: number;
  readonly timestampMs: number;
}

export interface CommunityProjection {
  readonly communityId: string;
  readonly activeConfig: CommunityConfigVersion | null;
  readonly effectiveAdvancedParams: CommunityAdvancedParams;
  readonly configVersions: readonly CommunityConfigVersion[];
  readonly members: readonly MemberView[];
  readonly activeMemberCount: number;
  readonly inviteRules: InvitePolicyRulesView;
  readonly categories: readonly CategorySummaryView[];
  readonly subjects: readonly SubjectSummaryView[];
  readonly proposals: readonly ProposalSummaryView[];
  readonly templateCategories: readonly TemplateCategorySummaryView[];
  readonly templates: readonly ProposalTemplateSummaryView[];
  readonly orgSuggestions: readonly OrgSuggestionSummaryView[];
  readonly snapshots: readonly SnapshotSummaryView[];
  readonly epochCuration: EpochCurationView | null;
  readonly investmentLedger: InvestmentLedgerView;
  readonly pickHistory: readonly PickHistoryEntry[];
  readonly documents: readonly InspectedDocument[];
  readonly rejectedPacketCount: number;
}

export interface ChatMessageView {
  readonly docIdHex: string;
  readonly scope: string;
  readonly authorPubHex: string;
  readonly authorName: string | null;
  readonly body: string;
  readonly timestampMs: number;
  readonly seq: number;
  readonly referencedDraftId: string | null;
  readonly referencedProposalDocIdHex: string | null;
}

export interface SharedDraftView {
  readonly docIdHex: string;
  readonly draftId: string;
  readonly scope: string;
  readonly authorPubHex: string;
  readonly authorName: string | null;
  readonly title: string;
  readonly body: string;
  readonly fields: readonly ProposalFieldView[];
  readonly parentHashHex: string | null;
  readonly deadlineUnixSeconds: number | null;
  readonly timestampMs: number;
  readonly seq: number;
  readonly convertedToProposalDocIdHex: string | null;
  readonly convertedToProposalTitle: string | null;
  readonly convertedByPubHex: string | null;
  readonly convertedByName: string | null;
}

export interface SubjectWorkshopView {
  readonly subjectScope: string;
  readonly messages: readonly ChatMessageView[];
  readonly activeDrafts: readonly SharedDraftView[];
}

export interface CommunityFileUsageView {
  readonly sourceKind: 'PROPOSAL' | 'DRAFT';
  readonly docIdHex: string;
  readonly title: string;
  readonly subjectScope: string;
  readonly subjectTitle: string;
  readonly authorPubHex: string;
  readonly timestampMs: number;
}

export interface CommunityMediaFileView {
  readonly sha256: string;
  readonly mimeType: MediaMimeType;
  readonly sizeBytes: number;
  readonly latestLabel: string;
  readonly labels: readonly string[];
  readonly usageCount: number;
  readonly proposalCount: number;
  readonly draftCount: number;
  readonly isPinnedInPublishedProposal: boolean;
  readonly firstSeenMs: number;
  readonly lastSeenMs: number;
  readonly usages: readonly CommunityFileUsageView[];
}

export interface CommunityExternalVideoView {
  readonly url: string;
  readonly provider: string;
  readonly latestLabel: string;
  readonly labels: readonly string[];
  readonly usageCount: number;
  readonly firstSeenMs: number;
  readonly lastSeenMs: number;
  readonly usages: readonly CommunityFileUsageView[];
}

export interface CommunityFilesIndexView {
  readonly mediaFiles: readonly CommunityMediaFileView[];
  readonly externalVideos: readonly CommunityExternalVideoView[];
  readonly totalBytesUnique: number;
  readonly imageCount: number;
  readonly documentCount: number;
  readonly videoCount: number;
}
