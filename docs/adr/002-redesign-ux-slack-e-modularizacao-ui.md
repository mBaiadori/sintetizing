# ADR 002: Redesign de UX (Referência Slack) e Modularização da Camada Web

- **Status:** Aceito
- **Data:** 2026-12-03
- **Referência Canônica:** `system-design/06_INTERFACE.md` e `CONSTRAINTS.md`

---

## 1. Contexto

Testes reais de usabilidade com cidadãos sem perfil técnico evidenciaram atrito cognitivo elevado na camada `apps/web`:

1. **Poluição visual e falta de hierarquia:** Todos os títulos de assuntos e propostas usam negrito fixo (`font-weight: 600`), e listas inteiras são cercadas por bordas ("caixinhas" M3), desperdiçando largura no celular e impedindo que o olho identifique o que realmente exige ação.
2. **Desperdício de espaço com troca de comunidade:** A coluna lateral permanente de bolinhas estilo Discord (`server-rail` em `NavigationRail.tsx` e duplicada em `SubjectsView.tsx`) ocupa espaço nobre para uma ação rara.
3. **Ponto cego de novidades pós-apoio:** Em `CommunityFeedView.tsx`, após apoiar uma proposta, o membro deixa de ser avisado quando surge uma **nova proposta concorrente** no mesmo assunto.
4. **Controles escondidos e telas duplicadas:** Ações primárias (filtros, busca, chat, rascunhos, comparação) estão ocultas em `FloatingPill.tsx` com ícones sem rótulo; além disso, `CommunityFeedView.tsx`, `SubjectsView.tsx` e o modo lista de `WorkspaceColumns.tsx` duplicam listagens semelhantes.
5. **Monólitos difíceis de manter por agentes leves:** `WorkspaceColumns.tsx` atingiu **2.746 linhas** e `components.css` **6.660 linhas**, inviabilizando edições seguras por modelos rápidos/econômicos (ex.: Hydrogen) sem risco de colisão de estado ou quebra de `exactOptionalPropertyTypes`.

---

## 2. Decisões Arquiteturais e de Produto

1. **Zero Mudança no Protocolo (`packages/*` intactos):**
   Toda a evolução ocorre exclusivamente na camada `UI` (`apps/web`), preservando `Wire -> Domain -> Storage -> Network -> UI` e mantendo intactos `SubjectSummaryView`, `ProposalSummaryView`, `PickHistoryEntry` e `CommunityProjection`.

2. **Seletor de Comunidade no Cabeçalho (Fim do `server-rail`):**
   Remover a coluna lateral de ícones de servidor em mobile e desktop. A comunidade ativa passa a ser exibida no cabeçalho superior como botão compacto (`Nome da Comunidade ⌄`), abrindo um _sheet_/menu limpo para alternar ou adicionar comunidade.

3. **Lógica "Abriu, Viu, Está Visto" (`lastSeenMs` sem botão de confirmação):**
   - Persistir localmente em `localStorage` (`sintetize:seen-subjects:v1:<communityId>`) o maior timestamp visto por `subject.scope`.
   - Um assunto aberto entra em **estado de atenção (`isUnreadBold = true`)** em exatamente dois cenários:
     1. **`NEEDS_FIRST_SUPPORT`:** Existem propostas abertas e o membro ainda não apoia nenhuma (`Selo: Falta seu apoio`).
     2. **`HAS_NEW_PROPOSAL`:** O membro já apoia uma proposta no assunto, mas existe outra proposta aberta com `timestampMs > Math.max(myLastPickMs, lastSeenMs)` (`Selo: Nova proposta`).
   - Ao abrir o assunto, `lastSeenMs` é atualizado automaticamente para `Math.max(Date.now(), maxProposalTimestampMs)`. Se o membro preferir a nova proposta, toca em **Apoiar**; se preferir a atual, basta sair da tela — **é proibido criar botão redundante de "Manter meu apoio"**.

