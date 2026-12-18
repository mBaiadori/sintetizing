import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import type {
  CommunityProjection,
  ProposalSummaryView,
  SubjectSummaryView,
  SubjectWorkshopView,
} from '@sintetizing/domain';
import { encodeInviteCode } from '@sintetizing/network';
import type { LocalIdentity, SintetizeLocalStore } from '@sintetizing/storage';
import {
  buildAnchoredCommunityId,
  calculateDocId,
  COMMUNITY_ADVANCED_DEFAULTS,
  ConfigKind,
  createAuthorNameBlock,
  createBodyBlock,
  createCategoryHashBlock,
  createConfigKindBlock,
  createDeadlineBlock,
  createDeliberationModeBlock,
  createFieldTextBlock,
  createFieldValueBlock,
  createInviteEndorsementBlock,
  createInvitePolicyBlock,
  createInviteProofBlock,
  createParentHashBlock,
  createPickTargetBlock,
  createQuorumPctBlock,
  createInactivityDaysBlock,
  createScopeBlock,
  createSignedInvite,
  createTimestampBlock,
  createTitleBlock,
  DeliberationMode,
  DocType,
  endorseSignedInvite,
  generateEd25519Keypair,
  InvitePolicy,
  packDocument,
  type TLVBlock,
  unpackAndVerifyDocument,
} from '@sintetizing/wire';
import {
  BOT_CHAT_TEMPLATES,
  BOT_PRESET_ROSTER,
  BOT_SUBJECT_IDEAS,
  STARTER_CATEGORIES,
  STARTER_SUBJECTS,
  type BotPresetTemplate,
} from './bot-presets.js';
import type {
  BotActionToast,
  CreatePlaygroundCommunityInput,
  PlaygroundBot,
  SerializedPlaygroundBot,
  SerializedPlaygroundState,
} from './types.js';

export const PLAYGROUND_DB_NAME = 'sintetize-playground-v1';
const PLAYGROUND_STORAGE_KEY = 'sintetize.playground.v1';

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function randomHex(bytesLen: number): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(bytesLen)));
}

function makeToastId(): string {
  return `pg-toast-${Date.now()}-${randomHex(3)}`;
}

function pickRandom<T>(items: readonly T[]): T | null {
  if (items.length === 0) {
    return null;
  }
  const idx = Math.floor(Math.random() * items.length);
  return items[idx] ?? null;
}

export async function createBotIdentity(displayName: string): Promise<LocalIdentity> {
  const kp = await generateEd25519Keypair();
  return {
    id: 'self',
    displayName: displayName.trim(),
    publicKey: kp.publicKey,
    privateKey: kp.privateKey,
    publicKeyHex: bytesToHex(kp.publicKey),
    createdAtMs: Date.now(),
  };
}

export async function createBotFromTemplate(template: BotPresetTemplate): Promise<PlaygroundBot> {
  const identity = await createBotIdentity(template.displayName);
  return {
    id: `${template.id}-${randomHex(2)}`,
    archetype: template.archetype,
    roleLabel: template.roleLabel,
    bio: template.bio,
    identity,
    enabled: true,
  };
}

export function loadSavedPlaygroundState(): {
  communityId: string | null;
  bots: PlaygroundBot[];
} {
  if (typeof window === 'undefined') {
    return { communityId: null, bots: [] };
  }
  try {
    const raw = window.localStorage.getItem(PLAYGROUND_STORAGE_KEY);
    if (!raw) {
      return { communityId: null, bots: [] };
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return { communityId: null, bots: [] };
    }
    const data = parsed as Partial<SerializedPlaygroundState>;
    if (data.version !== 1 || !Array.isArray(data.bots)) {
      return { communityId: null, bots: [] };
    }
    const bots: PlaygroundBot[] = data.bots.map((item) => ({
      id: item.id,
      archetype: item.archetype,
      roleLabel: item.roleLabel,
      bio: item.bio,
      enabled: item.enabled,
      identity: {
        id: 'self',
        displayName: item.displayName,
        publicKey: hexToBytes(item.publicKeyHex),
        privateKey: hexToBytes(item.privateKeyHex),
        publicKeyHex: item.publicKeyHex,
        createdAtMs: item.createdAtMs,
      },
    }));
    return {
      communityId: typeof data.communityId === 'string' ? data.communityId : null,
      bots,
    };
  } catch {
    return { communityId: null, bots: [] };
  }
}

