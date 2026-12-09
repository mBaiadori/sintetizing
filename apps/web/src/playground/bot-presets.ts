import type { MaterialIconName } from '../components/MaterialIcon.js';
import type { BotArchetype } from './types.js';

export interface BotPresetTemplate {
  readonly id: string;
  readonly displayName: string;
  readonly archetype: BotArchetype;
  readonly roleLabel: string;
  readonly bio: string;
}

export interface StarterCategorySpec {
  readonly title: string;
  readonly body: string;
}

export interface StarterSubjectSpec {
  readonly categoryIndex: number;
  readonly title: string;
  readonly body: string;
  readonly proposalTitle: string;
  readonly proposalBody: string;
  readonly proposalValueCents: number;
  readonly proposalUnit: string;
}

export const BOT_ARCHETYPE_META: Readonly<
  Record<BotArchetype, { readonly label: string; readonly icon: MaterialIconName }>
> = {
  builder: { label: 'Propositor', icon: 'edit_note' },
  critic: { label: 'Revisor', icon: 'fork_right' },
  supporter: { label: 'Apoiador', icon: 'pick' },
  mediator: { label: 'Oficina', icon: 'forum' },
};

export const BOT_PRESET_ROSTER: readonly BotPresetTemplate[] = [
  {
    id: 'bot-ana',
    displayName: 'Ana Construtora',
    archetype: 'builder',
    roleLabel: 'Propositora',
    bio: 'Costuma abrir assuntos novos e estruturar propostas iniciais com valores e prazos.',
  },
  {
    id: 'bot-carlos',
    displayName: 'Carlos Revisor',
    archetype: 'critic',
    roleLabel: 'Revisor de Melhorias',
    bio: 'Cria versões melhoradas de propostas existentes e questiona detalhes na oficina.',
  },
  {
    id: 'bot-bia',
    displayName: 'Bia Engajada',
    archetype: 'supporter',
    roleLabel: 'Apoiadora',
    bio: 'Avalia propostas abertas e ajuda a formar quórum ou testar viradas de apoio.',
  },
  {
    id: 'bot-lucas',
    displayName: 'Lucas Mediador',
    archetype: 'mediator',
    roleLabel: 'Mediador na Oficina',
    bio: 'Puxa conversa nos debates da oficina e apoia consensos equilibrados.',
  },
  {
    id: 'bot-sofia',
    displayName: 'Sofia Vizinha',
    archetype: 'supporter',
    roleLabel: 'Participante',
    bio: 'Completa grupos maiores para testar confirmação em dupla e rodízio de convites.',
  },
  {
    id: 'bot-pedro',
    displayName: 'Pedro Técnico',
    archetype: 'critic',
    roleLabel: 'Detalhista',
    bio: 'Sugere ajustes técnicos e alternativas enxutas quando já existe uma proposta.',
  },
];

export const COMMUNITY_PLAYGROUND_DEFAULTS = {
  title: 'Comunidade Treino',
  body: 'Espaço isolado para experimentar regras coletivas, propostas, melhorias e apoios com bots.',
  quorumPct: 51,
  inactivityDays: 30,
};

export const STARTER_CATEGORIES: readonly StarterCategorySpec[] = [
  {
    title: 'Convivência e Regras',
    body: 'Combinados do dia a dia e acordos do grupo.',
  },
  {
    title: 'Infraestrutura e Custos',
    body: 'Orçamentos, manutenção e investimentos compartilhados.',
  },
];