4. **Primeira Tela Unificada (`Início`) e Aposentadoria de Telas/Pílulas Duplicadas:**
   - Unificar `Home` (`CommunityFeedView`) e `Assuntos` (`SubjectsView`) em uma única visão inicial inspirada no Slack (`CommunityHomeView.tsx`). Rotas legadas `/c/:id/subjects` redirecionam de forma transparente para `/c/:id/feed`.
   - Exibir **3 pílulas de filtro visíveis e rotuladas no topo**:
     - `Para avaliar (N)` — assuntos em `NEEDS_FIRST_SUPPORT` ou `HAS_NEW_PROPOSAL`, ordenados por urgência real (1º prazo fixo vencendo; 2º proximidade de bater quórum; 3º atividade recente).
     - `Em aberto (N)` — agrupados por **Categorias colapsáveis sem bordas**, exibindo em cada linha o Assunto, a **Proposta Líder** logo abaixo e o gatilho humano do regime (_Data fixa_: `Encerra em X · A/B apoios`; _Quórum_: `Faltam X apoios para aprovar`; _Aberto_: `Líder com X apoios`). Categorias sem novidades podem ficar recolhidas mostrando apenas pendências.
     - `Aprovados (N)` — assuntos com proposta em `CONSENSUS` ou `APPROVED`.
   - Remover `FloatingPill` das telas de lista e de assunto (mantendo-o apenas no canvas 2D de `CommunityGraphView.tsx`).
   - Reduzir `MobileBottomNav.tsx` para **3 ou 4 itens sempre com rótulo textual visível** abaixo do ícone (`Início`, `Governança`, `Mais`).

5. **Palco Consultivo do Assunto (`Propostas` vs. `Conversa`) e Superfície de Documento:**
   - Eliminar bordas de "caixinhas" em listas de assuntos, categorias e mensagens de chat.
   - Reservar moldura/elevação de **"Documento Oficial"** exclusivamente para **Propostas Estruturadas (`.stze`)**.
   - Dividir o cabeçalho do assunto em duas abas explícitas:
     - **`Propostas (N)` (aba padrão ao abrir):** No topo, destaca `LeadingProposalCard` (a proposta mais apoiada, seus campos-chave e CTA claro `Apoiar proposta` / `Apoiada`); abaixo, `ProposalRankedList` com as demais propostas ordenadas por apoios e botão explícito `Comparar` ao lado de cada uma.
     - **`Conversa (N)`:** Chat contínuo sem bordas + rascunhos compartilhados (`SharedDrafts`) unificados como espaço de elaboração informal.

6. **Dicionário Obrigatório da Interface (Zero Jargão Técnico):**

   | Termo Interno (Código)  | Texto Obrigatório na UI (`pt-BR`) |
   | :---------------------- | :-------------------------------- |
   | `Pick` / `Dar pick`     | `Apoiar` / `Apoiar proposta`      |
   | `Picked` / `Pickeds`    | `Apoiada` / `Apoiadas por mim`    |
   | `Sem pick`              | `Falta seu apoio`                 |
   | `Diff`                  | `Comparar` / `Ver diferenças`     |
   | `Fork` / `Ramificar`    | `Propor melhoria`                 |
   | `Quase lá` / `% Quórum` | `Faltam X apoios para aprovar`    |

7. **Decomposição Modular Estrita (< 350 linhas por arquivo novo):**
   Fatiar `WorkspaceColumns.tsx` (2.746 linhas) e os estilos novos em módulos pequenos e independentes para permitir execução paralela ou sequencial em modelos leves (Hydrogen).

---

## 3. Regras Inegociáveis para Modelos Executores (Hydrogen / Subagentes)

Qualquer agente que execute os pacotes abaixo **DEVE** cumprir integralmente:

1. **Proibição de Navegador (`RULE[user_global]`):** Nunca abrir navegador, devtools ou `open`/`curl` para verificar UI. Validar exclusivamente via leitura de código e comandos de terminal.
2. **Tipagem Estrita (`CONSTRAINTS.md`):**
   - Zero `any`, zero `@ts-ignore`, zero `@ts-expect-error`, zero `eslint-disable`, zero `dangerouslySetInnerHTML`.
   - Atenção a `"exactOptionalPropertyTypes": true`: propriedades opcionais que possam receber `undefined` explícito devem ser declaradas como `readonly prop?: Tipo | undefined`.
   - Dados lidos de `localStorage` devem passar por parse seguro `unknown` -> _narrowing_ manual antes do uso.
3. **Ícones Oficiais:** Proibido usar emojis ou caracteres Unicode improvisados. Usar exclusivamente `<MaterialIcon name="..." />` (`apps/web/src/components/MaterialIcon.tsx`).
4. **Limite de Tamanho:** Cada novo componente ou utilitário criado deve ter idealmente entre **120 e 350 linhas** (teto absoluto de 400 linhas).
5. **Validação Obrigatória ao Final de Cada Pacote (WP):**
   ```bash
   pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build
   ```

