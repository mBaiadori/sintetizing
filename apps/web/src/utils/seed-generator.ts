import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { BUILTIN_TEMPLATE_CATEGORY_IDS, getTemplatePickScope } from '@sintetizing/domain';
import type { CommunityRecord, LocalIdentity } from '@sintetizing/storage';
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
  createDraftIdBlock,
  createDraftStatusBlock,
  createFieldLinkBlock,
  createFieldSubtitleBlock,
  createFieldTableBlock,
  createFieldTextBlock,
  createFieldValueBlock,
  createInactivityDaysBlock,
  createInviteEndorsementBlock,
  createInvitePolicyBlock,
  createInviteProofBlock,
  createInvtEnabledBlock,
  createInvtOperationBlock,
  createInvtPickActionBlock,
  createInvtUnitsBlock,
  createLawArticleBlock,
  createParentHashBlock,
  createPickTargetBlock,
  createQuorumPctBlock,
  createScopeBlock,
  createSignedInvite,
  createTimestampBlock,
  createTitleBlock,
  DeliberationMode,
  DocType,
  DraftStatus,
  endorseSignedInvite,
  generateEd25519Keypair,
  InvestmentOperation,
  InvestmentPickAction,
  InvitePolicy,
  packDocument,
} from '@sintetizing/wire';

export type SeedScale = 'validation';

export interface SeedCommunityBundle {
  readonly record: CommunityRecord;
  readonly packets: readonly Uint8Array[];
  readonly chatPackets: readonly Uint8Array[];
}

export interface SeedDatasetStats {
  readonly communities: number;
  readonly members: number;
  readonly categories: number;
  readonly subjects: number;
  readonly proposals: number;
  readonly picks: number;
  readonly investments: number;
  readonly chatPackets: number;
  readonly totalPackets: number;
}

export interface SeedDatasetResult {
  readonly bundles: readonly SeedCommunityBundle[];
  readonly stats: SeedDatasetStats;
}

interface SimulatedMember {
  readonly displayName: string;
  readonly publicKey: Uint8Array;
  readonly privateKey: Uint8Array;
  readonly publicKeyHex: string;
  seq: number;
}

const FIRST_NAMES = [
  'Ana',
  'Bruno',
  'Camila',
  'Daniel',
  'Eduarda',
  'Felipe',
  'Gabriela',
  'Henrique',
  'Isabela',
  'João',
  'Karina',
  'Lucas',
  'Mariana',
  'Nathan',
  'Olívia',
  'Pedro',
  'Quintino',
  'Rafael',
  'Sofia',
  'Thiago',
  'Úrsula',
  'Vinícius',
  'Wesley',
  'Yasmin',
  'Zeca',
  'Beatriz',
  'Caio',
  'Débora',
  'Enzo',
  'Fernanda',
  'Gustavo',
  'Helena',
  'Igor',
  'Juliana',
  'Kauã',
  'Larissa',
  'Mateus',
  'Natália',
  'Otávio',
  'Patrícia',
] as const;

const LAST_NAMES = [
  'Silva',
  'Santos',
  'Oliveira',
  'Souza',
  'Pereira',
  'Costa',
  'Rodrigues',
  'Almeida',
  'Nascimento',
  'Lima',
  'Araújo',
  'Fernandes',
  'Carvalho',
  'Gomes',
  'Martins',
  'Rocha',
  'Ribeiro',
  'Alves',
  'Monteiro',
  'Mendes',
  'Barros',
  'Freitas',
  'Barbosa',
  'Pinto',
] as const;

interface ValidationSubjectSpec {
  readonly title: string;
  readonly proposalCount: number;
  readonly mode?: (typeof DeliberationMode)[keyof typeof DeliberationMode];
  readonly deadlineOffsetSec?: number;
  readonly forkChain?: boolean;
  readonly mixedForks?: boolean;
  readonly nearQuorum?: boolean;
}

interface ValidationCategorySpec {
  readonly title: string;
  readonly body: string;
  readonly subjects: readonly ValidationSubjectSpec[];
}

interface ValidationCommunitySpec {
  readonly title: string;
  readonly body: string;
  readonly quorumPct: number;
  readonly inactivityDays: number;
  readonly membersCount: number;
  readonly categories: readonly ValidationCategorySpec[];
  readonly generalSubjects: number;
  readonly includeGovernanceV2?: boolean;
}