export function savePlaygroundState(
  communityId: string | null,
  bots: readonly PlaygroundBot[],
): void {
  if (typeof window === 'undefined') {
    return;
  }
  const serializedBots: SerializedPlaygroundBot[] = bots.map((bot) => ({
    id: bot.id,
    archetype: bot.archetype,
    roleLabel: bot.roleLabel,
    bio: bot.bio,
    displayName: bot.identity.displayName,
    publicKeyHex: bot.identity.publicKeyHex,
    privateKeyHex: bytesToHex(bot.identity.privateKey),
    createdAtMs: bot.identity.createdAtMs,
    enabled: bot.enabled,
  }));
  const payload: SerializedPlaygroundState = {
    version: 1,
    communityId,
    bots: serializedBots,
  };
  window.localStorage.setItem(PLAYGROUND_STORAGE_KEY, JSON.stringify(payload));
}

export function clearSavedPlaygroundState(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.removeItem(PLAYGROUND_STORAGE_KEY);
}

export function hasSavedPlayground(): boolean {
  const saved = loadSavedPlaygroundState();
  return saved.communityId !== null || saved.bots.length > 0;
}

async function joinMemberViaInvite(params: {
  communityId: string;
  inviter: LocalIdentity;
  endorsers: readonly LocalIdentity[];
  joiner: LocalIdentity;
  seq: number;
  nowMs: number;
}): Promise<Uint8Array> {
  const nonceView = new DataView(crypto.getRandomValues(new Uint8Array(4)).buffer);
  const proofBytes = await createSignedInvite({
    communityId: params.communityId,
    inviterPub: params.inviter.publicKey,
    inviterPrivateKey: params.inviter.privateKey,
    issuedAtMs: params.nowMs - 5_000,
    expiresAtMs: params.nowMs + 7 * 86_400_000,
    nonce: nonceView.getUint32(0, false),
  });

  const endorsementBlocks: TLVBlock[] = [];
  for (const endorser of params.endorsers) {
    const endorsementBytes = await endorseSignedInvite({
      communityId: params.communityId,
      proofBytes,
      endorserPub: endorser.publicKey,
      endorserPrivateKey: endorser.privateKey,
    });
    endorsementBlocks.push(createInviteEndorsementBlock(endorsementBytes));
  }

  return packDocument(
    {
      docType: DocType.MEMB_JOIN,
      authorPub: params.joiner.publicKey,
      seq: params.seq,
      blocks: [
        createScopeBlock(params.communityId),
        createInviteProofBlock(proofBytes),
        ...endorsementBlocks,
        createAuthorNameBlock(params.joiner.displayName),
        createTimestampBlock(params.nowMs),
      ],
    },
    params.joiner.privateKey,
  );
}