---

## 4. Plano de Execução Fatiado (Work Packages para o Hydrogen)

Os pacotes abaixo foram desenhados com **fronteiras de arquivos isoladas** e contratos explícitos. Execute na ordem **WP-1 → WP-2 → WP-3 → WP-4 → WP-5** (sendo que WP-2 e WP-3 podem rodar em paralelo após WP-1).

---

### WP-1: Motor Puro de Atenção (`lastSeenMs`), Urgência Humana e Base CSS Modular

- **Objetivo:** Criar toda a lógica pura de triagem/novidade e os arquivos CSS enxutos da nova linguagem visual, sem quebrar nenhuma tela existente ainda.
- **Arquivos a Criar:**
  1. `apps/web/src/utils/subject-attention.ts` (~220 linhas)
  2. `apps/web/src/styles/slack-shell.css` (~200 linhas)
  3. `apps/web/src/styles/home-list.css` (~220 linhas)
  4. `apps/web/src/styles/subject-stage.css` (~260 linhas)
- **Arquivo a Editar (1 linha por import):**
  - `apps/web/src/main.tsx` (importar os 3 novos arquivos CSS após `components.css`).
- **Contrato Obrigatório de `apps/web/src/utils/subject-attention.ts`:**
  ```typescript
  import type {
    CategorySummaryView,
    CommunityProjection,
    ProposalSummaryView,
    SubjectSummaryView,
  } from '@sintetizing/domain';

  export type SubjectAttentionKind =
    | 'NEEDS_FIRST_SUPPORT'
    | 'HAS_NEW_PROPOSAL'
    | 'NO_PROPOSALS_YET'
    | 'UP_TO_DATE'
    | 'DECIDED'
    | 'EXPIRED_NO_WINNER';

  export type HomeFilterTab = 'needs-review' | 'open' | 'approved';

  export interface UrgencyCue {
    readonly tone: 'warning' | 'consensus' | 'primary' | 'neutral';
    readonly label: string;
    readonly sortPriority: number; // Menor número = mais urgente na fila
  }

  export interface EvaluatedSubjectItem {
    readonly subject: SubjectSummaryView;
    readonly categoryId: string;
    readonly categoryTitle: string;
    readonly proposalsRanked: readonly ProposalSummaryView[];
    readonly leadingProposal: ProposalSummaryView | null;
    readonly mySupportedProposal: ProposalSummaryView | null;
    readonly newProposalIdsSinceSeen: ReadonlySet<string>;
    readonly attention: SubjectAttentionKind;
    readonly isUnreadBold: boolean;
    readonly urgency: UrgencyCue;
    readonly lastActivityMs: number;
  }

  export function loadSeenSubjectsMap(communityId: string): Readonly<Record<string, number>>;
  export function markSubjectSeen(
    communityId: string,
    subjectScope: string,
    seenAtMs: number,
  ): Readonly<Record<string, number>>;
  export function evaluateCommunitySubjects(params: {
    readonly projection: CommunityProjection;
    readonly myPubHex: string;
    readonly seenMap: Readonly<Record<string, number>>;
    readonly hiddenDocIds?: ReadonlySet<string> | undefined;
    readonly nowMs?: number | undefined;
  }): readonly EvaluatedSubjectItem[];
  export function filterAndSortHomeSubjects(
    items: readonly EvaluatedSubjectItem[],
    tab: HomeFilterTab,
    searchQuery: string,
  ): readonly EvaluatedSubjectItem[];
  ```
- **Diretrizes CSS nos 3 arquivos novos:**
  - Superfície contínua branca (`--md-sys-color-surface-container-lowest`), **zero bordas em volta de listas**, divisores `1px solid var(--gov-border-subtle)` apenas entre seções de categoria.
  - Classe `.slack-row__title` com `font-weight: 400` por padrão e `.slack-row--unread .slack-row__title` com `font-weight: 600; color: var(--md-sys-color-on-surface)`.
  - Classe `.official-proposal-doc` com borda `1px solid var(--md-sys-color-outline-variant)`, `border-radius: 12px` e variante `--leader` usando `--gov-consensus-container` / `--gov-consensus`.
- **Critério de Pronto (WP-1):** `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build` passando com zero avisos.

---

### WP-2: Cabeçalho com Seletor de Comunidade (`Comunidade ⌄`) e Navegação Enxuta

