# RFC-013: Organização Incremental em Árvore (`parent`), Curadoria por Pick e Poda de Categorias

**Documento:** `system-design/13_TAXONOMY_AND_ORGANIZATION.md`  
**Status:** Proposed / Architecture RFC (Aguardando aprovação de schema TLV para implementação)  
**Tipo:** System Design Document (Product, Protocol & Domain Spec)  
**Baseado em:** `00_OVERVIEW.md`, `01_COMMUNITY.md`, `07_COMMUNITY_PROTOCOL_AND_SYNC.md`, `08_TLV_DOCUMENT_TYPES.md`, `11_EPOCHS_AND_CURATION.md`  
**Última Atualização:** 2026-12-13

---

## 1. Objetivo e Princípios de Produto

Permitir que comunidades (de pequenos condomínios a federações universitárias com múltiplos níveis de conhecimento) criem e reorganizem livremente suas **Categorias de Assuntos** e **Categorias de Modelos (`Templates`)** em estrutura hierárquica (`parent`), sem quebrar votações em andamento, histórico de propostas, vínculos de chat/mídia ou links compartilhados.

### Princípios Inegociáveis

1. **Desacoplamento total entre Organização e Deliberação:** Assuntos, propostas, apoios (`Picks`), execuções, chat e mídias são vinculados exclusivamente à **identidade do Assunto**. A árvore de categorias funciona como uma **camada de indexação e visualização** acima dos assuntos.
2. **Identidade fixa vs. Metadados mutáveis:** Toda categoria nasce com uma identidade única imutável. Nome, descrição e posição na árvore (`parent`) evoluem por eventos incrementais vinculados a essa identidade.
3. **Sem bloqueio na criação, com curadoria coletiva na reorganização:** Criar uma pasta nova não trava quem está abrindo um assunto; alterar ou reorganizar o que já existe segue um fluxo único e transparente por **Pick** (Opção B).
4. **Visão oficial única dentro da comunidade, autonomia entre comunidades:** Dentro de uma comunidade, todos convergem para a mesma árvore oficial vigente (com pré-visualização de sugestões em aberto). Em **Sociedades e Federações**, cada comunidade participante pode mapear assuntos federados dentro da sua própria árvore local.

---

## 2. Escopo e Modelo Unificado de Árvore

- **Modelo homogêneo recursivo:** Não há níveis rígidos no protocolo (como "Área → Departamento → Tópico"). Toda categoria possui um ponteiro opcional de `parent`:
  - `parent = null`: categoria raiz;
  - `parent = <categoryId>`: subcategoria aninhada dentro da categoria-pai.
- **Mesmo contrato para Assuntos e Templates:** Tanto as categorias de assuntos quanto as categorias de modelos (`Templates`) compartilham exatamente a mesma semântica de árvore (`parent`), governança por Pick e poda por inatividade.
- **Profundidade:** O protocolo aceita profundidade arbitrária para atender taxonomias extensas (ex.: ~6 níveis em redes científicas/universitárias), enquanto a interface aplica um **guardrail visual** (recomendando até 2–3 níveis no dia a dia e limitando a criação na UI a um teto prático de ~6 níveis para evitar labirintos de navegação).

---

## 3. Regras de Governança: Opção B (Pura por `Pick` + Quórum em `%`)

### 3.1. Parâmetros Configuráveis no Estatuto (`.cmnt`)

A comunidade configura no próprio estatuto (com evolução via governança):

| Parâmetro                         | Padrão Inicial (_Cold Start_)                            | Finalidade                                                                                                                                                                                                                                          |
| :-------------------------------- | :------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Quórum organizacional (`%`)**   | **`15%`** dos membros ativos efetivos ($M_{\text{eff}}$) | Limiar mínimo de apoios para aprovar reorganizações de terceiros, renomeações, aninhamentos e absorções. Em comunidades com apenas o fundador, o piso efetivo é 1; com 2+ membros ativos, aplica-se `ceil(M_eff * pct / 100)` com piso de 2 apoios. |
| **Cota organizacional por época** | **Conservadora (ex.: `10` ações/época por membro)**      | Cinto de segurança anti-flood/anti-invasão configurável pela comunidade (podendo ser ampliado para valores altos em comunidades de alta confiança).                                                                                                 |

