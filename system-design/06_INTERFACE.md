# RFC-006: Interface, Cognitive UX & Delivery Architecture

**Documento:** `system-design/06_INTERFACE.md`  
**Status:** Canonical / Living Document  
**Tipo:** System Design Document (UI/UX & Delivery Spec)  
**Autor:** Projeto Sintetize Core Team  
**Última Atualização:** 2026-12-03

---

## 1. Visão Geral e Filosofia de Design

O módulo **Interface** é a ponte entre a arquitetura distribuída de alta segurança e a vida cotidiana do cidadão comum.

O maior fracasso da tecnologia de governança até hoje foi a **hostilidade cognitiva**: forçar pessoas normais (moradores de prédio, agricultores, aposentados) a lidar com termos impenetráveis ou interfaces que exigem explicação prévia.

### 1.1. O Princípio da Transparência Invisível e "Pegar na Mão"

- Toda a segurança criptográfica de ponta roda nos bastidores;
- A interface elimina qualquer dialeto técnico do protocolo (`Pick`, `Picked`, `Sem pick`, `Diff`, `Fork`, `Superseded`, `Hash`) na camada humana:
  - Em vez de _"Dar pick / Sem pick"_, a tela diz: **`Apoiar` / `Apoiada` / `Falta seu apoio`**;
  - Em vez de _"Diff universal"_, a tela diz: **`Comparar`** / **`Ver diferenças`**;
  - Em vez de _"Fork de proposta"_, a tela diz: **`Propor melhoria`**;
  - Em vez de _"75% de quórum (17/20)"_, a tela destaca a ação coletiva: **`Faltam 3 apoios para aprovar`**.

### 1.2. Velocidade de Sessão (_Session Velocity_ — Referência Slack / WhatsApp)

No celular, o cidadão abre o aplicativo em janelas curtas querendo responder sem esforço a uma única pergunta: **_"O que mudou e o que depende de mim agora?"_**

- **Zero cliques de confirmação desnecessários ("Abriu, viu, está visto"):** Se um assunto que o cidadão já apoiou recebe uma nova proposta, ele acende como novidade. Ao abrir o assunto e visualizar/comparar, a leitura é registrada automaticamente (`lastSeenMs` local): se preferir a nova proposta, basta tocar em **Apoiar**; se preferir manter a atual, basta sair da tela sem precisar tocar em nenhum botão extra.
- **Seletor de Comunidade sem Desperdício de Tela:** Como o cidadão raramente alterna de comunidade, é proibido reservar colunas laterais permanentes de ícones estilo Discord (`server-rail`). A comunidade ativa fica ancorada de forma compacta no cabeçalho superior (`Nome da Comunidade ⌄`), abrindo a troca apenas sob demanda.

```mermaid
flowchart TD
    classDef ui fill:#f5f3ff,stroke:#6366f1,stroke-width:2px,color:#3730a3;

    subgraph InterfaceModel ["Interface Architecture"]
        direction TB
        subgraph CoreExperience ["Camada de Experiência"]
            UX["UX (Zero Carga Cognitiva, Session Velocity & Vocabulário Cidadão)"]
            UI["UI (Superfícies Lisas, Negrito Semântico & Documento Elevado)"]
            DELIVERY["Delivery (PWA Soberano Instalável & Offline)"]
        end

        subgraph DecisionFlow ["Linha Principal Consultiva"]
            HOME["Início Unificado (Para Avaliar, Em Aberto por Categorias, Aprovados)"]
            STAGE["Palco do Assunto (Aba Propostas Oficial vs. Aba Conversa Fluida)"]
        end

        CoreExperience --> HOME --> STAGE
    end
    class InterfaceModel,CoreExperience,DecisionFlow,UX,UI,DELIVERY,HOME,STAGE ui;
```

---

## 2. Especificação Técnica dos Componentes de Interface

### 2.1. Hierarquia Visual, Superfícies e Ergonomia Cognitiva

