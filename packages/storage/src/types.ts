import type { CitationRelationValue, DocUniverse, MediaMimeType } from '@sintetizing/wire';

export interface LocalIdentity {
  readonly id: 'self';
  readonly displayName: string;
  readonly avatarSha256?: string | null;
  readonly contactEmail?: string | null;
  readonly contactPhone?: string | null;
  readonly publicKey: Uint8Array;
  readonly privateKey: Uint8Array;
  readonly publicKeyHex: string;
  readonly createdAtMs: number;
}

export interface LocalProfilePatch {
  readonly displayName?: string;
  readonly avatarSha256?: string | null;
  readonly contactEmail?: string | null;
  readonly contactPhone?: string | null;
}

export interface CommunityRecord {
  readonly communityId: string;
  readonly title: string;
  readonly relays: readonly string[];
  readonly createdAtMs: number;
}

export interface StoredPacketRecord {
  readonly docIdHex: string;
  readonly communityId: string;
  readonly universe: DocUniverse;
  readonly docType: number;
  readonly authorPubHex: string;
  readonly seq: number;
  readonly rawBytes: Uint8Array;
  readonly storedAtMs: number;
}

export interface SavePacketResult {
  readonly docIdHex: string;
  readonly universe: DocUniverse;
  readonly isNew: boolean;
}

export interface LocalStoreOptions {
  readonly dbName?: string;
  readonly indexedDB?: IDBFactory;
}

export type DraftFieldInput =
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

export interface ProposalDraftRecord {
  readonly draftId: string;
  readonly communityId: string;
  readonly subjectScope: string;
  readonly parentHashHex: string | null;
  readonly title: string;
  readonly body: string;
  readonly deadlineUnixSeconds: number | null;
  readonly fields: readonly DraftFieldInput[];
  readonly updatedAtMs: number;
}

export interface HiddenDocRecord {
  readonly docIdHex: string;
  readonly communityId: string;
  readonly kind: 'SUBJECT' | 'PROPOSAL';
  readonly hiddenAtMs: number;
}

export interface StoredChatFileRecord {
  readonly subjectScope: string;
  readonly communityId: string;
  readonly rawChatBytes: Uint8Array;
  readonly messageCount: number;
  readonly activeDraftCount: number;
  readonly updatedAtMs: number;
}