### 3.2. Tabela de Permissões e Fluxo por Ação

| Ação                                              | Regra de Aprovação                                                                                                        | Comportamento Imediato na Interface                                                                                                                                 |
| :------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Criar nova categoria / subcategoria**           | **1 apoio automático do criador** (zero bloqueio), dentro da cota por época.                                              | Aparece imediatamente na árvore com selo discreto de _"Nova"_, já permitindo criar assuntos e propostas lá dentro na mesma hora.                                    |
| **Classificar Assunto / Template na criação**     | **Autor define na abertura** (imediato).                                                                                  | O assunto nasce imediatamente na pasta escolhida.                                                                                                                   |
| **Mover próprio Assunto** _(enquanto aberto)_     | **Autor do assunto** move livremente (imediato).                                                                          | Atualiza a posição sem esperar terceiros, permitindo corrigir erros de publicação.                                                                                  |
| **Mover Assunto de terceiro**                     | **Sugestão com Pick — exige `15%`** (ou `%` configurada no `.cmnt`).                                                      | O assunto permanece na pasta atual; exibe aviso claro de sugestão (_"Sugerido mover para X — [Pré-visualizar] [Apoiar]"_). Ao bater o quórum, move automaticamente. |
| **Envolver / Mover Categoria inteira (`parent`)** | **Sugestão com Pick — exige `15%`** _(exceção: criador move livremente enquanto a pasta só tiver conteúdo dele próprio)._ | A árvore atual permanece intacta até bater o quórum; todos os assuntos da categoria movida acompanham em bloco sem serem editados.                                  |
| **Renomear Categoria**                            | **Sugestão com Pick — exige `15%`** _(mesma exceção acima para pasta recém-criada apenas do autor)._                      | Atualiza o rótulo sem afetar nenhum assunto, voto ou link existente.                                                                                                |
| **Absorver / Redirecionar pasta duplicada**       | **Sugestão com Pick — exige `15%`**.                                                                                      | Mapeia uma pasta duplicada para a pasta principal; todos os assuntos apontando para a absorvida passam a ser exibidos na principal.                                 |

---

## 4. Mecânica de Picks e Resolução de Conflitos P2P

### 4.1. Escopo Independente por Alvo

- Os apoios organizacionais **não usam um único Pick global** para a comunidade inteira: eles são independentes **por alvo** (_posição de um Assunto_ ou _estado/parent de uma Categoria_).
- Um membro pode apoiar livremente sugestões em alvos diferentes ao mesmo tempo.
- Quando há **duas ou mais sugestões concorrentes sobre o mesmo alvo** (ex.: mover o Assunto X para `Financeiro` vs. mover para `Jurídico`), o Pick do membro **migra automaticamente** ao escolher outra opção — idêntico ao comportamento de Picks em propostas.

### 4.2. Critério de Vencedor e Estabilidade

- Uma sugestão pendente entra em vigor quando atinge o **quórum percentual configurado** e possui **mais apoios ativos do que qualquer alternativa concorrente aberta** para o mesmo alvo.
- Em caso de **empate**, preserva-se o estado vigente atual (ou a sugestão mais antiga em caso de criação simultânea), evitando oscilações na rede.

### 4.3. Invariantes Determinísticas em Rede Assíncrona

1. **Quebra automática de ciclos (`A → B → A`):** Se pacotes offline concorrentes formarem um ciclo na relação `parent`, o motor detecta o ciclo na projeção e quebra o elo mais recente/conflitante, promovendo o nó afetado para o nível raiz seguro.
2. **Tolerância a pacotes fora de ordem (órfãos):** Se uma subcategoria sincronizar antes da sua categoria-pai, ela e seus assuntos são exibidos temporariamente na raiz (`Geral`), encaixando-se automaticamente no ramo correto assim que o pacote-pai chegar.
3. **Imutabilidade de regras de deliberação:** Eventos organizacionais jamais alteram prazos (`deadline`), modo de deliberação, quórum do assunto, conteúdo de propostas ou contagem de votos.

---

## 5. Requisitos de Interface (Clareza para o Usuário)