const VALIDATION_COMMUNITIES: readonly ValidationCommunitySpec[] = [
  {
    title: 'Validação: Propostas & Diff',
    body: 'Comunidade de teste para validar lista longa (40 propostas), comparação Tese vs Antítese, árvore de forks, modos e prazos.',
    quorumPct: 51,
    inactivityDays: 30,
    membersCount: 35,
    categories: [
      {
        title: 'Teste: Alto Volume',
        body: 'Assunto com 35 propostas (quase 1 por membro), misturando propostas independentes e ramificações.',
        subjects: [
          {
            title: '[Alto Volume] 35 propostas (mistas e derivadas)',
            proposalCount: 35,
            mixedForks: true,
          },
        ],
      },
      {
        title: 'Teste: Regras e Prazos',
        body: 'Valida modo aberto, prazo encerrado e proposta a 1 pick do quórum.',
        subjects: [
          {
            title: '[Modo Aberto] Sem quórum fixo',
            proposalCount: 4,
            mode: DeliberationMode.OPEN,
          },
          {
            title: '[Prazo Encerrado] Votação fechada',
            proposalCount: 3,
            deadlineOffsetSec: -3_600,
          },
          {
            title: '[Quase no Quórum] 1 pick para aprovar',
            proposalCount: 3,
            nearQuorum: true,
          },
        ],
      },
      {
        title: 'Teste: Oficina & Modelos',
        body: 'Chat ativo, rascunhos vivos e modelos comunitários para testar fluxo completo.',
        subjects: [{ title: '[Oficina Ativa] Chat e Rascunhos', proposalCount: 3 }],
      },
      {
        title: 'Infraestrutura',
        body: 'Obras, manutenção urbana, saneamento e energia.',
        subjects: [
          { title: 'Plano de iluminação inteligente', proposalCount: 3 },
          { title: 'Reforma dos espaços compartilhados', proposalCount: 3 },
        ],
      },
    ],
    generalSubjects: 2,
  },
  {
    title: 'Validação: Governança & Investimentos',
    body: 'Comunidade de teste para alteração de estatuto (v2), aportes (.invt) aprovados/pendentes e múltiplas categorias.',
    quorumPct: 60,
    inactivityDays: 45,
    membersCount: 35,
    includeGovernanceV2: true,
    categories: [
      {
        title: 'Economia Local',
        body: 'Orçamento, compras coletivas, incentivos e fundo comum.',
        subjects: [
          { title: 'Orçamento anual participativo', proposalCount: 3 },
          { title: 'Reserva de emergência comunitária', proposalCount: 3 },
        ],
      },
      {
        title: 'Governança',
        body: 'Estatuto, transparência, auditoria e regras de consenso.',
        subjects: [
          { title: 'Protocolo de auditoria aberta', proposalCount: 3 },
          { title: 'Calendário de assembleias mensais', proposalCount: 3 },
        ],
      },
      {
        title: 'Tecnologia',
        body: 'Sistemas digitais, redes mesh, dados abertos e segurança.',
        subjects: [
          { title: 'Expansão da rede comunitária', proposalCount: 3 },
          { title: 'Política de dados e privacidade', proposalCount: 3 },
        ],
      },
    ],
    generalSubjects: 2,
  },
  {
    title: 'Validação: Muitos Membros',
    body: 'Comunidade com alto volume de membros e categorias para validar quórum, barra lateral, busca e grafo.',
    quorumPct: 50,
    inactivityDays: 30,
    membersCount: 45,
    categories: [
      {
        title: 'Mobilidade',
        body: 'Ciclovias, transporte público, acessibilidade e sinalização.',
        subjects: [
          { title: 'Diretrizes de acessibilidade universal', proposalCount: 3 },
          { title: 'Conectividade entre bairros', proposalCount: 3 },
        ],
      },
      {
        title: 'Sustentabilidade',
        body: 'Resíduos, eficiência energética, áreas verdes e água.',
        subjects: [
          { title: 'Programa de energia solar local', proposalCount: 3 },
          { title: 'Sistema de coleta seletiva', proposalCount: 3 },
        ],
      },
      {
        title: 'Educação',
        body: 'Formação contínua, oficinas, mentorias e acervos.',
        subjects: [
          { title: 'Oficinas de capacitação técnica', proposalCount: 3 },
          { title: 'Acervo técnico compartilhado', proposalCount: 3 },
        ],
      },
      {
        title: 'Cultura e Lazer',
        body: 'Eventos, praças, espaços de convivência e esportes.',
        subjects: [{ title: 'Calendário de eventos locais', proposalCount: 3 }],
      },
    ],
    generalSubjects: 2,
  },
];

const SUBJECT_TOPICS = [
  'Plano de iluminação inteligente',
  'Orçamento anual participativo',
  'Protocolo de auditoria aberta',
  'Expansão da rede comunitária',
  'Reforma dos espaços compartilhados',
  'Programa de energia solar local',
  'Diretrizes de acessibilidade universal',
  'Fundo de pick a projetos novos',
  'Calendário de assembleias mensais',
  'Sistema de coleta seletiva',
  'Conectividade para áreas periféricas',
  'Manutenção preventiva de equipamentos',
  'Política de dados e privacidade',
  'Integração com cooperativas vizinhas',
  'Oficinas de capacitação técnica',
  'Reserva de emergência comunitária',
] as const;

const PROPOSAL_PREFIXES = [
  'Modelo incremental em 3 fases',
  'Execução direta por mutirão técnico',
  'Parceria com cooperativas locais',
  'Implementação enxuta com métricas trimestrais',
  'Revisão focada em redução de custos',
] as const;

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
}

