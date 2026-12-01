# 09 — Especificação `.invt`: Livro Imutável de Investimentos e Participações

> Especificação conceitual, protocolo binário e plano técnico da vertente opcional **`.invt` (`DocUniverse = "invt"`)** no **Sintetize**: uma estrutura mínima, segura, auditável e sem donos para registrar aportes e resgates em unidades inteiras, validados por consenso comunitário.

---

## 1. Filosofia e Princípios

1. **Estrutura mínima no código, acordos livres nas pessoas:**
   O protocolo não impõe regras jurídicas rígidas de conversão monetária, saída ou sucessão dentro de código engessado. As definições do que vale `1 unidade`, como pagar em caso de saída, o que fazer em caso de falecimento e se mudanças futuras no estatuto valem _na data do aporte_ ou _sempre pela regra atual_ ficam escritas e aprovadas no **estatuto da comunidade (`.cmnt`)** — relacionáveis pelas datas e hashes dos documentos.
2. **Opcional por comunidade:**
   A vertente `.invt` é habilitada opcionalmente no `.cmnt` (v1 na criação ou v2+ por quórum). Comunidades que não precisam registrar investimentos não ativam o módulo e continuam operando normalmente.
3. **Sem proprietário (Governança ≠ Participação Econômica):**
   - **Governança (1 membro ativo = 1 voto/apoio):** Aprovar regras (`.cmnt`), propostas (`.stze`) e registros (`.invt`) usa sempre peso unitário por membro ativo. Investir mais unidades nunca concede poder de bloqueio, veto ou voto maior.
   - **Participação Econômica (Proporcional às Unidades Líquidas):** O direito de retorno de cada investidor é calculado dinamicamente pela soma de suas unidades líquidas aprovadas (`aportes - resgates`) sobre o total acumulado da comunidade.
4. **Tudo imutável, auditável e corrigível por novos documentos:**
   Documentos aprovados jamais são apagados ou editados retroativamente. Erros de conversão, devoluções, transferências ou liquidações por saída/falecimento são formalizados por novos documentos `.invt` de **Resgate/Baixa** (e novo **Aporte** quando aplicável), aprovados pela comunidade.

---

## 2. Protocolo Binário TLV (`@sintetizing/wire`)

Utiliza exatamente o mesmo envelope binário de **102 bytes de cabeçalho + fita TLV** e teto de **100 KB (`102400` bytes)** definidos em [CONSTRAINTS.md](../CONSTRAINTS.md) e [08_TLV_DOCUMENT_TYPES.md](./08_TLV_DOCUMENT_TYPES.md).

### 2.1. Novo Universo e Tipos de Documento (`docType`)

| Constante                 | Valor | `DocUniverse` | Papel                                                                        | `seq`                                                |
| :------------------------ | :---: | :-----------: | :--------------------------------------------------------------------------- | :--------------------------------------------------- |
| `DocType.INVESTMENT`      | `11`  |   `"invt"`    | Registro de **Aporte** (`+`) ou **Resgate/Baixa** (`-`) em unidades inteiras | `1` (revisões pré-aprovação usam `PARENT_HASH`)      |
| `DocType.INVESTMENT_PICK` | `12`  |   `"memb"`    | Apoio (ou retirada de apoio) de membro ativo a um documento `.invt`          | Monotônico crescente (`>= 1`) via `store.getNextSeq` |

> **Por que `INVESTMENT_PICK` (`12`) separado de `PICK` (`2`)?**
> No `.stze`, o `PICK` é exclusivo entre propostas concorrentes de um mesmo assunto. No `.invt`, membros precisam poder apoiar **vários aportes e resgates distintos simultaneamente**, mantendo exclusividade apenas entre revisões encadeadas (`PARENT_HASH`) de um mesmo registro.

### 2.2. Tags TLV Enxutas (`37..42`)

#### A. Configuração opcional no `.cmnt` (`DocType.CONFIG` com `CONFIG_KIND = 1`)

| Tag  | Nome              | Formato Binário | Limites / Padrão                                   | Descrição                                                 |
| :--: | :---------------- | :-------------- | :------------------------------------------------- | :-------------------------------------------------------- |
| `37` | `INVT_ENABLED`    | `Uint8` (`1B`)  | `0` (desabilitado) ou `1` (habilitado)             | Habilita ou desabilita a vertente `.invt` na comunidade   |
| `38` | `INVT_QUORUM_PCT` | `Uint8` (`1B`)  | `1..100` (opcional; herda `QUORUM_PCT` do `.cmnt`) | Quórum específico opcional para aprovar registros `.invt` |

#### B. Blocos do documento `DocType.INVESTMENT (11)`