Como a **Opção B** exige que reorganizações de terceiros aguardem o quórum percentual (`15%`), a clareza visual é requisito obrigatório para evitar frustração:

1. **Feedback explícito ao sugerir:** Ao tentar mover um assunto de outro membro, renomear ou aninhar uma pasta consolidada, a UI informa claramente: _"Sugestão enviada para aprovação da comunidade (1 de X apoios necessários — 15%)"_, em vez de dar a falsa impressão de que mudou para todos.
2. **Sinalização contextual sem poluir a árvore:** A árvore oficial mantém uma única estrutura estável para facilitar a conversa entre membros. Itens com sugestões abertas mostram um indicador discreto (ex.: badge com contagem de apoios), e pastas com 0 apoios de terceiros podem ser filtradas/recolhidas quando o volume crescer.
3. **Pré-visualização antes do Pick:** Qualquer membro pode clicar em **"Pré-visualizar"** para ver temporariamente como a árvore ou pasta ficaria com a mudança antes de dar seu Pick.
4. **Rastreabilidade transparente:** Ações e sugestões exibem quem propôs e quantos apoios faltam para atingir o quórum organizacional.

---

## 6. Poda de Época (`.snap`) e Limpeza Automática

Alinhado à [RFC-011](file:///Users/MarcosBaiadori/Desktop/sintetizing/system-design/11_EPOCHS_AND_CURATION.md), o fechamento determinístico de época limpa automaticamente o lixo organizacional sem apagar árvores vivas:

1. **Regra de Ancestralidade em Árvore (Bottom-Up):** Uma categoria permanece mantida (`KEPT`) no snapshot se:
   - Possuir ao menos **1 assunto mantido** apontando para ela (ou para alguma pasta absorvida por ela); **OU**
   - Possuir ao menos **1 subcategoria mantida** abaixo dela (garantindo que grandes áreas-mãe não sejam podadas por terem apenas subpastas); **OU**
   - Tiver sido criada na **época aberta atual** (carência para ganhar tração).
2. **Limpeza automática de pastas mortas:** Categorias de épocas anteriores que ficaram com **zero assuntos vivos e zero subcategorias vivas** (seja porque os assuntos expiraram sem apoio ou porque foram migrados para outra pasta) são classificadas como **`PRUNED`** no próximo snapshot.
3. **Limpeza de histórico intermediário:** Sugestões organizacionais que encerraram a época sem atingir o quórum e eventos antigos de movimentação já substituídos por uma posição mais recente também são podados, mantendo no sync padrão apenas o estado vivo atual da árvore.

---

## 7. Escala para Sociedades e Federações

- Assuntos e modelos federados trafegam entre **Comunidade ↔ Sociedade ↔ Federação** mantendo sua identidade única sem carregar pasta obrigatória.
- A **Federação** mantém sua própria árvore macro para os assuntos federados.
- **Cada Comunidade participante** pode mapear esses mesmos assuntos federados dentro da sua própria árvore incremental local — permitindo que milhões de pessoas deliberem sobre os mesmos temas enquanto cada comunidade organiza a informação segundo sua realidade.

---

## 8. Fronteiras Impactadas para a Próxima Fase (Pós-Aprovação)

| Camada                                | Escopo de Mudança                                                                                                                                                                                                                                  |
| :------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`Wire`** _(exige aprovação humana)_ | Evoluir contrato de categorias e eventos incrementais de organização (suporte a `parent` em categorias de assuntos e de modelos, alvo de reorganização/renomeação/absorção, e parâmetro de quórum organizacional `%` + cota por época no `.cmnt`). |
| **`Domain`**                          | Projeção determinística da árvore recursiva com quebra de ciclos e fallback de órfãos; resolução de Picks organizacionais por alvo (`15%` padrão); suporte a escopo organizacional na curadoria de época e poda bottom-up de pastas vazias.        |
| **`Storage` & `Network`**             | Sem quebra de indexação ou roteamento (mantém indexação por comunidade, universo e escopo de assunto).                                                                                                                                             |
| **`UI`**                              | Navegação recursiva em árvore, menus/fluxos de sugestão e pré-visualização com progresso claro de `Pick` até os `15%`, filtro de novas/sem apoio e drill-down hierárquico no grafo da comunidade.                                                  |
