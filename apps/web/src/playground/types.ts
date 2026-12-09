import type { LocalIdentity } from '@sintetizing/storage';
import type { InvitePolicyValue } from '@sintetizing/wire';

export type BotArchetype = 'builder' | 'critic' | 'supporter' | 'mediator';

export type BotActionKind =
  'subject' | 'proposal' | 'improve' | 'pick' | 'chat' | 'invite' | 'endorse';

export interface PlaygroundBot {
  readonly id: string;
  readonly archetype: BotArchetype;
  readonly roleLabel: string;
  readonly bio: string;
  readonly identity: LocalIdentity;
  readonly enabled: boolean;
}

export interface BotActionToast {
  readonly id: string;
  readonly botName: string;
  readonly botPubHex: string;
  readonly archetype: BotArchetype;
  readonly kind: BotActionKind;
  readonly title: string;
  readonly detail: string;
  readonly communityId: string;
  readonly categoryId?: string | undefined;
  readonly subjectScope?: string | undefined;
  readonly proposalId?: string | undefined;
  readonly inviteCode?: string | undefined;
  readonly createdAtMs: number;
}

export interface CreatePlaygroundCommunityInput {
  readonly title: string;
  readonly body: string;
  readonly quorumPct: number;
  readonly inactivityDays: number;
  readonly invitePolicy: InvitePolicyValue;
  readonly botCount: number;
  readonly includeStarterContent: boolean;
}

export interface SerializedPlaygroundBot {
  readonly id: string;
  readonly archetype: BotArchetype;
  readonly roleLabel: string;
  readonly bio: string;
  readonly displayName: string;
  readonly publicKeyHex: string;
  readonly privateKeyHex: string;
  readonly createdAtMs: number;
  readonly enabled: boolean;
}

export interface SerializedPlaygroundState {
  readonly version: 1;
  readonly communityId: string | null;
  readonly bots: readonly SerializedPlaygroundBot[];
}