export async function bootstrapPlaygroundCommunity(params: {
  store: SintetizeLocalStore;
  humanIdentity: LocalIdentity;
  input: CreatePlaygroundCommunityInput;
}): Promise<{
  communityId: string;
  bots: PlaygroundBot[];
  initialToasts: BotActionToast[];
}> {
  const nowMs = Date.now();
  const baseSlug = slugify(params.input.title) || 'comunidade-treino';
  const communityId = buildAnchoredCommunityId(
    `pg-${baseSlug}`,
    params.humanIdentity.publicKeyHex,
    randomHex(2),
  );
  const packets: Uint8Array[] = [];

  // 1. Estatuto inicial (.cmnt) criado pela identidade humana do sandbox
  const genesisSeq = await params.store.getNextSeq(communityId, params.humanIdentity.publicKeyHex);
  const genesisBytes = await packDocument(
    {
      docType: DocType.CONFIG,
      authorPub: params.humanIdentity.publicKey,
      seq: genesisSeq,
      blocks: [
        createScopeBlock(communityId),
        createConfigKindBlock(ConfigKind.COMMUNITY),
        createTitleBlock(params.input.title.trim()),
        createBodyBlock(params.input.body.trim() || 'Comunidade de treino no Playground.'),
        createQuorumPctBlock(params.input.quorumPct),
        createInactivityDaysBlock(params.input.inactivityDays),
        createInvitePolicyBlock(params.input.invitePolicy),
        createAuthorNameBlock(params.humanIdentity.displayName),
        createTimestampBlock(nowMs),
      ],
    },
    params.humanIdentity.privateKey,
  );
  packets.push(genesisBytes);

  await params.store.saveCommunity({
    communityId,
    title: params.input.title.trim(),
    relays: [],
    createdAtMs: nowMs,
  });

  // 2. Cria bots do roster e faz entrada real por convite assinado
  const count = Math.max(1, Math.min(BOT_PRESET_ROSTER.length, params.input.botCount));
  const bots: PlaygroundBot[] = [];
  const activeMembers: LocalIdentity[] = [params.humanIdentity];

  for (let i = 0; i < count; i += 1) {
    const template = BOT_PRESET_ROSTER[i]!;
    const bot = await createBotFromTemplate(template);
    bots.push(bot);

    const inviter =
      params.input.invitePolicy === InvitePolicy.FOUNDER_ONLY
        ? params.humanIdentity
        : activeMembers[i % activeMembers.length]!;
    const needsEndorsement =
      params.input.invitePolicy !== InvitePolicy.FOUNDER_ONLY &&
      activeMembers.length > COMMUNITY_ADVANCED_DEFAULTS.bootstrapMaxMembers.defaultValue;
    const endorser = needsEndorsement
      ? (activeMembers.find((m) => m.publicKeyHex !== inviter.publicKeyHex) ?? null)
      : null;

    const joinBytes = await joinMemberViaInvite({
      communityId,
      inviter,
      endorsers: endorser ? [endorser] : [],
      joiner: bot.identity,
      seq: 1,
      nowMs: nowMs + (i + 1) * 1_000,
    });
    packets.push(joinBytes);
    activeMembers.push(bot.identity);
  }

  const initialToasts: BotActionToast[] = [];

  // 3. Conteúdo inicial opcional para o usuário já explorar propostas, diff e oficina
  if (params.input.includeStarterContent && bots.length > 0) {
    const seqTracker = new Map<string, number>();
    for (const bot of bots) {
      seqTracker.set(bot.identity.publicKeyHex, 1);
    }
    const nextSeq = (bot: PlaygroundBot): number => {
      const next = (seqTracker.get(bot.identity.publicKeyHex) ?? 1) + 1;
      seqTracker.set(bot.identity.publicKeyHex, next);
      return next;
    };

    const categoryDocIds: Uint8Array[] = [];
    const categoryDocIdHexes: string[] = [];
    const starterAuthor = bots[0]!;

    for (let cIdx = 0; cIdx < STARTER_CATEGORIES.length; cIdx += 1) {
      const cat = STARTER_CATEGORIES[cIdx]!;
      const catScope = `${communityId}/cat-${slugify(cat.title)}-${randomHex(2)}`;
      const catBytes = await packDocument(
        {
          docType: DocType.CONFIG,
          authorPub: starterAuthor.identity.publicKey,
          seq: nextSeq(starterAuthor),
          blocks: [
            createScopeBlock(catScope),
            createConfigKindBlock(ConfigKind.CATEGORY),
            createTitleBlock(cat.title),
            createBodyBlock(cat.body),
            createAuthorNameBlock(starterAuthor.identity.displayName),
            createTimestampBlock(nowMs + 10_000 + cIdx * 500),
          ],
        },
        starterAuthor.identity.privateKey,
      );
      packets.push(catBytes);
      const idBytes = calculateDocId(catBytes);
      categoryDocIds.push(idBytes);
      categoryDocIdHexes.push(bytesToHex(idBytes));
    }

    for (let sIdx = 0; sIdx < STARTER_SUBJECTS.length; sIdx += 1) {
      const spec = STARTER_SUBJECTS[sIdx]!;
      const authorBot = bots[sIdx % bots.length]!;
      const catIdBytes = categoryDocIds[spec.categoryIndex];
      const catIdHex = categoryDocIdHexes[spec.categoryIndex];
      const subjScope = `${communityId}/${slugify(spec.title)}-${randomHex(2)}`;
      const subjTs = nowMs + 20_000 + sIdx * 2_000;

      const subjBytes = await packDocument(
        {
          docType: DocType.CONFIG,
          authorPub: authorBot.identity.publicKey,
          seq: nextSeq(authorBot),
          blocks: [
            createScopeBlock(subjScope),
            createConfigKindBlock(ConfigKind.SUBJECT),
            ...(catIdBytes ? [createCategoryHashBlock(catIdBytes)] : []),
            createTitleBlock(spec.title),
            createBodyBlock(spec.body),
            createDeliberationModeBlock(DeliberationMode.QUORUM),
            createDeadlineBlock(Math.floor(nowMs / 1000) + 5 * 86_400),
            createAuthorNameBlock(authorBot.identity.displayName),
            createTimestampBlock(subjTs),
          ],
        },
        authorBot.identity.privateKey,
      );
      packets.push(subjBytes);

      const propBlocks: TLVBlock[] = [
        createScopeBlock(subjScope),
        createTitleBlock(spec.proposalTitle),
        createBodyBlock(spec.proposalBody),
        ...(spec.proposalValueCents > 0
          ? [
              createFieldValueBlock({
                fieldId: 'f-orcamento',
                label: 'Orçamento estimado',
                amountCents: spec.proposalValueCents,
                unit: spec.proposalUnit,
              }),
            ]
          : []),
        createDeadlineBlock(Math.floor(nowMs / 1000) + 5 * 86_400),
        createAuthorNameBlock(authorBot.identity.displayName),
        createTimestampBlock(subjTs + 1_000),
      ];
      const propBytes = await packDocument(
        {
          docType: DocType.PROPOSAL,
          authorPub: authorBot.identity.publicKey,
          seq: 1,
          blocks: propBlocks,
        },
        authorBot.identity.privateKey,
      );
      packets.push(propBytes);
      const propIdHex = bytesToHex(calculateDocId(propBytes));

      if (sIdx === 0) {
        initialToasts.push({
          id: makeToastId(),
          botName: authorBot.identity.displayName,
          botPubHex: authorBot.identity.publicKeyHex,
          archetype: authorBot.archetype,
          kind: 'proposal',
          title: `${authorBot.identity.displayName} abriu "${spec.title}"`,
          detail: `Publicou a proposta "${spec.proposalTitle}". Use os botões para ver ou assumir este bot.`,
          communityId,
          ...(catIdHex ? { categoryId: catIdHex } : {}),
          subjectScope: subjScope,
          proposalId: propIdHex,
          createdAtMs: Date.now(),
        });
      }
    }
  }

  await params.store.savePacketsBatch(communityId, packets);

  return {
    communityId,
    bots,
    initialToasts,
  };
}