|       Tag        | Nome                                                     | Obrigatório | Formato / Limites        | Descrição                                                                                                                                                                       |
| :--------------: | :------------------------------------------------------- | :---------: | :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
|       `1`        | `SCOPE`                                                  |     Sim     | UTF-8 `3..128B`          | Sempre `communityId` (livro único da comunidade)                                                                                                                                |
|       `2`        | `PARENT_HASH`                                            |     Não     | `32B` (SHA-256)          | Revisão anterior _enquanto nenhuma versão da cadeia foi aprovada_                                                                                                               |
|       `3`        | `TIMESTAMP`                                              |     Sim     | `Uint64BE` (`8B`)        | Timestamp UTC em milissegundos                                                                                                                                                  |
|       `10`       | `TITLE`                                                  |     Sim     | UTF-8 `5..160B`          | Título do registro (ex.: `"Tornearia CNC X"`, `"Resgate João"`)                                                                                                                 |
|       `11`       | `BODY`                                                   |     Não     | UTF-8 `1..4000B`         | Descrição livre: explicação do bem/valor, conversão usada, referências a `.stze` ou comprovantes                                                                                |
|       `13`       | `DEADLINE`                                               |     Não     | `Uint32BE` (`4B`)        | Prazo limite opcional (Unix seconds) para atingir quórum (se omitido, herda o TTL padrão de época/comunidade conforme [11_EPOCHS_AND_CURATION.md](./11_EPOCHS_AND_CURATION.md)) |
|       `15`       | `AUTHOR_NAME`                                            |     Não     | UTF-8 `1..64B`           | Nome legível do autor do documento                                                                                                                                              |
|       `39`       | `INVT_OPERATION`                                         |     Sim     | `Uint8` (`1B`)           | `1 = CONTRIBUTION` (Aporte `+`) ou `2 = REDEMPTION` (Resgate/Baixa `-`)                                                                                                         |
|       `40`       | `INVT_UNITS`                                             |     Sim     | `Uint64BE` (`8B`)        | Quantidade inteira positiva de unidades (`1..Number.MAX_SAFE_INTEGER`)                                                                                                          |
|       `41`       | `INVT_INVESTOR_PUB`                                      |     Não     | `32B`                    | Chave Ed25519 do investidor titular afetado (padrão = `authorPub`). Permite formalizar baixa/sucessão/ajuste em terceiro mediante quórum comunitário                            |
| `26, 27, 28, 29` | `FIELD_TEXT`, `FIELD_VALUE`, `FIELD_LINK`, `FIELD_TABLE` |     Não     | Conforme `validators.ts` | Blocos estruturados opcionais já existentes (links, tabelas, valores informativos)                                                                                              |

#### C. Blocos do documento `DocType.INVESTMENT_PICK (12)`

| Tag  | Nome               | Obrigatório | Formato / Limites | Descrição                                                                       |
| :--: | :----------------- | :---------: | :---------------- | :------------------------------------------------------------------------------ |
| `1`  | `SCOPE`            |     Sim     | UTF-8 `3..128B`   | `communityId`                                                                   |
| `20` | `PICK_TARGET`      |     Sim     | `32B` (SHA-256)   | Hash real do `.invt` alvo (sempre `32B` não nulos)                              |
| `42` | `INVT_PICK_ACTION` |     Não     | `Uint8` (`1B`)    | `1 = SUPPORT` (padrão se omitido) ou `2 = WITHDRAW` (retirada de apoio ao alvo) |
| `2`  | `PARENT_HASH`      |     Não     | `32B` (SHA-256)   | Encadeamento opcional do evento anterior do membro                              |
| `3`  | `TIMESTAMP`        |     Sim     | `Uint64BE` (`8B`) | Timestamp UTC em milissegundos                                                  |
| `15` | `AUTHOR_NAME`      |     Não     | UTF-8 `1..64B`    | Nome legível do apoiador                                                        |

---

## 3. Fluxo na Prática e Regras do Motor (`@sintetizing/domain`)

```mermaid
flowchart LR
    Sub["1. Registro (.invt)<br/>Aporte (+) ou Resgate (-)<br/>em unidades inteiras<br/>Status: PENDING"] -->|"Membros ativos enviam<br/>INVESTMENT_PICK"| Tally{"Apoios >= Quórum<br/>dentro do prazo?"}
    Sub -->|"Revisão (PARENT_HASH)<br/>antes de aprovar"| Rev["Nova versão na cadeia<br/>Anterior sem apoios vira SUPERSEDED"]
    Tally -->|"Sim"| App["2. Oficializado (APPROVED)<br/>Imutável; sela a cadeia;<br/>congela supporters + approvedAtMs"]
    Tally -->|"Prazo expira sem quórum"| Exp["Não aprovado (EXPIRED)"]
    App --> Sum["3. Livro Contábil<br/>Atualiza saldo líquido do investidor<br/>e recalcula % de toda a comunidade"]
```