1. **Negrito como Estado Semântico (Nunca como Decoração Estática):**
   - Títulos de assuntos e propostas usam **negrito (`font-weight: 600`) e cor primária (`--md-sys-color-on-surface`) exclusivamente quando exigem avaliação do membro** (assunto aberto ainda sem apoio do membro, ou com nova proposta criada após o último voto e após a última visita `lastSeenMs`).
   - Itens já avaliados e sem novidades usam **peso regular (`font-weight: 400`)** e contraste calmo, permitindo que o olho encontre pendências instantaneamente.

2. **Assimetria Intencional de Superfície (Fim das "Caixinhas"):**
   - **Navegação, Categorias, Listas de Assuntos e Chat Contínuo:** Operam em superfície contínua (`--md-sys-color-surface-container-lowest`), **sem bordas ao redor de listas ou linhas individuais**. O agrupamento é feito por espaçamento vertical, indentação limpa e divisores horizontais finos (`1px`) apenas entre grandes seções.
   - **Propostas Estruturadas (`.stze`):** São os **únicos** elementos de conteúdo que recebem container de **"Documento Oficial"** (borda sutil `--md-sys-color-outline-variant` / superfície tonal), deixando evidente a diferença entre conversa informal e proposta vinculante.

3. **Visibilidade Direta de Controles (Sem Pílulas Flutuantes Ocultas em Listas):**
   - Ações essenciais de listagem e deliberação nunca ficam escondidas atrás de pílulas flutuantes de ícones sem rótulo (`FloatingPill` fica restrito a controles de zoom/canvas em visualizações gráficas 2D):
     - **Filtros da tela inicial:** Pílulas rotuladas visíveis no topo (`Para avaliar`, `Em aberto`, `Aprovados`);
     - **Separação dentro do assunto:** Abas rotuladas fixas no cabeçalho do assunto (`Propostas` | `Conversa`);
     - **Comparação:** Botão textual `Comparar` direto na linha da proposta;
     - **Criação:** Botão primário explícito (`+`) no canto inferior direito (mobile) ou cabeçalho (desktop);
     - **Navegação inferior mobile:** Máximo de 3 a 4 itens, **sempre com rótulo de texto visível** abaixo do ícone.

4. **Área de Toque Inegociável:** Todo botão, linha acionável ou aba respeita dimensão mínima de **$48 \times 48\text{ dp}$** (`.gov-touch-target`, superando o piso WCAG de $44 \times 44\text{ px}$).

### 2.2. Sistema de Design Semântico (Google Material Design 3 Enxuto)

A interface preserva os tokens cromáticos, tipográficos e de acessibilidade **WCAG 2.1 AA** do Material Design 3, descartando o excesso de molduras (_card-itis_):

- **Tipografia Oficial:** Família `Roboto` seguindo escala clara de pesos (`400` para itens em dia e corpo de leitura; `500` para rótulos e controles; `600` exclusivo para pendências/novidades e cabeçalhos ativos), com `font-variant-numeric: tabular-nums` em contadores, datas e valores monetários;
- **Ícones Oficiais (Zero ícones de texto ou emojis):** Biblioteca `Material Symbols Rounded` empacotada localmente para funcionamento 100% offline no PWA. É proibido o uso de emojis ou símbolos de texto improvisados na interface;
- **Superfícies Calmas:**
  - `--md-sys-color-surface: #F7F9FC` (fundo estrutural);
  - `--md-sys-color-surface-container: #EEF2F6` (agrupamento sutil e destaque tonal neutro);
  - `--md-sys-color-surface-container-lowest: #FFFFFF` (superfície principal contínua de listas e leitura);
- **Paleta Semântica Tonal Suave (`.gov-*`):**
  - **Azul Ardósia Institucional (`--gov-primary: #365B77` / container `#D1E4F5`):** Ações diretas, foco, selo de `Nova proposta` e identidade;
  - **Verde Sálvia Consenso (`--gov-consensus: #265D40` / container `#E3F2E9`):** Proposta líder consolidada, metas atingidas, decisões aprovadas e adições na comparação;
  - **Terracota Suave Exclusão (`--gov-removal: #8F362C` / container `#FBEAE7`):** Prazos expirados sem aprovação ou trechos removidos na comparação;
  - **Âmbar Areia Atenção (`--gov-warning: #785300` / container `#FEF3DC`):** Contagem regressiva de prazos próximos do encerramento.