export async function inviteExtraBotIntoCommunity(params: {
  store: SintetizeLocalStore;
  communityId: string;
  projection: CommunityProjection;
  humanIdentity: LocalIdentity;
  existingBots: readonly PlaygroundBot[];
}): Promise<{ bot: PlaygroundBot; toast: BotActionToast }> {
  const existingNames = new Set(params.existingBots.map((b) => b.identity.displayName));
  const preset =
    BOT_PRESET_ROSTER.find((p) => !existingNames.has(p.displayName)) ??
    ({
      id: `bot-extra-${randomHex(2)}`,
      displayName: `Bot Convidado ${params.existingBots.length + 1}`,
      archetype: 'supporter',
      roleLabel: 'Participante',
      bio: 'Bot adicional para testar entrada, quórum e votação.',
    } satisfies BotPresetTemplate);

  const bot = await createBotFromTemplate(preset);
  const nowMs = Date.now();
  const activeMembers = params.projection.members.filter((m) => m.status === 'ACTIVE');
  const cooldownSet = new Set(params.projection.inviteRules.cooldownInviterPubs);
  const policy = params.projection.activeConfig?.invitePolicy ?? InvitePolicy.ANY_ACTIVE_MEMBER;

  const candidateIdentities: LocalIdentity[] = [
    params.humanIdentity,
    ...params.existingBots.map((b) => b.identity),
  ];

  let inviter: LocalIdentity = params.humanIdentity;
  if (policy !== InvitePolicy.FOUNDER_ONLY) {
    const eligible = candidateIdentities.find(
      (id) =>
        activeMembers.some((m) => m.pubHex === id.publicKeyHex) &&
        !cooldownSet.has(id.publicKeyHex),
    );
    if (!eligible) {
      throw new Error('Nenhum membro fora do rodízio de convites disponível agora.');
    }
    inviter = eligible;
  }

  const requiredEndorsements = params.projection.inviteRules.requiredEndorsementsEffective;
  const endorsers =
    requiredEndorsements > 0
      ? candidateIdentities
          .filter(
            (id) =>
              id.publicKeyHex !== inviter.publicKeyHex &&
              activeMembers.some((m) => m.pubHex === id.publicKeyHex),
          )
          .slice(0, requiredEndorsements)
      : [];

  if (endorsers.length < requiredEndorsements) {
    throw new Error(
      `São necessários ${requiredEndorsements} membro(s) ativo(s) disponível(is) para endossar este convite.`,
    );
  }

  const joinBytes = await joinMemberViaInvite({
    communityId: params.communityId,
    inviter,
    endorsers,
    joiner: bot.identity,
    seq: 1,
    nowMs,
  });

  await params.store.savePacket(params.communityId, joinBytes);

  return {
    bot,
    toast: {
      id: makeToastId(),
      botName: inviter.displayName,
      botPubHex: inviter.publicKeyHex,
      archetype:
        params.existingBots.find((b) => b.identity.publicKeyHex === inviter.publicKeyHex)
          ?.archetype ?? 'builder',
      kind: 'invite',
      title: `${bot.identity.displayName} entrou na comunidade`,
      detail:
        endorsers.length > 0
          ? `Convidado por ${inviter.displayName} com ${endorsers.length} endosso(s) (${endorsers.map((e) => e.displayName).join(', ')}).`
          : `Convidado por ${inviter.displayName} (entrada direta).`,
      communityId: params.communityId,
      createdAtMs: nowMs,
    },
  };
}