### 3.1. Casos Práticos Cobertos Sem Burocracia

- **Pré-combinação opcional:** Se alguém quiser combinar um valor antes de gastar, pode abrir um Assunto/Proposta normal em `.stze` — mas o `.invt` **não exige** vínculo obrigatório com `.stze`. Se houver erro ou desacordo depois, basta um `.invt` de **Resgate/Baixa** aprovado pela comunidade.
- **Transferência de participação (A → B):** **A** (ou a comunidade) submete um `.invt` de **Resgate** de `X` unidades e **B** submete um `.invt` de **Aporte** de `X` unidades. Aprovados ambos, a troca fica formalizada e auditável.
- **Saída ou falecimento do investidor:** A chave ausente/falecida não trava o livro. Qualquer membro ativo submete um `.invt` de **Resgate** apontando `INVT_INVESTOR_PUB` para a chave do participante (e, se aplicável segundo o estatuto `.cmnt`, um herdeiro/sucessor submete o **Aporte** equivalente). Só entra em vigor com o quórum da comunidade.
- **Inatividade na governança:** Um investidor que fica `INACTIVE` (ou sai com `MEMB_LEAVE`) **mantém** sua participação econômica até que exista um `.invt` de Resgate aprovado dando baixa nas suas unidades.

### 3.2. Invariantes de Segurança, Causalidade e Consistência Histórica

1. **Validação contextual apenas no `domain` (`Wire -> Domain`):**
   - `@sintetizing/wire` permanece _stateless_ (valida formato TLV, tipos inteiros e assinatura Ed25519).
   - `@sintetizing/domain` verifica `SCOPE === communityId`, se `INVT_ENABLED === 1` no `.cmnt` vigente na data `timestampMs`, se `authorPub` era membro ativo naquela data e se `timestampMs <= nowMs + MAX_CLOCK_SKEW_MS`.
   - Documentos `.invt` ou `INVESTMENT_PICK` rejeitados pelo domínio **não** alimentam `activityTimestamps` do membro (não mascaram inatividade).
2. **Causalidade no replay de aprovação:**
   - Um `INVESTMENT_PICK` só conta se `pick.timestampMs >= targetInvt.timestampMs`, `pick.timestampMs >= member.joinedAtMs` e o membro estiver ativo em `pick.timestampMs`.
3. **Congelamento e selamento da cadeia `PARENT_HASH`:**
   - Ao atingir `requiredVotes` dentro da janela válida, o `.invt` transita para **`APPROVED`** em `approvedAtMs`, congelando imutavelmente `supporterPubs`, `requiredVotes`, `activeMembersCount` e `approverEvents`.
   - Toda a cadeia `PARENT_HASH` é **selada**: revisões posteriores nunca alteram nem substituem um registro aprovado, e mudanças futuras no `.cmnt` (inclusive desabilitar `.invt`) nunca apagam registros já `APPROVED`.
4. **Invariante contábil de saldo não-negativo e ordenação canônica:**
   - Todos os registros `APPROVED` são aplicados em ordem determinística estrita: `(approvedAtMs ASC, operation ASC [CONTRIBUTION antes de REDEMPTION], docIdHex ASC)`.
   - Para garantir integridade matemática dos percentuais, um `REDEMPTION` (Resgate) só é efetivado se, no ponto em que é aplicado nessa ordem canônica, o saldo líquido atual do `investorPubHex` for `>= units` (`balanceAfter >= 0`). Caso contrário, é marcado como `INVALID_REDEMPTION` / não aplicado, preservando o rastro de auditoria sem gerar saldos negativos.
5. **Matemática inteira exata:**
   - Todas as somas e subtrações usam inteiros exatos (`BigInt` sobre `INVT_UNITS`, validado em `1..Number.MAX_SAFE_INTEGER`).
   - Para exibição percentual: `sharePct = (Number(netUnits) / Number(totalNetUnits)) * 100`, acompanhado de distribuição exata em _basis points_ (`0..10000`) para fechamento tabular em `100,00%`.

---

## 4. Integração nas Demais Camadas

- **Storage (`@sintetizing/storage`):**
  - `DocUniverse` inclui `"invt"`; `SintetizeLocalStore` já persiste e indexa pacotes por `(communityId, universe)` sem migração destrutiva.
  - Política de `.snap` e anti-flood ([11_EPOCHS_AND_CURATION.md](./11_EPOCHS_AND_CURATION.md)): pedidos `.invt` obedecem à cota por autor por época configurada no `.cmnt` e, enquanto `DocType.SNAPSHOT` não consolidar saldos líquidos de `.invt`, nós com `.invt` habilitado sincronizam o universo `"invt"` completo desde a gênese. Após consolidados no `.snap`, registros `EXPIRED` sem tração saem do sync padrão via `PRUNED_MERKLE_ROOT`.
