# 08 — Guia Simples dos Tipos de Documentos TLV (`.cmnt`, `.memb`, `.stze`, `.snap`, `.chat`, `.invt`)

> Referência direta e enxuta do que vai dentro de cada documento binário no **Sintetize**, como eles se encaixam no formato já existente em `packages/wire` e como trafegam via **Nostr (`nostr-tools`)**.

---

## 1. Estrutura Única de Todo Pacote (102 bytes + Fita TLV)

Todos os documentos compartilham **exatamente o mesmo envelope binário**:

| Campo       | Tamanho    | O que guarda                                          |
| :---------- | :--------- | :---------------------------------------------------- |
| `version`   | `1 byte`   | Versão do formato binário (`1`)                       |
| `docType`   | `1 byte`   | Tipo do documento (tabela abaixo)                     |
| `authorPub` | `32 bytes` | Chave pública Ed25519 de quem assinou                 |
| `seq`       | `4 bytes`  | Contador sequencial do autor (`Uint32BE`)             |
| `signature` | `64 bytes` | Assinatura Ed25519 sobre cabeçalho + TLV              |
| `blocks`    | variável   | Lista de blocos `[tag (1B) \| tamanho (2B) \| valor]` |

> Cada documento possui um **hash SHA-256 único** calculado sobre seus bytes — é esse hash que outros documentos citam para criar histórico inviolável (`PARENT_HASH`) ou apoios (`PICK_TARGET`).
>
> **Ancoragem Criptográfica de Gênesis (`communityId`):** Todo identificador de comunidade segue o formato canônico `<slug>[-<salt>]--<founderPubPrefix16>`, embutindo os primeiros 16 caracteres hexadecimais (64 bits) da chave pública Ed25519 do fundador. Somente um `.cmnt` raiz assinado por chave compatível com essa âncora é aceito como gênesis, impedindo sequestro de comunidade.

---

## 2. Os 6 Universos e Seus Tipos (`docType`)

### Universo `.cmnt` — Comunidade e Regras

Define o que a comunidade é e quais parâmetros estão valendo (versão `v1 -> v2 -> v3`).

| Subtipo                               | `docType`                                        | Para que serve                                                                                                                                  | Principais campos (Tags TLV)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :------------------------------------ | :----------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Config / Versão da Comunidade**     | `0` (`CONFIG` com `CONFIG_KIND=1`)               | Criar comunidade (`v1`) ou propor alteração de regras (`v2+`)                                                                                   | `SCOPE` (ID ancorado da comunidade), `PARENT_HASH` (versão anterior, se `v2+`), `TITLE` (nome), `BODY` (estatuto/descrição), `QUORUM_PCT` (quórum %), `INACTIVITY_DAYS`, `INVITE_POLICY`, `INVITE_ENDORSEMENTS (56)`, `PARENT_COMMUNITY_HASH` (p/ subcomunidades), `INVT_ENABLED (37)`, `INVT_QUORUM_PCT (38)`, `MEDIA_SERVER_URL (44)`, `MEDIA_ORPHAN_DAYS (45)` (padrão 30d), `ADVANCED_PARAM (46)` (parâmetros avançados tipados: `maxClockSkewSec`, `epochDays`, `snapshotGraceDays`, cotas por época, `bootstrapMaxMembers`, `orgQuorumPct`, etc.), `RECOMMENDED_RELAY (51)` _(reservado)_, `TIMESTAMP` |
| **Revogação / Congelamento de Chave** | `0` (`CONFIG` com `CONFIG_KIND=6` _(reservado)_) | Botão de pânico unilateral pela própria chave ou bloqueio por quórum de chave vazada ([11_EPOCHS_AND_CURATION.md](./11_EPOCHS_AND_CURATION.md)) | `SCOPE` (ID da comunidade), `REVOKED_KEY_PUB (50)` _(32B)_, `BODY` (motivo/contexto opcional), `TIMESTAMP`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