export async function generatePendingInviteFromBot(params: {
  communityId: string;
  projection: CommunityProjection;
  bots: readonly PlaygroundBot[];
}): Promise<{ inviteCode: string; inviterBot: PlaygroundBot; toast: BotActionToast }> {
  const activeSet = new Set(
    params.projection.members.filter((m) => m.status === 'ACTIVE').map((m) => m.pubHex),
  );
  const cooldownSet = new Set(params.projection.inviteRules.cooldownInviterPubs);
  const inviterBot =
    params.bots.find(
      (b) => activeSet.has(b.identity.publicKeyHex) && !cooldownSet.has(b.identity.publicKeyHex),
    ) ?? params.bots[0];

  if (!inviterBot) {
    throw new Error('Nenhum bot ativo disponível para gerar convite.');
  }

  const nowMs = Date.now();
  const nonceView = new DataView(crypto.getRandomValues(new Uint8Array(4)).buffer);
  const proofBytes = await createSignedInvite({
    communityId: params.communityId,
    inviterPub: inviterBot.identity.publicKey,
    inviterPrivateKey: inviterBot.identity.privateKey,
    issuedAtMs: nowMs,
    expiresAtMs: nowMs + 72 * 3_600_000,
    nonce: nonceView.getUint32(0, false),
  });
  const inviteCode = encodeInviteCode({
    communityId: params.communityId,
    proofBytes,
    relays: [],
  });

  const requiredEndorsements = params.projection.inviteRules.requiredEndorsementsEffective;
  return {
    inviteCode,
    inviterBot,
    toast: {
      id: makeToastId(),
      botName: inviterBot.identity.displayName,
      botPubHex: inviterBot.identity.publicKeyHex,
      archetype: inviterBot.archetype,
      kind: 'invite',
      title: `${inviterBot.identity.displayName} gerou um convite`,
      detail:
        requiredEndorsements > 0
          ? `Precisa de ${requiredEndorsements} endosso(s) na aba Membros!`
          : 'Código de convite pronto para testar entrada/endosso na aba Membros.',
      communityId: params.communityId,
      inviteCode,
      createdAtMs: nowMs,
    },
  };
}

function selectBotForStep(
  bots: readonly PlaygroundBot[],
  preferredBotId?: string,
): PlaygroundBot | null {
  if (preferredBotId) {
    return bots.find((b) => b.id === preferredBotId) ?? null;
  }
  const enabled = bots.filter((b) => b.enabled);
  return pickRandom(enabled);
}

function findSubjectCategoryId(subject: SubjectSummaryView): string | undefined {
  return subject.categoryHashHex ?? undefined;
}

function findUnpickedOpenProposal(
  botPubHex: string,
  subjects: readonly SubjectSummaryView[],
  proposals: readonly ProposalSummaryView[],
): { subject: SubjectSummaryView; proposal: ProposalSummaryView } | null {
  const openSubjects = subjects.filter((s) => !s.isExpired);
  for (const subj of openSubjects) {
    const subjProposals = proposals.filter(
      (p) => p.scope === subj.scope && p.isVotingOpen && p.supersededByDocIdHex === null,
    );
    if (subjProposals.length === 0) {
      continue;
    }
    const alreadySupported = subjProposals.some((p) => p.supporterPubs.includes(botPubHex));
    if (!alreadySupported) {
      // Prioriza propostas que ainda não atingiram quórum
      const candidate = subjProposals.find((p) => p.status === 'OPEN') ?? pickRandom(subjProposals);
      if (candidate) {
        return { subject: subj, proposal: candidate };
      }
    }
  }
  return null;
}