- **Objetivo:** Eliminar a coluna lateral estilo Discord (`server-rail`) e adicionar rótulos claros na navegação móvel.
- **Arquivos a Criar / Editar:**
  1. **Criar** `apps/web/src/components/CommunitySwitcherSheet.tsx` (~180 linhas): botão de topo estilo Slack (`Nome da Comunidade` + ícone `expand_more`) que abre modal/_bottom sheet_ listando as comunidades do usuário e a ação `+ Entrar ou criar comunidade`.
  2. **Editar** `apps/web/src/components/NavigationRail.tsx`: remover o bloco `<nav className="server-rail">`, integrar `CommunitySwitcherSheet` no `.sidebar-header`, aplicar peso tipográfico semântico na árvore lateral e remover o `FloatingPill` móvel da sidebar (substituído por busca simples no topo da sidebar e botão `+ Novo assunto` inline ao final de cada categoria, igual ao `+ Add channel` do Slack).
  3. **Editar** `apps/web/src/components/MobileBottomNav.tsx`: reduzir para **3 abas com texto visível** abaixo do ícone (`Início`, `Governança`, `Mais`), movendo `Arquivos` para dentro do sheet `Mais` e removendo a aba redundante `Assuntos`.
- **Critério de Pronto (WP-2):** Zero referências visuais a `server-rail` na renderização ativa; alvos de toque mínimos de `48x48px`; todos os 5 comandos de verificação passando.

---

### WP-3: Nova Tela Inicial Unificada (`CommunityHomeView.tsx`)

- **Objetivo:** Substituir `CommunityFeedView.tsx` e `SubjectsView.tsx` pela primeira tela estilo Slack, limpa, sem caixinhas e com filtros visíveis no topo.
- **Arquivos a Criar / Editar:**
  1. **Criar** `apps/web/src/components/CommunityHomeView.tsx` (~320 linhas):
     - Cabeçalho compacto integrando `CommunitySwitcherSheet` (mobile) + botão de busca rápida no topo direito.
     - Alerta compacto de governança caso `pendingConfigs.length > 0`.
     - Faixa fixa de **3 pílulas rotuladas** logo abaixo do cabeçalho:
       - `Para avaliar (N)` _(selecionada inicialmente quando `N > 0`, senão abre em `Em aberto`)_
       - `Em aberto (N)`
       - `Aprovados (N)`
     - Em `Para avaliar` e `Aprovados`: lista fluida plana ordenada por `filterAndSortHomeSubjects`, exibindo Categoria discreta, Título (negrito só se `isUnreadBold`), selo `Falta seu apoio` ou `Nova proposta`, título da **Proposta Líder** na sublinha e gatilho humano (`urgency.label`).
     - Em `Em aberto`: seções colapsáveis por Categoria (estilo `Channels >` do Slack). Quando uma categoria está recolhida, ainda exibe abaixo dela eventuais assuntos com `isUnreadBold === true` (comportamento _Unreads_ do Slack) e linha `+ Novo assunto` leve ao final quando expandida.
     - Botão primário `+` no canto inferior direito para criar novo assunto rapidamente.
  2. **Editar** `apps/web/src/App.tsx` e `apps/web/src/utils/router.ts`: conectar `CommunityHomeView` na rota `feed` e fazer `/c/:id/subjects` redirecionar para `feed` mantendo compatibilidade de URLs antigas.
- **Critério de Pronto (WP-3):** Usuário vê imediatamente o que falta apoiar, o que recebeu nova proposta e qual proposta lidera cada assunto sem abrir gavetas de filtro; todos os 5 gates passando.

---

### WP-4: Decomposição do Monólito `WorkspaceColumns.tsx` no Novo Palco do Assunto