---

### Universo `.memb` — Log Individual do Membro (1 por comunidade)

Cada integrante só assina o próprio `.memb` dentro de cada comunidade. **Não guarda leituras/cliques** — apenas vínculo e alterações de apoio (`picks`).

| Subtipo                                          | `docType`              | Para que serve                                                                                                                      | Principais campos (Tags TLV)                                                                                                                       |
| :----------------------------------------------- | :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Entrada por Convite (`JOIN`)**                 | `5` _(novo)_           | Registrar entrada com convite válido assinado por membro ativo                                                                      | `SCOPE` (ID da comunidade), `INVITE_PROOF` _(novo: token/assinatura do convidante)_, `AUTHOR_NAME` (apelido opcional), `TIMESTAMP` _(novo)_        |
| **Apoio em Assunto (`PICK`)**                    | `2` (`PICK`)           | Apoiar (ou trocar apoio para) uma proposta `.stze`                                                                                  | `SCOPE` (`communityId/subjectId`), `PICK_TARGET` (32B hash da proposta), `PARENT_HASH` (evento anterior do membro, opcional), `TIMESTAMP` _(novo)_ |
| **Apoio em Regra/Snap/Chave (`COMMUNITY_PICK`)** | `3` (`COMMUNITY_PICK`) | Apoiar versão proposta de `.cmnt` (`v2+`), aprovar um `.snap` de época ou confirmar resolução de `KEY_REVOCATION` (`CONFIG_KIND=6`) | `SCOPE` (ID da comunidade), `PICK_TARGET` (32B hash do `.cmnt`, `.snap` ou `KEY_REVOCATION`), `TIMESTAMP` _(novo)_                                 |
| **Apoio em Investimento (`INVESTMENT_PICK`)**    | `12`                   | Apoiar ou retirar apoio de um registro `.invt` sem competir com outros investimentos                                                | `SCOPE` (`communityId`), `PICK_TARGET` (32B hash do `.invt`), `INVT_PICK_ACTION (42)` (`1=SUPPORT / 2=WITHDRAW`), `TIMESTAMP`                      |
| **Perfil do Membro (`MEMB_PROFILE`)**            | `13`                   | Atualizar nome, avatar e contatos opcionais do membro dentro da comunidade (sem contar como atividade de quórum)                    | `SCOPE` (ID da comunidade), `AUTHOR_NAME (15)`, `AUTHOR_AVATAR (59)` _(32B SHA-256)_, `CONTACT_EMAIL (60)`, `CONTACT_PHONE (61)`, `TIMESTAMP`      |
| **Saída Voluntária (`LEAVE`)**                   | `6` _(novo)_           | Encerrar participação ativa na comunidade                                                                                           | `SCOPE` (ID da comunidade), `PARENT_HASH` (32B hash do último evento do membro), `TIMESTAMP` _(novo)_                                              |

---

### Universo `.stze` — Assuntos, Propostas e Execuções

Conteúdo colaborativo produzido dentro da comunidade por membros ativos.