function findImprovableProposal(
  botPubHex: string,
  subjects: readonly SubjectSummaryView[],
  proposals: readonly ProposalSummaryView[],
): { subject: SubjectSummaryView; baseProposal: ProposalSummaryView } | null {
  const openSubjects = subjects.filter((s) => !s.isExpired);
  for (const subj of openSubjects) {
    const subjProposals = proposals.filter(
      (p) => p.scope === subj.scope && p.isVotingOpen && p.supersededByDocIdHex === null,
    );
    const hasDerivedByBot = subjProposals.some(
      (p) => p.authorPubHex === botPubHex && p.parentHashHex !== null,
    );
    if (subjProposals.length > 0 && subjProposals.length < 4 && !hasDerivedByBot) {
      const target =
        subjProposals.find((p) => p.authorPubHex !== botPubHex) ?? subjProposals[0] ?? null;
      if (target) {
        return { subject: subj, baseProposal: target };
      }
    }
  }
  return null;
}

export async function runBotStep(params: {
  store: SintetizeLocalStore;
  communityId: string;
  projection: CommunityProjection;
  workshopsByScope: Readonly<Record<string, SubjectWorkshopView>>;
  bots: readonly PlaygroundBot[];
  preferredBotId?: string | undefined;
}): Promise<BotActionToast | null> {
  const activePubs = new Set(
    params.projection.members.filter((m) => m.status === 'ACTIVE').map((m) => m.pubHex),
  );
  const eligibleBots = params.bots.filter((b) => activePubs.has(b.identity.publicKeyHex));
  const bot = selectBotForStep(eligibleBots, params.preferredBotId);
  if (!bot) {
    return null;
  }

  const nowMs = Date.now();
  const subjects = params.projection.subjects;
  const openSubjects = subjects.filter((s) => !s.isExpired);
  const proposals = params.projection.proposals;

  // 1. Se não há assuntos abertos, ou bot builder quer abrir assunto novo (< 4 assuntos)
  const existingTitles = new Set(subjects.map((s) => s.title.toLowerCase()));
  const unusedIdea = BOT_SUBJECT_IDEAS.find((i) => !existingTitles.has(i.title.toLowerCase()));
  if (
    openSubjects.length === 0 ||
    (bot.archetype === 'builder' && openSubjects.length < 4 && unusedIdea && Math.random() < 0.45)
  ) {
    const idea = unusedIdea ?? BOT_SUBJECT_IDEAS[0]!;
    const subjScope = `${params.communityId}/${slugify(idea.title)}-${randomHex(2)}`;
    const cat = pickRandom(params.projection.categories);
    const seq = await params.store.getNextSeq(params.communityId, bot.identity.publicKeyHex);
    const subjBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: bot.identity.publicKey,
        seq,
        blocks: [
          createScopeBlock(subjScope),
          createConfigKindBlock(ConfigKind.SUBJECT),
          ...(cat ? [createCategoryHashBlock(hexToBytes(cat.docIdHex))] : []),
          createTitleBlock(idea.title),
          createBodyBlock(idea.body),
          createDeliberationModeBlock(DeliberationMode.QUORUM),
          createDeadlineBlock(Math.floor(nowMs / 1000) + 5 * 86_400),
          createAuthorNameBlock(bot.identity.displayName),
          createTimestampBlock(nowMs),
        ],
      },
      bot.identity.privateKey,
    );
    await params.store.savePacket(params.communityId, subjBytes);

    return {
      id: makeToastId(),
      botName: bot.identity.displayName,
      botPubHex: bot.identity.publicKeyHex,
      archetype: bot.archetype,
      kind: 'subject',
      title: `${bot.identity.displayName} abriu um assunto`,
      detail: `"${idea.title}" — agora qualquer membro pode enviar propostas.`,
      communityId: params.communityId,
      ...(cat ? { categoryId: cat.docIdHex } : {}),
      subjectScope: subjScope,
      createdAtMs: nowMs,
    };
  }

  // 2. Assunto aberto sem nenhuma proposta → publica a primeira proposta
  const emptySubject = openSubjects.find(
    (s) => !proposals.some((p) => p.scope === s.scope && p.supersededByDocIdHex === null),
  );
  if (emptySubject) {
    const idea =
      BOT_SUBJECT_IDEAS.find((i) => i.title === emptySubject.title) ?? BOT_SUBJECT_IDEAS[0]!;
    const propTitle =
      emptySubject.title === idea.title
        ? idea.proposalTitle
        : `Plano inicial: ${emptySubject.title.slice(0, 48)}`;
    const propBody =
      emptySubject.title === idea.title
        ? idea.proposalBody
        : `Proposta estruturada para resolver "${emptySubject.title}" de forma transparente e com etapas claras.`;

    const propBytes = await packDocument(
      {
        docType: DocType.PROPOSAL,
        authorPub: bot.identity.publicKey,
        seq: 1,
        blocks: [
          createScopeBlock(emptySubject.scope),
          createTitleBlock(propTitle),
          createBodyBlock(propBody),
          ...(idea.valueCents > 0
            ? [
                createFieldValueBlock({
                  fieldId: 'f-custo',
                  label: 'Estimativa',
                  amountCents: idea.valueCents,
                  unit: 'BRL',
                }),
              ]
            : []),
          createDeadlineBlock(
            emptySubject.deadlineUnixSeconds ?? Math.floor(nowMs / 1000) + 5 * 86_400,
          ),
          createAuthorNameBlock(bot.identity.displayName),
          createTimestampBlock(nowMs),
        ],
      },
      bot.identity.privateKey,
    );
    await params.store.savePacket(params.communityId, propBytes);
    const propIdHex = bytesToHex(calculateDocId(propBytes));
    const catId = findSubjectCategoryId(emptySubject);

    return {
      id: makeToastId(),
      botName: bot.identity.displayName,
      botPubHex: bot.identity.publicKeyHex,
      archetype: bot.archetype,
      kind: 'proposal',
      title: `${bot.identity.displayName} criou uma proposta`,
      detail: `"${propTitle}" em "${emptySubject.title}".`,
      communityId: params.communityId,
      ...(catId ? { categoryId: catId } : {}),
      subjectScope: emptySubject.scope,
      proposalId: propIdHex,
      createdAtMs: nowMs,
    };
  }

  // 3. Revisor/Construtor cria uma melhoria (versão derivada para mostrar Diff e Grafo)
  if (bot.archetype === 'critic' || bot.archetype === 'builder') {
    const improvable = findImprovableProposal(bot.identity.publicKeyHex, openSubjects, proposals);
    if (improvable && Math.random() < 0.55) {
      const { subject, baseProposal } = improvable;

      const newFields: TLVBlock[] = [];
      let tweakedPriceLabel = '';
      for (const f of baseProposal.fields) {
        if (f.kind === 'VALUE') {
          const reducedCents = Math.max(10_000, Math.round(f.amountCents * 0.85));
          newFields.push(
            createFieldValueBlock({
              fieldId: f.fieldId,
              label: f.label,
              amountCents: reducedCents,
              unit: f.unit,
            }),
          );
          tweakedPriceLabel = ` (redução de ~15% no valor)`;
        } else if (f.kind === 'TEXT') {
          newFields.push(
            createFieldTextBlock({
              fieldId: f.fieldId,
              label: f.label,
              text: `${f.text} + revisão técnica`,
            }),
          );
        }
      }

      const improvedTitle = baseProposal.title.includes('(Revisada)')
        ? `${baseProposal.title.slice(0, 50)} v2`
        : `${baseProposal.title.slice(0, 60)} (Revisada)`;
      const improvedBody = `${baseProposal.body}\n\nMelhoria sugerida por ${bot.identity.displayName}: cronograma em 2 etapas com validação de entrega${tweakedPriceLabel}.`;

      const propBytes = await packDocument(
        {
          docType: DocType.PROPOSAL,
          authorPub: bot.identity.publicKey,
          seq: 1,
          blocks: [
            createScopeBlock(subject.scope),
            createParentHashBlock(hexToBytes(baseProposal.docIdHex)),
            createTitleBlock(improvedTitle),
            createBodyBlock(improvedBody),
            ...newFields,
            createDeadlineBlock(
              baseProposal.deadlineUnixSeconds ?? Math.floor(nowMs / 1000) + 5 * 86_400,
            ),
            createAuthorNameBlock(bot.identity.displayName),
            createTimestampBlock(nowMs),
          ],
        },
        bot.identity.privateKey,
      );
      await params.store.savePacket(params.communityId, propBytes);
      const propIdHex = bytesToHex(calculateDocId(propBytes));
      const catId = findSubjectCategoryId(subject);

      return {
        id: makeToastId(),
        botName: bot.identity.displayName,
        botPubHex: bot.identity.publicKeyHex,
        archetype: bot.archetype,
        kind: 'improve',
        title: `${bot.identity.displayName} melhorou uma proposta`,
        detail: `Criou versão derivada em "${subject.title}" — veja o comparador (Diff) e o Grafo.`,
        communityId: params.communityId,
        ...(catId ? { categoryId: catId } : {}),
        subjectScope: subject.scope,
        proposalId: propIdHex,
        createdAtMs: nowMs,
      };
    }
  }

  // 4. Apoiar uma proposta que este bot ainda não apoiou (ou trocar apoio)
  const pickTarget = findUnpickedOpenProposal(bot.identity.publicKeyHex, openSubjects, proposals);
  if (pickTarget && (bot.archetype !== 'mediator' || Math.random() < 0.65)) {
    const { subject, proposal } = pickTarget;
    const seq = await params.store.getNextSeq(params.communityId, bot.identity.publicKeyHex);
    const pickBytes = await packDocument(
      {
        docType: DocType.PICK,
        authorPub: bot.identity.publicKey,
        seq,
        blocks: [
          createScopeBlock(subject.scope),
          createPickTargetBlock(hexToBytes(proposal.docIdHex)),
          createAuthorNameBlock(bot.identity.displayName),
          createTimestampBlock(nowMs),
        ],
      },
      bot.identity.privateKey,
    );
    await params.store.savePacket(params.communityId, pickBytes);
    const newCount = proposal.pickCount + 1;
    const quorumInfo =
      subject.deliberationMode === 'QUORUM'
        ? ` (${newCount}/${proposal.requiredVotes} para quórum)`
        : ` (${newCount} apoios)`;
    const catId = findSubjectCategoryId(subject);

    return {
      id: makeToastId(),
      botName: bot.identity.displayName,
      botPubHex: bot.identity.publicKeyHex,
      archetype: bot.archetype,
      kind: 'pick',
      title: `${bot.identity.displayName} apoiou uma proposta`,
      detail: `"${proposal.title}"${quorumInfo}.`,
      communityId: params.communityId,
      ...(catId ? { categoryId: catId } : {}),
      subjectScope: subject.scope,
      proposalId: proposal.docIdHex,
      createdAtMs: nowMs,
    };
  }

  // 5. Conversar na Oficina de um assunto aberto
  const chatSubject = pickRandom(openSubjects);
  if (chatSubject) {
    const workshop = params.workshopsByScope[chatSubject.scope];
    let maxSeq = 0;
    if (workshop) {
      for (const m of workshop.messages) {
        if (m.authorPubHex === bot.identity.publicKeyHex && m.seq > maxSeq) {
          maxSeq = m.seq;
        }
      }
      for (const d of workshop.activeDrafts) {
        if (d.authorPubHex === bot.identity.publicKeyHex && d.seq > maxSeq) {
          maxSeq = d.seq;
        }
      }
    }
    const storedChatPkts = await params.store.getChatPacketsBySubject(chatSubject.scope);
    for (const pkt of storedChatPkts) {
      try {
        const doc = await unpackAndVerifyDocument(pkt);
        if (bytesToHex(doc.authorPub) === bot.identity.publicKeyHex && doc.seq > maxSeq) {
          maxSeq = doc.seq;
        }
      } catch {
        // ignora pacote inválido
      }
    }
    const pool =
      BOT_CHAT_TEMPLATES.find((t) => t.archetype === bot.archetype)?.lines ??
      BOT_CHAT_TEMPLATES[0]!.lines;
    const messageLine = pickRandom(pool) ?? 'Acompanhando o debate por aqui.';
    const relatedProp = proposals.find(
      (p) => p.scope === chatSubject.scope && p.supersededByDocIdHex === null,
    );

    const chatBytes = await packDocument(
      {
        docType: DocType.CHAT_MESSAGE,
        authorPub: bot.identity.publicKey,
        seq: maxSeq + 1,
        blocks: [
          createScopeBlock(chatSubject.scope),
          createBodyBlock(messageLine),
          ...(relatedProp ? [createPickTargetBlock(hexToBytes(relatedProp.docIdHex))] : []),
          createAuthorNameBlock(bot.identity.displayName),
          createTimestampBlock(nowMs),
        ],
      },
      bot.identity.privateKey,
    );
    await params.store.ingestChatPacket(params.communityId, chatBytes);
    const catId = findSubjectCategoryId(chatSubject);

    return {
      id: makeToastId(),
      botName: bot.identity.displayName,
      botPubHex: bot.identity.publicKeyHex,
      archetype: bot.archetype,
      kind: 'chat',
      title: `${bot.identity.displayName} comentou na oficina`,
      detail: `Em "${chatSubject.title}": "${messageLine}"`,
      communityId: params.communityId,
      ...(catId ? { categoryId: catId } : {}),
      subjectScope: chatSubject.scope,
      createdAtMs: nowMs,
    };
  }

  return null;
}