- **Objetivo:** Quebrar `WorkspaceColumns.tsx` (2.746 linhas) em subcomponentes pequenos (< 320 linhas cada), evidenciando a diferença entre **Proposta Estruturada** e **Conversa Contínua** e aplicando o `markSubjectSeen` automático.
- **Arquivos a Criar em `apps/web/src/components/subject/`:**
  1. `LeadingProposalCard.tsx` (~220 linhas): renderiza a proposta mais apoiada como **Documento Oficial** destacado (selo `Mais apoiada` / `Aprovada`, resumo dos campos principais como valor/prazo, barra de progresso para o quórum e botão explícito `Apoiar proposta` ou estado `Apoiada por você`, mais ações `Ver documento completo` e `Propor melhoria`).
  2. `ProposalRankedList.tsx` (~250 linhas): lista as demais propostas ativas ordenadas por `pickCount`, marcando com selo `Nova proposta` aquelas presentes no snapshot inicial de `newProposalIdsSinceSeen` ao abrir a tela, com botões claros `Comparar` (contra a líder ou contra a apoiada pelo membro) e `Apoiar`.
  3. `ProposalDetailDrawer.tsx` (~270 linhas): gaveta/modal de leitura integral dos campos estruturados (`ProposalFieldsRenderer`), apoiadores (`SupportersCollapsible`), compartilhamento e comparação (`ProposalDiffPanel`).
  4. `ProposalComposerDrawer.tsx` (~300 linhas): formulário isolado para criar nova proposta ou propor melhoria (_fork_) a partir de uma proposta existente ou modelo (`TemplateSelectorBar`).
  5. `SubjectStageView.tsx` (~290 linhas): casca enxuta do assunto:
     - Dispara `markSubjectSeen` ao montar/receber propostas do assunto (capturando em `useRef` quais propostas eram novas na entrada para manter o selo `Nova proposta` visível durante aquela visita sem exigir clique para limpar).
     - Cabeçalho limpo com botão voltar (`Início`), título do assunto, linha consultiva da regra (`urgency.label`) e **2 abas fixas e visíveis**: `Propostas (N)` | `Conversa (M)`.
     - Na aba `Propostas`: exibe `LeadingProposalCard` + `ProposalRankedList` + botão `+ Nova proposta` (ou estado vazio convidativo `Sem propostas ainda · Propor solução`).
     - Na aba `Conversa`: renderiza `SubjectWorkshopPanel` (mensagens contínuas sem bordas + rascunhos compartilhados). No desktop largo (`>= 1200px`), permite opcionalmente manter `Conversa` aberta em coluna lateral limpa sem `FloatingPill`.
- **Editar** `apps/web/src/App.tsx`: substituir o uso de `WorkspaceColumns` por `SubjectStageView` (e redirecionar `/workspace` sem assunto selecionado para `feed` ou modal de criação de assunto).
- **Critério de Pronto (WP-4):** Nenhum arquivo em `components/subject/` ultrapassa 350 linhas; zero uso de `FloatingPill` no palco do assunto; tradução 100% em português cidadão; todos os 5 gates passando.

---

### WP-5: Limpeza de Código Legado, Remoção de CSS Órfão e Atualização do Grafo

- **Objetivo:** Remover arquivos mortos após a migração completa, enxugar `components.css` e atualizar o grafo arquitetural do repositório.
- **Ações:**
  1. Remover componentes substituídos sem importadores restantes (`WorkspaceColumns.tsx`, `CommunityFeedView.tsx`, `SubjectsView.tsx`, e `PickButton.tsx` caso substituído pelo novo botão textual `Apoiar` — ou atualizar `PickButton.tsx` para usar rótulo `Apoiar` / `Apoiada` em vez de jargão `Pick`).
  2. Verificar que `FloatingPill.tsx` permanece importado exclusivamente por `CommunityGraphView.tsx`.
  3. Remover de `apps/web/src/styles/components.css` os blocos mortos `.server-rail`, `.subjects-server-rail`, `.feed-icon-grid`, `.feed-icon-tile` e `.fork-tree__*` não utilizados.
  4. Executar a bateria completa de validação e atualizar o grafo AST:
     ```bash
     pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build
     graphify update .
     ```
- **Critério de Pronto (WP-5):** Build limpo, bundle web menor, zero código morto, zero erros de lint/tipos/formatação/testes e `graphify-out/` atualizado.

---

## 5. Consequências

- **Positivas:**
  - Redução drástica da carga cognitiva para usuários leigos ("pegar na mão" sem manual).
  - Fim do ponto cego quando surgem novas propostas em assuntos já apoiados, sem exigir cliques burocráticos de confirmação.
  - Diferenciação visual imediata entre bate-papo contínuo e proposta oficial estruturada.
  - Substituição de um monólito de 2.746 linhas por componentes coesos (< 350 linhas), viabilizando manutenção rápida e barata por modelos leves (Hydrogen).
- **Trade-offs Aceitos:**
  - A árvore gráfica de ramificações (`fork-tree` tracejada) deixa de poluir a lista principal do assunto; o parentesco entre propostas passa a ser informado como metadado textual leve (`Melhoria sobre "..."`) com acesso direto pelo botão `Comparar`.