| Subtipo                                        | `docType`                                 | Para que serve                                                                                                          | Principais campos (Tags TLV)                                                                                                                                                                                                                                         |
| :--------------------------------------------- | :---------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Abertura/Regra de Assunto**                  | `0` (`CONFIG` com `CONFIG_KIND=2`)        | Abrir um novo assunto e definir seu prazo/quórum                                                                        | `SCOPE` (`communityId/subjectId`), `TITLE`, `BODY`, `CATEGORY_HASH (23)`, `DELIBERATION_MODE (24)`, `TEMPLATE_HASH (52)` _(opcional)_, `CURRENCY`, `DEADLINE`, `QUORUM_PCT`, `TIMESTAMP`                                                                             |
| **Categoria / Categoria de Modelo**            | `0` (`CONFIG` com `CONFIG_KIND=3` ou `4`) | Criar categoria temática de assuntos (`3`) ou de modelos (`4`), opcionalmente aninhada (`CATEGORY_HASH`)                | `SCOPE`, `TITLE`, `BODY`, `CATEGORY_HASH (23)` _(opcional: categoria pai)_, `TIMESTAMP`                                                                                                                                                                              |
| **Sugestão de Organização (`ORG_SUGGESTION`)** | `0` (`CONFIG` com `CONFIG_KIND=5`)        | Propor movimentação de assunto, reaninhamento, renomeação ou absorção de categoria por quórum reduzido (`orgQuorumPct`) | `SCOPE`, `ORG_ACTION (57)` (`1..4`), `TITLE`, `BODY`, `SUBJECT_HASH (53)` / `PARENT_HASH (2)` / `CATEGORY_HASH (23)`, `TIMESTAMP`                                                                                                                                    |
| **Proposta / Síntese**                         | `1` (`PROPOSAL`)                          | Publicar proposta ou síntese revisada (`PARENT_HASH`)                                                                   | `SCOPE` (`communityId/subjectId`), `PARENT_HASH` (opcional, se revisão), `TITLE`, `BODY`, `LAW_ARTICLE` (opcional), campos estruturados (`25..29`, `FIELD_METRIC (54)`, `FIELD_CITATION (55)`, `FIELD_SUMMARY (58)`), `FIELD_MEDIA (43)`, `AUTHOR_NAME`, `TIMESTAMP` |
| **Modelo de Proposta (`PROPOSAL_TEMPLATE`)**   | `10`                                      | Publicar modelo reutilizável de proposta dentro de uma categoria (ranqueado por `PICK`)                                 | `SCOPE` (`communityId/tpl/...`), `CATEGORY_HASH (23)`, `SUBJECT_HASH (53)` _(opcional: assunto de origem)_, `PARENT_HASH` (opcional), `TITLE`, `BODY`, campos estruturados (`25..29`), `AUTHOR_NAME`, `TIMESTAMP`                                                    |
| **Execução / Fechamento**                      | `4` (`EXECUTION`)                         | Registrar resultado aprovado ou execução concluída                                                                      | `SCOPE` (`communityId/subjectId`), `PARENT_HASH` (32B hash da proposta vencedora), `BODY`, `FIELD_MEDIA (43)` _(planejado)_, `TIMESTAMP`                                                                                                                             |

---

### Universo `.snap` — Snapshot / Checkpoint de Época

Resumo determinístico de fechamento de época para sincronização em etapas sem perder auditabilidade nem decisões aprovadas ([11_EPOCHS_AND_CURATION.md](./11_EPOCHS_AND_CURATION.md)).

| Subtipo                             | `docType` | Para que serve                                                                                                                               | Principais campos (Tags TLV)                                                                                                                                                                                                                                                                            |
| :---------------------------------- | :-------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Snapshot de Estado (`SNAPSHOT`)** | `7`       | Consolidar membros ativos, regra vigente, saldos `.invt` e raízes Merkle até o corte da época (aprovado exclusivamente via `COMMUNITY_PICK`) | `SCOPE` (ID da comunidade), `PARENT_HASH` (snapshot anterior, se houver), `CUTOFF_HASH` (`32B`), `ACTIVE_CMNT_HASH` (`32B`), `ACTIVE_MEMBERS_TABLE` (`pubKey + lastTs`), `KEPT_MERKLE_ROOT (48)` (`32B`), `PRUNED_MERKLE_ROOT (49)` (`32B`), `COSIGNATURES` _(legado, não aprova sozinho)_, `TIMESTAMP` |

---

### Universo `.chat` — Oficina do Assunto (Chat e Rascunhos Vivos)

Espaço de debate contínuo e rascunhos individuais editáveis dentro de um assunto, **sem interferir** em `inactivityDays`, `seq` de `.memb` nem `.snap`. Os pacotes podem ser compactados localmente por assunto no formato binário `.chat` (`STZECHAT`).