### 2.3. Delivery Soberano (PWA sem App Stores)

- **Independência de Apple e Google:** Entregue via Progressive Web App moderno (`manifest.webmanifest`), instalável via QR Code, sem taxas de loja e com atualizações diretas;
- **Cache Offline Persistente:** Assets estáticos e fontes/ícones locais em cache via Service Worker para abertura imediata mesmo sem sinal.

### 2.4. Regimes de Assunto e Estrutura Consultiva

Os três regimes suportados pelo domínio são traduzidos em **gatilhos humanos de aprovação** na linha do assunto, sem exigir que o cidadão filtre por regras técnicas:

| Regime do Assunto                                  | Exibição Humana na Lista e no Topo do Assunto                                | Prioridade em `Para avaliar`                    |
| :------------------------------------------------- | :--------------------------------------------------------------------------- | :---------------------------------------------- |
| **Com data fixa** (`deadlineUnixSeconds !== null`) | `Encerra amanhã · 14/20 apoios` (destaque âmbar na reta final)               | **1ª prioridade** (urgência temporal)           |
| **Com quórum sem data** (`QUORUM`, sem prazo)      | `Faltam 3 apoios para aprovar` (`17/20`)                                     | **2ª prioridade** (proximidade de bater a meta) |
| **Aberto / Contínuo** (`OPEN`, sem prazo)          | `Líder com 18 apoios` (acende em negrito apenas quando recebe proposta nova) | **3ª prioridade** (novas propostas recentes)    |

Dentro de cada assunto (`Categorias → Assuntos → Síntese Comparativa de Propostas`):

- **Aba `Propostas` (Padrão Consultivo):** Destaca no topo o **Documento da Proposta Mais Apoiada** (com campos essenciais, progresso e CTA direto `Apoiar proposta` / `Apoiada por você`), seguido pelas demais propostas ordenadas por apoios com botão `Comparar` lado a lado;
- **Aba `Conversa` (Oficina de Bastidor):** Reúne o chat contínuo sem bordas (`.chat`) e os rascunhos compartilhados em construção (`SharedDrafts`), evitando que debates informais poluam a mesa de votação.

---

## 3. Contratos de Estado da Interface (ViewModels)

```typescript
export type SubjectAttentionKind =
  | 'NEEDS_FIRST_SUPPORT' // Tem propostas abertas e o membro ainda não apoiou nenhuma
  | 'HAS_NEW_PROPOSAL' // Membro já apoiou, mas surgiu proposta após seu voto e após lastSeenMs
  | 'NO_PROPOSALS_YET' // Assunto aberto ainda aguardando a 1ª proposta oficial
  | 'UP_TO_DATE' // Membro já avaliou/apoiou e não há propostas novas não vistas
  | 'DECIDED' // Aprovado por quórum ou encerrado com proposta vencedora
  | 'EXPIRED_NO_WINNER'; // Encerrado sem atingir meta

export type HomeFilterTab = 'needs-review' | 'open' | 'approved';

export interface UrgencyCueViewModel {
  readonly tone: 'warning' | 'consensus' | 'primary' | 'neutral';
  readonly label: string; // Ex.: "Encerra em 6h", "Faltam 2 apoios para aprovar", "Líder com 12 apoios"
}

export interface HomeSubjectRowViewModel {
  readonly subjectScope: string;
  readonly categoryId: string;
  readonly categoryTitle: string;
  readonly title: string;
  readonly attention: SubjectAttentionKind;
  readonly isUnreadBold: boolean; // true apenas em NEEDS_FIRST_SUPPORT ou HAS_NEW_PROPOSAL
  readonly newProposalsSinceSeenCount: number;
  readonly leadingProposalTitle: string | null;
  readonly leadingPickCount: number;
  readonly requiredVotes: number;
  readonly isSupportedByMe: boolean;
  readonly urgency: UrgencyCueViewModel;
}
```