export const STARTER_SUBJECTS: readonly StarterSubjectSpec[] = [
  {
    categoryIndex: 1,
    title: 'Automação do portão principal',
    body: 'Precisamos decidir como modernizar a abertura do portão sem travar o orçamento.',
    proposalTitle: 'Trocar motor e instalar tag veicular',
    proposalBody:
      'Substituição do motor atual por modelo rápido de baixo ruído, com 2 tags por unidade e manutenção de 12 meses.',
    proposalValueCents: 420_000,
    proposalUnit: 'BRL',
  },
  {
    categoryIndex: 0,
    title: 'Horário de silêncio nos fins de semana',
    body: 'Definir um combinado claro para obras e eventos sem gerar conflitos.',
    proposalTitle: 'Silêncio das 22h às 9h (sábados, domingos e feriados)',
    proposalBody:
      'Mantém flexibilidade durante o dia e garante descanso até 9h nos fins de semana.',
    proposalValueCents: 0,
    proposalUnit: 'BRL',
  },
];

export const BOT_SUBJECT_IDEAS: readonly {
  readonly title: string;
  readonly body: string;
  readonly proposalTitle: string;
  readonly proposalBody: string;
  readonly valueCents: number;
}[] = [
  {
    title: 'Iluminação LED nas áreas comuns',
    body: 'Reduzir conta de energia e melhorar segurança noturna nos corredores e entrada.',
    proposalTitle: 'Troca gradual para LED com sensor de presença',
    proposalBody:
      'Instalação em etapas priorizando garagem e hall de entrada com retorno em 8 meses.',
    valueCents: 185_000,
  },
  {
    title: 'Reserva de espaço compartilhado',
    body: 'Evitar choques de agenda e definir regras simples de limpeza pós-uso.',
    proposalTitle: 'Agenda aberta com limite de 1 reserva por mês',
    proposalBody: 'Qualquer membro ativo reserva com 48h de antecedência sem taxa adicional.',
    valueCents: 0,
  },
  {
    title: 'Fundo de reserva para emergências',
    body: 'Criar colchão mínimo para consertos urgentes sem precisar de rateio extra.',
    proposalTitle: 'Aporte mensal de 10% até atingir meta de caixa',
    proposalBody: 'Ao bater o teto combinado, o excedente volta a ser votado em melhorias.',
    valueCents: 150_000,
  },
  {
    title: 'Coleta seletiva e compostagem',
    body: 'Organizar pontos de triagem sem gerar mau cheiro ou acúmulo.',
    proposalTitle: '3 lixeiras identificadas + coleta parceira semanal',
    proposalBody: 'Parceria local sem custo fixo mensal; custo apenas das lixeiras iniciais.',
    valueCents: 68_000,
  },
];

export const BOT_CHAT_TEMPLATES: readonly {
  readonly archetype: BotArchetype;
  readonly lines: readonly string[];
}[] = [
  {
    archetype: 'builder',
    lines: [
      'Estruturei os pontos principais em uma proposta para ficar fácil comparar valores.',
      'Se alguém quiser ajustar o prazo ou reduzir o custo inicial, vale derivar uma melhoria.',
      'Alguém tem outra referência de fornecedor para colocarmos lado a lado?',
    ],
  },
  {
    archetype: 'critic',
    lines: [
      'A ideia base é boa, mas acho que dá para enxugar o custo dividindo em duas etapas.',
      'Ficou faltando detalhar o prazo de garantia — vou subir uma versão revisada para compararmos no diff.',
      'Comparei com a proposta anterior e a diferença principal está no escopo de manutenção.',
    ],
  },
  {
    archetype: 'supporter',
    lines: [
      'Faz sentido para mim. Já registrei meu apoio para ajudar a medir o quórum.',
      'Se ajustarem o prazo de entrega, mudo meu apoio para a versão revisada.',
      'Importante decidir logo antes que o prazo desse assunto feche.',
    ],
  },
  {
    archetype: 'mediator',
    lines: [
      'Pessoal, vale olhar a comparação lado a lado antes de bater o martelo.',
      'Parece que estamos convergindo no objetivo; a dúvida agora é só o orçamento.',
      'Quem ainda não escolheu uma proposta pode apoiar ou sugerir ajuste direto aqui na oficina.',
    ],
  },
];