- **Network (`@sintetizing/network`):**
  - `INVESTMENT (11)` trafega em `SINTETIZE_NOSTR_KIND = 4545` com tags `["t", communityId]`, `["u", "invt"]`, `["h", docIdHex]`.
  - `INVESTMENT_PICK (12)` trafega em `kind 4545` com tags `["t", communityId]`, `["u", "memb"]`, `["h", docIdHex]`.
- **Interface (`apps/web`):**
  - **`.cmnt` (`CommunitiesView`):** Checkbox opcional _"Habilitar registro de investimentos (.invt)"_ e quórum opcional de investimentos ao criar comunidade ou propor `.cmnt v2+` (orientando no placeholder do estatuto o registro de critérios de unidade, saída e falecimento).
  - **Rota `/c/:communityId/investments` (`InvestmentsView`):** Visível no `NavigationRail` apenas quando `activeConfig?.invtEnabled === true`, com:
    1. **Participações Atuais:** Total acumulado da comunidade (em unidades), tabela/barras de participação `%` por investidor e evolução histórica de diluição;
    2. **Em Apoio (`PENDING`) e Não Aprovados (`EXPIRED`):** Cards com operação (`Aporte +` / `Resgate -`), unidades, descrição completa, barra de quórum, botões _"Apoiar" / "Retirar apoio"_ e _"Propor revisão"_ (antes da aprovação);
    3. **Histórico Oficial & Auditoria (`APPROVED`):** Lista cronológica imutável com detalhamento expansível (autor, investidor afetado, versão `.cmnt` vigente na data vs. atual, timestamps de submissão/aprovação, apoiadores e `docIdHex`);
    4. **Formulário de Novo Registro `.invt`:** Escolher `Aporte (+)` ou `Resgate (-)`, quantidade inteira de unidades, titular (padrão = você, com opção de indicar outro membro) e descrição livre.
  - **`LocalStorageView`:** Adicionar filtro e badge para o universo `.invt`.

---

## 5. Plano Técnico de Implementação

Todas as etapas devem passar pelos portões de [CONSTRAINTS.md](../CONSTRAINTS.md): `pnpm typecheck`, `pnpm test` e `pnpm build` sem `any` ou supressões.

1. **Fase 1 — `@sintetizing/wire` e Docs:**
   - Adicionar `"invt"` em `DocUniverse`, `DocType.INVESTMENT (11)`, `DocType.INVESTMENT_PICK (12)`, `InvestmentOperation` (`CONTRIBUTION = 1`, `REDEMPTION = 2`), `InvestmentPickAction` (`SUPPORT = 1`, `WITHDRAW = 2`) e tags `37..42` em `packages/wire/src/types.ts`;
   - Implementar validadores, `getDocumentUniverse`, `getDocTypeName` e `create*Block` / `read*Block` em `packages/wire/src/validators.ts`;
   - Cobrir empacotamento, assinatura Ed25519 e casos inválidos em `packages/wire/test/wire.smoke.spec.ts`;
   - Atualizar `system-design/08_TLV_DOCUMENT_TYPES.md`.
2. **Fase 2 — `@sintetizing/domain`:**
   - Estender `CommunityConfigVersion`, `PickHistoryEntry` (`"INVESTMENT"`) e adicionar `InvestmentView`, `InvestorShareView`, `InvestmentLedgerView` em `packages/domain/src/types.ts`;
   - Mapear novas tags e `DocType`s em `packages/domain/src/inspector.ts`;
   - Implementar projeção pura, replay cronológico causal, contabilização em `pickCount`/`activityTimestamps` apenas de eventos válidos, selamento pós-aprovação, ordenação canônica + trava de saldo não-negativo em resgates e cálculo exato de participações em `packages/domain/src/community-engine.ts`.
3. **Fase 3 — `@sintetizing/network` e `@sintetizing/storage`:**
   - Validar roteamento Nostr (`["u", "invt"]` em `kind 4545`) e persistência em IndexedDB para o universo `"invt"`.
4. **Fase 4 — `apps/web`:**
   - Atualizar `router.ts`, `format.ts` (`universeChipClass`), `NavigationRail.tsx`, `App.tsx`, `CommunitiesView.tsx`, `ProfileView.tsx` (rótulo `"Investimento"` no histórico), `LocalStorageView.tsx` (filtro e chip `.invt`) e `useExplorer.ts` (`submitInvestment`, `reviseInvestment`, `supportInvestment`, `withdrawInvestmentSupport` usando `store.getNextSeq`);
   - Criar `InvestmentsView.tsx` com acessibilidade WCAG 2.1 AA e zero `dangerouslySetInnerHTML`.
5. **Fase 5 — Verificação Final:**
   - Rodar `pnpm typecheck`, `pnpm test` e `pnpm build` e atualizar o grafo via `graphify update .`.