| Subtipo                               | `docType` | Para que serve                                                         | Principais campos (Tags TLV)                                                                                                                                                                          |
| :------------------------------------ | :-------- | :--------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mensagem de Chat (`CHAT_MESSAGE`)** | `8`       | Registrar mensagem de debate na oficina do assunto                     | `SCOPE` (`communityId/subjectId`), `BODY`, `PARENT_HASH` (resposta/fio, opcional), `AUTHOR_NAME` (opcional), `TIMESTAMP`                                                                              |
| **Rascunho Vivo (`CHAT_DRAFT`)**      | `9`       | Criar, atualizar ou deletar rascunho substituível de proposta do autor | `SCOPE` (`communityId/subjectId`), `DRAFT_ID (34)`, `DRAFT_STATUS (35)` (`1=ACTIVE / 2=DELETED`), `TITLE`, `BODY`, campos estruturados (`SUBTITLE`, `VALUE`, `LINK`, `TABLE`, `ARTICLE`), `TIMESTAMP` |

---

### Universo `.invt` — Registro Opcional de Investimentos e Resgates

Livro imutável e sem donos de aportes (`+`) e resgates/baixas (`-`) em unidades inteiras, aprovado por quórum comunitário ([09_INVT_INVESTMENTS.md](./09_INVT_INVESTMENTS.md)).

| Subtipo                                   | `docType` | Para que serve                                                                         | Principais campos (Tags TLV)                                                                                                                                                                               |
| :---------------------------------------- | :-------- | :------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Investimento / Resgate (`INVESTMENT`)** | `11`      | Registrar aporte (`CONTRIBUTION`) ou resgate/baixa (`REDEMPTION`) em unidades inteiras | `SCOPE` (`communityId`), `TITLE`, `BODY`, `INVT_OPERATION (39)`, `INVT_UNITS (40)`, `INVT_INVESTOR_PUB (41)` _(opcional)_, `PARENT_HASH` _(opcional, pré-aprovação)_, `DEADLINE` _(opcional)_, `TIMESTAMP` |

---

## 3. Como Tudo Viaja Pelo Nostr (`nostr-tools`)

O Nostr funciona apenas como **correio descentralizado** para esses pacotes:

1. **Tipos de evento Nostr por universo:**
   - **`kind 4545` (regular/imutável):** Documentos formais dos universos `.cmnt`, `.memb`, `.stze`, `.snap` e `.invt` — nunca devem ser sobrescritos silenciosamente pelo relay.
   - **`kind 4546` (regular/imutável):** Mensagens de chat na oficina (`CHAT_MESSAGE`, `docType = 8`).
   - **`kind 30545` (endereçável/substituível via tag `d`):** Rascunhos vivos (`CHAT_DRAFT`, `docType = 9`), identificados no relay pela tupla `(pubkey, kind, d)` onde `d` corresponde ao `DRAFT_ID`.
2. **Conteúdo (`content`):** Os bytes do pacote TLV (`.cmnt`, `.memb`, `.stze`, `.snap`, `.chat` ou `.invt`) codificados em Base64.
3. **Tags Nostr para filtragem rápida no relay:**
   - `["t", "<communityId>"]` — separa o tráfego por comunidade.
   - `["u", "cmnt" | "memb" | "stze" | "snap" | "chat" | "invt"]` — permite _sync_ seletivo por universo.
   - `["h", "<sha256Hex>"]` — identifica o hash exato do pacote TLV.
   - `["d", "<draftId>"]` — obrigatório no `kind 30545` para substituição/exclusão lógica do rascunho vivo no relay.
4. **Validação:** O cliente **nunca** confia cegamente no evento Nostr — ao receber o `content`, ele decodifica o Base64 e valida a assinatura Ed25519, os limites TLV e as regras da versão vigente do `.cmnt`.