function randomSuffix(bytesLen = 2): string {
  const arr = crypto.getRandomValues(new Uint8Array(bytesLen));
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function deterministicPick<T>(items: readonly T[], index: number): T {
  return items[index % items.length]!;
}

/**
 * Gera um conjunto de dados completo e criptograficamente válido (pacotes TLV assinados em Ed25519)
 * para popular comunidades, membros, categorias, assuntos, propostas e picks em grande escala.
 */
export async function generateSeedDataset(params: {
  readonly identity: LocalIdentity;
  readonly scale?: SeedScale;
  readonly nowMs?: number;
  readonly onProgress?: (message: string) => void;
}): Promise<SeedDatasetResult> {
  const baseNow = params.nowMs ?? Date.now();
  const bundles: SeedCommunityBundle[] = [];

  let totalMembers = 0;
  let totalCategories = 0;
  let totalSubjects = 0;
  let totalProposals = 0;
  let totalPicks = 0;
  let totalInvestments = 0;
  let totalChatPackets = 0;
  let totalPackets = 0;

  for (let cIdx = 0; cIdx < VALIDATION_COMMUNITIES.length; cIdx += 1) {
    const commSpec = VALIDATION_COMMUNITIES[cIdx]!;
    const commTitle = commSpec.title;
    const communityId = buildAnchoredCommunityId(
      commTitle,
      params.identity.publicKeyHex,
      randomSuffix(2),
    );
    const commCreatedAt = baseNow - (VALIDATION_COMMUNITIES.length - cIdx) * 86_400_000 * 7;
    const enableInvt = cIdx === 0 || cIdx === 1;

    params.onProgress?.(
      `Gerando comunidade ${cIdx + 1}/${VALIDATION_COMMUNITIES.length}: ${commTitle}...`,
    );

    const packets: Uint8Array[] = [];
    const chatPackets: Uint8Array[] = [];
    const localMember: SimulatedMember = {
      displayName: params.identity.displayName,
      publicKey: params.identity.publicKey,
      privateKey: params.identity.privateKey,
      publicKeyHex: params.identity.publicKeyHex,
      seq: 1,
    };

    const statuteBody = enableInvt
      ? `${commSpec.body}\n\n[Livro .invt] 1 unidade = R$ 100,00 de referência na data do aporte. Em caso de saída ou falecimento, o resgate ou transferência para sucessores ocorre mediante documento .invt aprovado por quórum segundo a regra vigente na data do aporte.`
      : commSpec.body;

    // 1. Genesis .cmnt (local user is founder so they can manage/invite/test everything)
    const genesisBytes = await packDocument(
      {
        docType: DocType.CONFIG,
        authorPub: localMember.publicKey,
        seq: 1,
        blocks: [
          createScopeBlock(communityId),
          createConfigKindBlock(ConfigKind.COMMUNITY),
          createTitleBlock(commTitle),
          createBodyBlock(statuteBody),
          createQuorumPctBlock(commSpec.quorumPct),
          createInactivityDaysBlock(commSpec.inactivityDays),
          createInvitePolicyBlock(InvitePolicy.ANY_ACTIVE_MEMBER),
          ...(enableInvt ? [createInvtEnabledBlock(true)] : []),
          createAuthorNameBlock(localMember.displayName),
          createTimestampBlock(commCreatedAt),
        ],
      },
      localMember.privateKey,
    );
    const genesisDocId = calculateDocId(genesisBytes);
    packets.push(genesisBytes);

    // 2. Membros simulados com chaves Ed25519 próprias e MEMB_JOIN assinado
    const simMembers: SimulatedMember[] = [localMember];
    totalMembers += 1;

    for (let mIdx = 1; mIdx < commSpec.membersCount; mIdx += 1) {
      const kp = await generateEd25519Keypair();
      const firstName = deterministicPick(FIRST_NAMES, mIdx + cIdx * 7);
      const lastName = deterministicPick(LAST_NAMES, mIdx * 3 + cIdx * 5);
      const displayName = `${firstName} ${lastName}`;
      const joinTs = commCreatedAt + mIdx * 60_000;

      const inviter = simMembers[(mIdx - 1) % simMembers.length]!;
      const proofBytes = await createSignedInvite({
        communityId,
        inviterPub: inviter.publicKey,
        inviterPrivateKey: inviter.privateKey,
        issuedAtMs: commCreatedAt + 1_000,
        expiresAtMs: baseNow + 30 * 86_400_000,
        nonce: cIdx * 10_000 + mIdx,
      });

      let endorsementBytes: Uint8Array | null = null;
      if (simMembers.length > COMMUNITY_ADVANCED_DEFAULTS.bootstrapMaxMembers.defaultValue) {
        const endorser = simMembers[mIdx % simMembers.length]!;
        endorsementBytes = await endorseSignedInvite({
          communityId,
          proofBytes,
          endorserPub: endorser.publicKey,
          endorserPrivateKey: endorser.privateKey,
        });
      }

      const joinBytes = await packDocument(
        {
          docType: DocType.MEMB_JOIN,
          authorPub: kp.publicKey,
          seq: 1,
          blocks: [
            createScopeBlock(communityId),
            createInviteProofBlock(proofBytes),
            ...(endorsementBytes ? [createInviteEndorsementBlock(endorsementBytes)] : []),
            createAuthorNameBlock(displayName),
            createTimestampBlock(joinTs),
          ],
        },
        kp.privateKey,
      );
      packets.push(joinBytes);
      simMembers.push({
        displayName,
        publicKey: kp.publicKey,
        privateKey: kp.privateKey,
        publicKeyHex: bytesToHex(kp.publicKey),
        seq: 1,
      });
      totalMembers += 1;
    }

    // 3. Categorias
    const categoryIds: Uint8Array[] = [];
    for (let catIdx = 0; catIdx < commSpec.categories.length; catIdx += 1) {
      const catSpec = commSpec.categories[catIdx]!;
      const author = deterministicPick(simMembers, catIdx + 1);
      author.seq += 1;
      const catScope = `${communityId}/cat-${slugify(catSpec.title)}-${randomSuffix(2)}`;
      const catBytes = await packDocument(
        {
          docType: DocType.CONFIG,
          authorPub: author.publicKey,
          seq: author.seq,
          blocks: [
            createScopeBlock(catScope),
            createConfigKindBlock(ConfigKind.CATEGORY),
            createTitleBlock(catSpec.title),
            createBodyBlock(catSpec.body),
            createAuthorNameBlock(author.displayName),
            createTimestampBlock(commCreatedAt + 3_600_000 + catIdx * 30_000),
          ],
        },
        author.privateKey,
      );
      packets.push(catBytes);
      categoryIds.push(calculateDocId(catBytes));
      totalCategories += 1;
    }

    // 4. Assuntos (por categoria + Geral)
    interface SeededSubject {
      readonly scope: string;
      readonly ts: number;
      readonly spec: ValidationSubjectSpec;
    }
    const subjects: SeededSubject[] = [];
    let sIdxCounter = 0;

    const createSubjectPacket = async (spec: ValidationSubjectSpec, catHash: Uint8Array | null) => {
      const sIdx = sIdxCounter;
      sIdxCounter += 1;
      const subjScope = `${communityId}/${slugify(spec.title).slice(0, 20)}-${randomSuffix(2)}`;
      const author = deterministicPick(simMembers, sIdx + 2);
      author.seq += 1;
      const subjTs = commCreatedAt + 7_200_000 + sIdx * 60_000;
      const mode = spec.mode ?? DeliberationMode.QUORUM;
      const subjDeadlineSec =
        spec.deadlineOffsetSec !== undefined
          ? Math.floor(baseNow / 1000) + spec.deadlineOffsetSec
          : null;

      const blocks = [
        createScopeBlock(subjScope),
        createConfigKindBlock(ConfigKind.SUBJECT),
        ...(catHash ? [createCategoryHashBlock(catHash)] : []),
        createTitleBlock(spec.title),
        createBodyBlock(`Assunto de validação "${spec.title}" na comunidade ${commTitle}.`),
        createDeliberationModeBlock(mode),
        ...(subjDeadlineSec !== null ? [createDeadlineBlock(subjDeadlineSec)] : []),
        createAuthorNameBlock(author.displayName),
        createTimestampBlock(subjTs),
      ];

      const subjBytes = await packDocument(
        {
          docType: DocType.CONFIG,
          authorPub: author.publicKey,
          seq: author.seq,
          blocks,
        },
        author.privateKey,
      );
      packets.push(subjBytes);
      subjects.push({ scope: subjScope, ts: subjTs, spec });
      totalSubjects += 1;
    };

    for (let catIdx = 0; catIdx < commSpec.categories.length; catIdx += 1) {
      const catSpec = commSpec.categories[catIdx]!;
      const catHash = categoryIds[catIdx]!;
      for (const subjSpec of catSpec.subjects) {
        await createSubjectPacket(subjSpec, catHash);
      }
    }

    for (let gIdx = 0; gIdx < commSpec.generalSubjects; gIdx += 1) {
      const topicBase = deterministicPick(SUBJECT_TOPICS, gIdx + cIdx * 3);
      await createSubjectPacket(
        {
          title: `[Geral] ${topicBase} (${cIdx + 1}.${gIdx + 1})`,
          proposalCount: 3,
          ...(gIdx === 0 ? { deadlineOffsetSec: 86_400 * 5 } : {}),
        },
        null,
      );
    }

    // 5. Propostas e Picks (Picks)
    for (let sIdx = 0; sIdx < subjects.length; sIdx += 1) {
      const subj = subjects[sIdx]!;
      const subjectProposalIds: Uint8Array[] = [];
      const proposalCount = subj.spec.proposalCount;
      const nearQuorumRequired = Math.max(
        1,
        Math.ceil((simMembers.length * commSpec.quorumPct) / 100),
      );

      for (let pIdx = 0; pIdx < proposalCount; pIdx += 1) {
        const author = subj.spec.mixedForks
          ? simMembers[pIdx % simMembers.length]!
          : deterministicPick(simMembers, sIdx * 3 + pIdx + 1);
        const propTs = subj.ts + 120_000 + pIdx * 90_000;
        const prefix = deterministicPick(PROPOSAL_PREFIXES, pIdx + sIdx);
        const propTitle = `${prefix} — Opção ${pIdx + 1}`;
        const parentHash = subj.spec.mixedForks
          ? pIdx >= 28
            ? subjectProposalIds[14 + (pIdx - 28)]
            : pIdx >= 14
              ? subjectProposalIds[pIdx - 14]
              : undefined
          : subj.spec.forkChain && pIdx > 0
            ? subjectProposalIds[pIdx === 1 ? 0 : pIdx - 1]
            : !subj.spec.forkChain && pIdx > 0 && pIdx === proposalCount - 1
              ? subjectProposalIds[0]
              : undefined;

        const isForkVariant = parentHash !== undefined;
        const propStructuredBlocks = isForkVariant
          ? [
              createFieldSubtitleBlock({
                fieldId: 'sec-escopo',
                label: 'Escopo e Execução',
              }),
              createFieldTextBlock({
                fieldId: 'txt-resumo',
                label: 'Resumo Executivo',
                text: `Versão sintetizada (${propTitle}) reduzindo custos operacionais e mantendo garantia estendida.`,
              }),
              createFieldValueBlock({
                fieldId: 'val-custo',
                label: 'Orçamento Estimado',
                amountCents: (85 + ((sIdx + pIdx) % 6) * 15) * 10000,
                unit: 'BRL',
              }),
              createFieldTableBlock({
                fieldId: 'tbl-etapas',
                label: 'Cronograma de Entregas',
                columns: ['Fase', 'Duração', 'Responsável'],
                rows: [
                  ['Diagnóstico', '3 dias', 'Comitê Técnico'],
                  ['Execução', '10 dias', 'Fornecedor Local'],
                ],
              }),
              createFieldTextBlock({
                fieldId: 'txt-melhoria',
                label: 'Melhoria desta Síntese',
                text: 'Inclui auditoria comunitária antes da liberação da última parcela.',
              }),
            ]
          : [
              createFieldSubtitleBlock({
                fieldId: 'sec-escopo',
                label: 'Escopo e Execução',
              }),
              createFieldTextBlock({
                fieldId: 'txt-resumo',
                label: 'Resumo Executivo',
                text: `Proposta detalhada (${propTitle}) com cronograma de entregas, responsáveis claros e prestação de contas aberta à comunidade.`,
              }),
              createFieldValueBlock({
                fieldId: 'val-custo',
                label: 'Orçamento Estimado',
                amountCents: (100 + ((sIdx + pIdx) % 6) * 20) * 10000,
                unit: 'BRL',
              }),
              createFieldTableBlock({
                fieldId: 'tbl-etapas',
                label: 'Cronograma de Entregas',
                columns: ['Fase', 'Duração', 'Responsável'],
                rows: [
                  ['Diagnóstico', '5 dias', 'Equipe A'],
                  ['Execução', '14 dias', 'Fornecedor B'],
                ],
              }),
              createFieldLinkBlock({
                fieldId: 'lnk-ref',
                label: 'Referência Técnica',
                url: 'https://sintetize.org/referencias/escopo-base',
              }),
              createLawArticleBlock(
                1,
                'Toda entrega deve ser acompanhada de relatório fotográfico público.',
              ),
            ];

        const propBytes = await packDocument(
          {
            docType: DocType.PROPOSAL,
            authorPub: author.publicKey,
            seq: 1,
            blocks: [
              createScopeBlock(subj.scope),
              ...(parentHash ? [createParentHashBlock(parentHash)] : []),
              createTitleBlock(propTitle),
              createBodyBlock(
                `Proposta (${propTitle}) com blocos estruturados de escopo, orçamento e entregas.`,
              ),
              ...propStructuredBlocks,
              createAuthorNameBlock(author.displayName),
              createTimestampBlock(propTs),
            ],
          },
          author.privateKey,
        );
        const propDocId = calculateDocId(propBytes);
        packets.push(propBytes);
        subjectProposalIds.push(propDocId);
        totalProposals += 1;

        if (subj.spec.nearQuorum) {
          if (pIdx === 0) {
            const needed = Math.max(1, nearQuorumRequired - 1);
            for (let vIdx = 1; vIdx <= needed && vIdx < simMembers.length; vIdx += 1) {
              const voter = simMembers[vIdx]!;
              voter.seq += 1;
              const pickBytes = await packDocument(
                {
                  docType: DocType.PICK,
                  authorPub: voter.publicKey,
                  seq: voter.seq,
                  blocks: [
                    createScopeBlock(subj.scope),
                    createPickTargetBlock(propDocId),
                    createAuthorNameBlock(voter.displayName),
                    createTimestampBlock(propTs + 30_000 + vIdx * 5_000),
                  ],
                },
                voter.privateKey,
              );
              packets.push(pickBytes);
              totalPicks += 1;
            }
          }
        } else {
          // Distribui picks de membros distintos; deixa parte dos assuntos sem voto do usuário local para popular pendências
          const maxSupporters = Math.max(1, Math.floor(simMembers.length * 0.45));
          const targetSupporters =
            pIdx === 0
              ? maxSupporters
              : Math.max(1, Math.floor(maxSupporters * (0.65 / (pIdx + 1))));

          for (let vIdx = 0; vIdx < targetSupporters; vIdx += 1) {
            const memberIdx =
              sIdx % 3 !== 0 && vIdx === 0
                ? simMembers.length - 1
                : (vIdx + sIdx + pIdx) % simMembers.length;
            const voter = simMembers[memberIdx]!;
            if (voter.publicKeyHex === localMember.publicKeyHex && sIdx % 3 !== 0) {
              continue;
            }
            voter.seq += 1;
            const pickBytes = await packDocument(
              {
                docType: DocType.PICK,
                authorPub: voter.publicKey,
                seq: voter.seq,
                blocks: [
                  createScopeBlock(subj.scope),
                  createPickTargetBlock(propDocId),
                  createAuthorNameBlock(voter.displayName),
                  createTimestampBlock(propTs + 30_000 + vIdx * 5_000),
                ],
              },
              voter.privateKey,
            );
            packets.push(pickBytes);
            totalPicks += 1;
          }
        }
      }
    }

    // 6. Proposta de alteração de regras (v2) para testar governança no Feed
    if (commSpec.includeGovernanceV2 && simMembers.length > 2) {
      const proposer = simMembers[1]!;
      proposer.seq += 1;
      const v2Ts = baseNow - 3_600_000;
      const v2Bytes = await packDocument(
        {
          docType: DocType.CONFIG,
          authorPub: proposer.publicKey,
          seq: proposer.seq,
          blocks: [
            createScopeBlock(communityId),
            createConfigKindBlock(ConfigKind.COMMUNITY),
            createParentHashBlock(genesisDocId),
            createTitleBlock(`${commTitle} (v2)`),
            createBodyBlock(
              'Proposta de atualização do quórum padrão para 55% e prazo de inatividade para 45 dias.',
            ),
            createQuorumPctBlock(55),
            createInactivityDaysBlock(45),
            createInvitePolicyBlock(InvitePolicy.ANY_ACTIVE_MEMBER),
            createAuthorNameBlock(proposer.displayName),
            createTimestampBlock(v2Ts),
          ],
        },
        proposer.privateKey,
      );
      const v2DocId = calculateDocId(v2Bytes);
      packets.push(v2Bytes);

      const endorsers = Math.min(4, simMembers.length - 1);
      for (let eIdx = 1; eIdx <= endorsers; eIdx += 1) {
        const endorser = simMembers[eIdx]!;
        endorser.seq += 1;
        const cPickBytes = await packDocument(
          {
            docType: DocType.COMMUNITY_PICK,
            authorPub: endorser.publicKey,
            seq: endorser.seq,
            blocks: [
              createScopeBlock(communityId),
              createPickTargetBlock(v2DocId),
              createAuthorNameBlock(endorser.displayName),
              createTimestampBlock(v2Ts + eIdx * 10_000),
            ],
          },
          endorser.privateKey,
        );
        packets.push(cPickBytes);
        totalPicks += 1;
      }
    }

    // 6.5. Categoria de modelos comunitária, templates com fork e Picks nos modelos
    if (simMembers.length >= 3) {
      const tplCatAuthor = simMembers[1]!;
      tplCatAuthor.seq += 1;
      const tplCatTs = commCreatedAt + 4_500_000;
      const tplCatBytes = await packDocument(
        {
          docType: DocType.CONFIG,
          authorPub: tplCatAuthor.publicKey,
          seq: tplCatAuthor.seq,
          blocks: [
            createScopeBlock(`${communityId}/tpl-cat-prestacao`),
            createConfigKindBlock(ConfigKind.TEMPLATE_CATEGORY),
            createTitleBlock('Prestação de Contas e Manutenção'),
            createBodyBlock(
              'Formulários padrão definidos pela comunidade para auditoria e manutenção recorrente.',
            ),
            createAuthorNameBlock(tplCatAuthor.displayName),
            createTimestampBlock(tplCatTs),
          ],
        },
        tplCatAuthor.privateKey,
      );
      packets.push(tplCatBytes);
      const tplCatIdBytes = calculateDocId(tplCatBytes);
      const tplCatIdHex = bytesToHex(tplCatIdBytes);
      const customTplScope = getTemplatePickScope(communityId, tplCatIdHex);

      const tplAuthorA = simMembers[1]!;
      const tplV1Bytes = await packDocument(
        {
          docType: DocType.PROPOSAL_TEMPLATE,
          authorPub: tplAuthorA.publicKey,
          seq: 1,
          blocks: [
            createScopeBlock(customTplScope),
            createCategoryHashBlock(tplCatIdBytes),
            createTitleBlock('Relatório de Manutenção Preventiva'),
            createBodyBlock('Modelo padrão para registrar vistorias e custos mensais.'),
            createFieldTextBlock({
              fieldId: 'tpl-vistoria-resumo',
              label: 'Resumo da Vistoria',
              text: 'Ex.: Descreva os equipamentos inspecionados e pendências encontradas.',
            }),
            createFieldValueBlock({
              fieldId: 'tpl-vistoria-custo',
              label: 'Custo Total Mensal',
              amountCents: 0,
              unit: 'BRL',
            }),
            createAuthorNameBlock(tplAuthorA.displayName),
            createTimestampBlock(tplCatTs + 60_000),
          ],
        },
        tplAuthorA.privateKey,
      );
      packets.push(tplV1Bytes);
      const tplV1Id = calculateDocId(tplV1Bytes);

      const tplAuthorB = simMembers[2]!;
      const tplV2Bytes = await packDocument(
        {
          docType: DocType.PROPOSAL_TEMPLATE,
          authorPub: tplAuthorB.publicKey,
          seq: 1,
          blocks: [
            createScopeBlock(customTplScope),
            createCategoryHashBlock(tplCatIdBytes),
            createParentHashBlock(tplV1Id),
            createTitleBlock('Relatório de Manutenção com Notas e Checklist'),
            createBodyBlock(
              'Versão aprimorada com checklist de itens e link obrigatório para comprovantes.',
            ),
            createFieldTextBlock({
              fieldId: 'tpl-vistoria-resumo',
              label: 'Resumo da Vistoria',
              text: 'Ex.: Descreva os equipamentos inspecionados e pendências encontradas.',
            }),
            createFieldTableBlock({
              fieldId: 'tpl-vistoria-checklist',
              label: 'Checklist de Itens',
              columns: ['Item', 'Status', 'Observação'],
              rows: [["Ex.: Bomba d'água", 'OK / Reparo', 'Ex.: Pressão normal']],
            }),
            createFieldValueBlock({
              fieldId: 'tpl-vistoria-custo',
              label: 'Custo Total Mensal',
              amountCents: 0,
              unit: 'BRL',
            }),
            createFieldLinkBlock({
              fieldId: 'tpl-vistoria-notas',
              label: 'Pasta com Notas Fiscais',
              url: 'https://exemplo.com/notas-fiscais',
            }),
            createAuthorNameBlock(tplAuthorB.displayName),
            createTimestampBlock(tplCatTs + 120_000),
          ],
        },
        tplAuthorB.privateKey,
      );
      packets.push(tplV2Bytes);
      const tplV2Id = calculateDocId(tplV2Bytes);

      const procCatId = BUILTIN_TEMPLATE_CATEGORY_IDS.PROCUREMENT;
      const procScope = getTemplatePickScope(communityId, procCatId);
      const procCustomTplBytes = await packDocument(
        {
          docType: DocType.PROPOSAL_TEMPLATE,
          authorPub: tplAuthorB.publicKey,
          seq: 1,
          blocks: [
            createScopeBlock(procScope),
            createCategoryHashBlock(hexToBytes(procCatId)),
            createTitleBlock('Contratação Rápida (3 Cotações)'),
            createBodyBlock('Modelo criado pela comunidade exigindo 3 orçamentos comparativos.'),
            createFieldTextBlock({
              fieldId: 'tpl-problema',
              label: 'Problema e Necessidade',
              text: 'Ex.: Descreva o serviço ou compra necessária e o impacto para a comunidade.',
            }),
            createFieldTableBlock({
              fieldId: 'tpl-cotacoes',
              label: 'Comparativo de 3 Cotações',
              columns: ['Fornecedor', 'Valor (BRL)', 'Prazo', 'Garantia'],
              rows: [['Ex.: Fornecedor 1', 'R$ 0,00', '7 dias', '12 meses']],
            }),
            createFieldValueBlock({
              fieldId: 'tpl-orcamento',
              label: 'Teto Aprovado',
              amountCents: 0,
              unit: 'BRL',
            }),
            createAuthorNameBlock(tplAuthorB.displayName),
            createTimestampBlock(tplCatTs + 180_000),
          ],
        },
        tplAuthorB.privateKey,
      );
      packets.push(procCustomTplBytes);
      const procCustomTplId = calculateDocId(procCustomTplBytes);

      const pickLimit = Math.min(5, simMembers.length - 1);
      for (let mIdx = 1; mIdx <= pickLimit; mIdx += 1) {
        const voter = simMembers[mIdx]!;
        voter.seq += 1;
        packets.push(
          await packDocument(
            {
              docType: DocType.PICK,
              authorPub: voter.publicKey,
              seq: voter.seq,
              blocks: [
                createScopeBlock(customTplScope),
                createPickTargetBlock(mIdx === 1 ? tplV1Id : tplV2Id),
                createAuthorNameBlock(voter.displayName),
                createTimestampBlock(tplCatTs + 240_000 + mIdx * 5_000),
              ],
            },
            voter.privateKey,
          ),
        );
        totalPicks += 1;

        voter.seq += 1;
        packets.push(
          await packDocument(
            {
              docType: DocType.PICK,
              authorPub: voter.publicKey,
              seq: voter.seq,
              blocks: [
                createScopeBlock(procScope),
                createPickTargetBlock(procCustomTplId),
                createAuthorNameBlock(voter.displayName),
                createTimestampBlock(tplCatTs + 270_000 + mIdx * 5_000),
              ],
            },
            voter.privateKey,
          ),
        );
        totalPicks += 1;
      }
    }

    // 7. Oficina (.chat): mensagens de debate e rascunhos vivos para os primeiros assuntos
    const chatSubjectLimit = Math.min(4, subjects.length);
    for (let sIdx = 0; sIdx < chatSubjectLimit; sIdx += 1) {
      const subj = subjects[sIdx]!;
      const m1 = deterministicPick(simMembers, sIdx + 1);
      const m2 = deterministicPick(simMembers, sIdx + 2);
      const chatStart = subj.ts + 15_000;

      chatPackets.push(
        await packDocument(
          {
            docType: DocType.CHAT_MESSAGE,
            authorPub: m1.publicKey,
            seq: 1,
            blocks: [
              createScopeBlock(subj.scope),
              createBodyBlock(
                'Alguém já levantou quanto custaria fazer em etapas antes de fecharmos a proposta oficial?',
              ),
              createAuthorNameBlock(m1.displayName),
              createTimestampBlock(chatStart),
            ],
          },
          m1.privateKey,
        ),
        await packDocument(
          {
            docType: DocType.CHAT_MESSAGE,
            authorPub: m2.publicKey,
            seq: 1,
            blocks: [
              createScopeBlock(subj.scope),
              createBodyBlock(
                'Abri um rascunho na Oficina com estimativa de custo e prazo de 10 dias para revisarmos juntos.',
              ),
              createAuthorNameBlock(m2.displayName),
              createTimestampBlock(chatStart + 25_000),
            ],
          },
          m2.privateKey,
        ),
      );

      const draftId = `draft-seed-${sIdx + 1}`;
      chatPackets.push(
        await packDocument(
          {
            docType: DocType.CHAT_DRAFT,
            authorPub: m2.publicKey,
            seq: 1,
            blocks: [
              createScopeBlock(subj.scope),
              createDraftIdBlock(draftId),
              createDraftStatusBlock(DraftStatus.ACTIVE),
              createTitleBlock('Esboço inicial levantado no chat (v1)'),
              createFieldTextBlock({
                fieldId: 'txt-esboco',
                label: 'Escopo preliminar',
                text: 'Versão inicial antes do ajuste sugerido pelos participantes.',
              }),
              createAuthorNameBlock(m2.displayName),
              createTimestampBlock(chatStart + 30_000),
            ],
          },
          m2.privateKey,
        ),
        await packDocument(
          {
            docType: DocType.CHAT_DRAFT,
            authorPub: m2.publicKey,
            seq: 2,
            blocks: [
              createScopeBlock(subj.scope),
              createDraftIdBlock(draftId),
              createDraftStatusBlock(DraftStatus.ACTIVE),
              createTitleBlock('Esboço refinado com entrega em 2 fases'),
              createFieldTextBlock({
                fieldId: 'txt-esboco',
                label: 'Escopo refinado',
                text: 'Consolidado após debate no chat com garantia e prestação de contas por etapa.',
              }),
              createFieldValueBlock({
                fieldId: 'val-esboco',
                label: 'Teto de Custo Combinado',
                amountCents: 920000,
                unit: 'BRL',
              }),
              createAuthorNameBlock(m2.displayName),
              createTimestampBlock(chatStart + 45_000),
            ],
          },
          m2.privateKey,
        ),
      );
      totalChatPackets += 4;
    }

    // 8. Sociedade / Investimentos (.invt) pré-aprovados + 1 pendente para teste imediato
    if (enableInvt && simMembers.length >= 4) {
      const invtQuorumNeeded = Math.ceil((simMembers.length * commSpec.quorumPct) / 100);
      const invtStartTs = commCreatedAt + 14_400_000;

      const seedEntries: ReadonlyArray<{
        readonly author: SimulatedMember;
        readonly operation: number;
        readonly units: number;
        readonly title: string;
        readonly body: string;
        readonly ts: number;
        readonly supportersCount: number;
      }> = [
        {
          author: localMember,
          operation: InvestmentOperation.CONTRIBUTION,
          units: 50,
          title: 'Aporte inicial de capital e equipamentos',
          body: 'Depósito em conta comunitária de R$ 5.000,00 conforme comprovante de transferência (1 unidade = R$ 100,00).',
          ts: invtStartTs,
          supportersCount: invtQuorumNeeded,
        },
        {
          author: simMembers[1]!,
          operation: InvestmentOperation.CONTRIBUTION,
          units: 30,
          title: 'Fresadora CNC para oficina compartilhada',
          body: 'Máquina adquirida e entregue na sede por R$ 3.000,00 conforme nota fiscal nº 4821.',
          ts: invtStartTs + 600_000,
          supportersCount: invtQuorumNeeded,
        },
        {
          author: simMembers[2]!,
          operation: InvestmentOperation.CONTRIBUTION,
          units: 40,
          title: 'Infraestrutura elétrica e bancadas',
          body: 'Instalação trifásica e 4 bancadas industriais avaliadas em R$ 4.000,00 na vistoria coletiva.',
          ts: invtStartTs + 1_200_000,
          supportersCount: invtQuorumNeeded,
        },
        {
          author: simMembers[2]!,
          operation: InvestmentOperation.REDEMPTION,
          units: 20,
          title: 'Resgate parcial acordado em assembleia',
          body: 'Devolução de 20 unidades referente a sobra de material reembolsada ao participante (saldo líquido cai de 40 para 20).',
          ts: invtStartTs + 1_800_000,
          supportersCount: invtQuorumNeeded,
        },
        {
          author: simMembers[3]!,
          operation: InvestmentOperation.CONTRIBUTION,
          units: 25,
          title: 'Inversor solar adicional (em fase de pick)',
          body: 'Equipamento avaliado em R$ 2.500,00 aguardando confirmação dos membros para entrar no cálculo de participação.',
          ts: invtStartTs + 2_400_000,
          supportersCount: Math.max(1, invtQuorumNeeded - 2),
        },
      ];

      for (let idx = 0; idx < seedEntries.length; idx += 1) {
        const item = seedEntries[idx]!;
        const opVal =
          item.operation === InvestmentOperation.REDEMPTION
            ? InvestmentOperation.REDEMPTION
            : InvestmentOperation.CONTRIBUTION;
        const invtBytes = await packDocument(
          {
            docType: DocType.INVESTMENT,
            authorPub: item.author.publicKey,
            seq: 1,
            blocks: [
              createScopeBlock(communityId),
              createTitleBlock(item.title),
              createBodyBlock(item.body),
              createInvtOperationBlock(opVal),
              createInvtUnitsBlock(item.units),
              createAuthorNameBlock(item.author.displayName),
              createTimestampBlock(item.ts),
            ],
          },
          item.author.privateKey,
        );
        const invtDocId = calculateDocId(invtBytes);
        packets.push(invtBytes);
        totalInvestments += 1;

        const isPendingEntry = idx === seedEntries.length - 1;
        const startIdx = isPendingEntry ? 1 : 0;
        const supportersEnd = Math.min(startIdx + item.supportersCount, simMembers.length);
        for (let s = startIdx; s < supportersEnd; s += 1) {
          const voter = simMembers[s]!;
          voter.seq += 1;
          packets.push(
            await packDocument(
              {
                docType: DocType.INVESTMENT_PICK,
                authorPub: voter.publicKey,
                seq: voter.seq,
                blocks: [
                  createScopeBlock(communityId),
                  createPickTargetBlock(invtDocId),
                  createInvtPickActionBlock(InvestmentPickAction.SUPPORT),
                  createAuthorNameBlock(voter.displayName),
                  createTimestampBlock(item.ts + 10_000 + s * 2_000),
                ],
              },
              voter.privateKey,
            ),
          );
          totalPicks += 1;
        }
      }
    }

    totalPackets += packets.length;
    bundles.push({
      record: {
        communityId,
        title: commTitle,
        relays: [],
        createdAtMs: commCreatedAt,
      },
      packets,
      chatPackets,
    });
  }

  return {
    bundles,
    stats: {
      communities: VALIDATION_COMMUNITIES.length,
      members: totalMembers,
      categories: totalCategories,
      subjects: totalSubjects,
      proposals: totalProposals,
      picks: totalPicks,
      investments: totalInvestments,
      chatPackets: totalChatPackets,
      totalPackets,
    },
  };
}
