# 11 — Épocas Fixas, Snapshots com Merkle, Chaves Vazadas e Leveza da Rede

**Documento:** `system-design/11_EPOCHS_AND_CURATION.md`  
**Status:** Proposed / Architecture RFC  
**Tipo:** System Design Document (Protocol & Resilience Spec)  
**Baseado em:** `00_OVERVIEW.md`, `03_PERSON.md`, `05_P2P.md`, `07_COMMUNITY_PROTOCOL_AND_SYNC.md`, `08_TLV_DOCUMENT_TYPES.md`, `09_INVT_INVESTMENTS.md`, `10_MEDIA_STORAGE.md` e `JORNADA_E_EDGE_CASES.md`

---

## 1. Problema e Princípios de Desenho

Mesmo com assinatura `Ed25519` e convites Anti-Sybil, dois cenários degradam a rede ao longo do tempo:

1. **Conta invadida ou usuário mal-intencionado:** Um membro válido (ou alguém que roubou sua chave) publica centenas/milhares de assuntos, propostas ou pedidos `.invt` sem apoio, poluindo a navegação e sobrecarregando o sync.
2. **Crescimento orgânico sem invasão:** Mesmo em comunidades saudáveis, o acúmulo contínuo de tópicos antigos e trocas intermediárias de voto aumenta o custo de sincronização de novos dispositivos.

### Princípios desta Especificação

1. **A verdade vive nos documentos assinados:** O motor (`@sintetizing/domain`) é apenas uma função pura de leitura determinística ([CONSTRAINTS.md](../CONSTRAINTS.md#L71)). Se um atacante adulterar o próprio aplicativo, os demais clientes rejeitam pacotes fora das regras do `.cmnt`.
2. **Relay permanece burro:** O relay Nostr continua sendo apenas correio e arquivo (`LocalNostrRelay` / relays públicos), sem decodificar TLV nem calcular quórum (`07_COMMUNITY_PROTOCOL_AND_SYNC.md`).
3. **Apoios garantem a segurança:** Um atacante com 1 chave não consegue fabricar `PICK` ou `COMMUNITY_PICK` de outros membros.
4. **Poda de sync não é destruição de histórico:** "Podar" significa apenas deixar fora do download padrão dos celulares; relays de arquivo mantêm o histórico bruto completo, e a integridade do período fica provada por raiz Merkle (`packages/wire/src/state/merkle.ts`).

---

## 2. Técnica Central: Épocas Fixas de Calendário

Em vez de disparar snapshots por contagem de pacotes (o que diverge quando nós estão offline), o protocolo divide o tempo da comunidade em **épocas fixas de calendário** configuradas no `.cmnt`:

- **`EPOCH_DAYS`:** Padrão **`30` dias** (configurável no `.cmnt` entre `7` e `90`, alinhado ao `inactivityDays` padrão de 30 dias).
- **Janela de carência (_Grace Period_):** Margem curta após o término da época (ex.: `3` dias) para que pacotes criados antes do fechamento em dispositivos offline cheguem antes do corte do snapshot.

```mermaid
flowchart LR
    E1["Época N aberta<br/>Cota por autor ativa"] -->|"Fim de EPOCH_DAYS<br/>+ carência"| S["Snapshot determinístico (.snap)<br/>aprovado via COMMUNITY_PICK"]
    S --> K["KEPT_MERKLE_ROOT<br/>(mantidos + ancestrais)"]
    S --> P["PRUNED_MERKLE_ROOT<br/>(sem apoio, expirados,<br/>trocas intermediárias)"]
    S --> L["Época N selada:<br/>pacote retroativo fora do snap<br/>é rejeitado na leitura"]
```

### Efeitos Diretos da Época

| Mecanismo                        | Como funciona com Épocas Fixas                                                                                                                                                                                                                     |
| :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Selamento temporal**           | Após o snapshot da Época $N$ ser aprovado, qualquer documento com `TIMESTAMP` pertencente à Época $N$ que não esteja contemplado no snapshot é ignorado (elimina ataques de datação retroativa dentro de épocas fechadas).                         |
| **Cota anti-flood por autor**    | Cada membro ativo tem um teto generoso por época (ex.: `20` assuntos e `20` pedidos `.invt` por época), configurável no `.cmnt`. Datar no passado não burla: épocas passadas estão seladas e, na época aberta, a contagem é sobre a época inteira. |
| **Continuidade de pautas vivas** | Assuntos e pedidos `.invt` ainda `OPEN`/`PENDING` no fechamento da época **não são cortados**: transitam intactos para a Época $N+1$. A duração da época é independente do `DEADLINE` de cada assunto.                                             |
| **Pedidos `.invt` repetitivos**  | Sujeitos à mesma cota por época no `.cmnt` e a um TTL padrão quando publicados sem `DEADLINE` explícito, encerrando como `EXPIRED` caso não ganhem tração.                                                                                         |

---

## 3. Snapshots Inteligentes (`DocType.SNAPSHOT = 7`)

Hoje, `packages/wire/src/validators.ts` já valida a estrutura básica de `SNAPSHOT (7)` (`SCOPE`, `CUTOFF_HASH`, `ACTIVE_CMNT_HASH`, `ACTIVE_MEMBERS_TABLE`, `COSIGNATURES`), e `packages/wire/src/state/merkle.ts` já implementa `calculateMerkleRoot`, `generateMerkleProof` e `verifyMerkleProof`.

Esta RFC consolida a evolução leve do `.snap`:

### 3.1. Aprovação sem Coordenação Pesada (`COMMUNITY_PICK`)

- Em vez de coletar `COSIGNATURES` de metade da comunidade dentro de um único arquivo `.snap`, qualquer membro gera o `.snap` determinístico da Época $N$ (mesmo conteúdo para todos os nós que possuem os pacotes válidos da época).
- Os demais membros aprovam o hash desse `.snap` emitindo **`COMMUNITY_PICK` (`DocType = 3`)** no próprio `.memb` — reutilizando exatamente o mesmo mecanismo que já aprova versões do `.cmnt`.
- **Regra de atividade:** Apoios automáticos emitidos pelo aplicativo para validar um `.snap` **não** devem alimentar `activityTimestamps` de membros inativos, evitando inflar o quórum com usuários ausentes.

### 3.2. Duas Raízes Merkle e Regra de Ancestrais

Todo `.snap` consolidado passa a carregar duas raízes Merkle de 32 bytes calculadas sobre conjuntos ordenados de `docIdHex`:

1. **`KEPT_MERKLE_ROOT` (Documentos Mantidos no Sync Padrão):**
   - `.cmnt` vigente e histórico de versões relevantes;
   - `ACTIVE_MEMBERS_TABLE` e estado consolidado de chaves revogadas/congeladas;
   - Decisões `APPROVED` / `EXECUTION` do período e suas provas;
   - Saldos líquidos consolidados do livro `.invt` (eliminando a necessidade de baixar o universo `"invt"` inteiro desde a gênese após o corte, conforme nota em `09_INVT_INVESTMENTS.md`);
   - Assuntos e pedidos ainda `OPEN`/`PENDING` na virada da época;
   - Em assuntos já encerrados: **apenas o voto final (`PICK`) válido de cada membro** (preservando a auditabilidade exata do placar);
   - **Regra de integridade da árvore DAG:** Sempre que uma proposta é mantida, **todos os seus ancestrais (`PARENT_HASH`) também são mantidos**, garantindo que o Diff $N \times N$ e a visualização de ramificações nunca quebrem.

2. **`PRUNED_MERKLE_ROOT` (Documentos Podados do Sync Padrão):**
   - Assuntos e propostas expirados sem apoio de terceiros;
   - Spam/flood contido na época;
   - Trocas intermediárias de voto (`PICK` antigos já superados por `seq` maior) em assuntos já encerrados (mantidos localmente no aparelho do próprio membro se ele desejar ver seu Footprint completo, e preservados nos relays de arquivo).

> **Por que duas raízes?**  
> A `KEPT_MERKLE_ROOT` permite ao celular detectar se algum relay está **escondendo** um documento mantido. A `PRUNED_MERKLE_ROOT` prova matematicamente, com apenas 32 bytes, que os documentos podados existiram naquela ordem — funcionando como **tombstone coletivo natural** sem criar um novo `DocType`.

---

## 4. Recuperação de Dados e Validação em Etapas

Perder o celular **não** significa perder o histórico da comunidade: os dados vivem distribuídos nos relays na nuvem (`SimplePool` em `packages/network/src/nostr-transport.ts`) e nas cópias dos demais participantes.

```mermaid
sequenceDiagram
    participant C as Celular Novo
    participant R as Relays na Nuvem
    participant A as Relay de Arquivo

    C->>R: 1. Baixa .cmnt gênese + cadeia de .snap + COMMUNITY_PICKs
    C->>C: Valida assinaturas, PARENT_HASH e quórum de cada .snap
    C->>R: 2. Baixa documentos mantidos do último .snap
    C->>C: Recalcula KEPT_MERKLE_ROOT e compara com a do .snap
    alt Raiz não bate (relay omitiu documento)
        C->>R: Solicita os hashes faltantes em outros relays
    end
    C->>R: 3. Baixa documentos da época aberta (since = corte do último .snap)
    C->>C: Projeta estado atual de forma determinística
    opt Auditoria completa opcional
        C->>A: Baixa histórico bruto completo desde a gênese
    end
```

- **Perda apenas de dados (mantendo a chave):** O usuário conecta aos relays, valida a cadeia de snapshots pela `KEPT_MERKLE_ROOT` e sincroniza a época aberta.
- **Perda de dados e da chave:** A leitura e validação da comunidade ocorrem da mesma forma; apenas a emissão de novos documentos aguarda a conclusão da Recuperação Social.
- **Pior caso extremo (todos os relays perderam arquivos brutos anteriores ao último `.snap`):** Membros, regras, decisões aprovadas, votos finais e saldos `.invt` mantidos no `.snap` continuam íntegros e verificáveis; apenas o corpo de itens podados (sem apoio/spam/trocas intermediárias) não é mais recuperável, mantendo a prova de existência na `PRUNED_MERKLE_ROOT`.

---

## 5. Chave Vazada, Botão de Pânico e Disputa de Identidade

A especificação **E3** original de `JORNADA_E_EDGE_CASES.md` previa que 1 assinatura da chave original cancelava qualquer tentativa de recuperação. Em caso de **vazamento de chave**, essa regra permite que o próprio invasor vete a recuperação feita pelo dono verdadeiro.

Esta RFC substitui o veto absoluto pela regra de **congelamento por conflito + botão de pânico**, usando o mesmo fluxo de `ConfigKind` e `COMMUNITY_PICK` já existente (sem novo `DocType`):

```mermaid
flowchart TD
    D["Dono suspeita de vazamento"] -->|"Botão de pânico:<br/>1 pacote assinado pela chave"| F["Chave antiga CONGELADA<br/>(irreversível)"]
    R["Pedido de recuperação<br/>+ veto da chave antiga"] -->|"Conflito detectado"| F
    F --> C["Nova chave assume apenas com<br/>Guardiões (M-de-N) + Quórum (.memb)"]
    N["Recuperação sem contestação"] -->|"Janela de espera expira"| OK["Nova chave assume<br/>(caso celular perdido)"]
```

### Regras do Congelamento (`ConfigKind.KEY_REVOCATION = 5`)

1. **Botão de pânico unilateral:** Qualquer membro pode assinar um pacote determinando o congelamento imediato e irreversível da própria chave (`oldPub`). O invasor não consegue desfazer o congelamento.
2. **Conflito congela:** Se houver pedido de `SocialRecovery` simultâneo a um cancelamento assinado pela `oldPub`, nenhuma das partes vence automaticamente — `oldPub` entra em estado **congelado**.
3. **Resolução segura:** Uma chave congelada só é sucedida por `newPub` mediante aprovação conjunta dos **guardiões ($M$-de-$N$)** e **quórum da comunidade** (`COMMUNITY_PICK`), garantindo que guardiões traidores sozinhos também não consigam roubar a conta.
4. **Limpeza da época aberta:**
   - Pacotes novos de `oldPub` passam a ser rejeitados na projeção.
   - Votos (`PICK` / `INVESTMENT_PICK`) e assuntos/pedidos com `0` apoios de terceiros emitidos por `oldPub` **na época aberta** são descartados (o membro vota novamente após assumir com `newPub`).
   - Convites (`MEMB_JOIN`) emitidos por `oldPub` dentro da época aberta são invalidados em cascata.
   - Enquanto congelado, o membro sai temporariamente do denominador $M_{\text{eff}}$ (como inativo) para não travar quóruns em andamento.

---

## 6. Relays, Transporte Nostr e Mudança de Endereços

Uma dúvida crítica em redes descentralizadas é se a troca de relays exige aprovação em `.cmnt` (o que criaria _deadlock_ se os relays antigos caírem ou censurarem a comunidade).

### Separação entre Governança (`.cmnt`) e Transporte (Relays)

| O que muda                                                                                                  | Precisa de aprovação (`COMMUNITY_PICK`)? | Por quê                                                                                                                       |
| :---------------------------------------------------------------------------------------------------------- | :--------------------------------------: | :---------------------------------------------------------------------------------------------------------------------------- |
| **Regras de governança no `.cmnt`** (`EPOCH_DAYS`, cotas, `quorumPct`, `inactivityDays`, `invtEnabled`)     |                 **Sim**                  | Altera a validade dos documentos e o resultado das decisões da comunidade.                                                    |
| **Lista de relays usados pelos membros** (`CommunityRecord.relays`, novos VPS, relays públicos de fallback) |                 **Não**                  | Relays são apenas transporte. Exigir votação pelos relays antigos causaria travamento se eles caíssem ou censurassem pacotes. |

- **Relays como recomendação de descoberta:** O `.cmnt` e o `InvitePayload.relays` ([nostr-codec.ts](file:///Users/MarcosBaiadori/Desktop/sintetizing/packages/network/src/nostr-codec.ts#L60-L65)) podem listar **relays recomendados** apenas como ponto de partida para novos membros ou recuperação.
- **Caminhos livres na rede:** Qualquer membro pode subir uma nova instância do `LocalNostrRelay`, apontar para novos endereços no app ou usar relays públicos de fallback (`DEFAULT_PUBLIC_NOSTR_RELAYS`) e republicar o último `.snap`, o `.cmnt` e os documentos da época aberta. Como todo pacote é auto-verificável (`Ed25519` + `SHA-256` + `KEPT_MERKLE_ROOT`), **a rede migra livremente de endereço sem perder integridade**.
- **Proteção genérica no relay:** O `LocalNostrRelay` continua neutro, aplicando apenas limite de tamanho (`<= 100 KB`) e rate-limit por `nostrPubkey` (que já é derivada de forma estável por comunidade e por membro em `deriveNostrSecretKey`). Recomenda-se que a comunidade declare ao menos 2 relays de arquivo distintos para redundância do histórico bruto.

---

## 7. Filtragem na Interface e Ações Urgentes na Época Aberta

Para manter a experiência leve no dia a dia sem esconder nada de forma opaca:

1. **Extensão do filtro "Sem apoio":** Estender o padrão de `isZeroSupportHidden` (já presente em `WorkspaceColumns.tsx` para propostas) para o feed de assuntos (`CommunityFeedView.tsx`) e para a fila "Em apoio" de `InvestmentsView.tsx`, exibindo um contador explícito (ex.: _"N itens sem apoio ocultos — Mostrar"_).
2. **Urgência antes do fim da época:** Se um conteúdo ilegal ou abusivo precisar sair de vista antes do fechamento da época:
   - **Ocultação local imediata:** Via `HiddenDocRecord` já existente em `packages/storage`.
   - **Remoção de mídia no storage:** Via blocklist/remoção por `sha256` no endpoint Blossom/R2 descrito em [10_MEDIA_STORAGE.md](./10_MEDIA_STORAGE.md#L90-L93), sem invalidar assinaturas.

---

## 8. Tags TLV Planejadas e Alinhamento Documental

_(As tags abaixo iniciam em `45` para não colidir com as tags `43..44` reservadas em [10_MEDIA_STORAGE.md](./10_MEDIA_STORAGE.md).)_

| Tag  | Nome                 | Universo / DocType        | Formato                  | Uso                                                                      |
| :--: | :------------------- | :------------------------ | :----------------------- | :----------------------------------------------------------------------- |
| `45` | `EPOCH_DAYS`         | `.cmnt` (`CONFIG_KIND=1`) | `Uint16BE` (`2B`)        | Duração da época em dias (`7..90`, padrão `30`)                          |
| `46` | `EPOCH_AUTHOR_QUOTA` | `.cmnt` (`CONFIG_KIND=1`) | `Uint16BE` (`2B`)        | Cota máxima de criações por autor por época                              |
| `47` | `EPOCH_GRACE_DAYS`   | `.cmnt` (`CONFIG_KIND=1`) | `Uint8` (`1B`)           | Janela de carência pós-época antes do corte do `.snap`                   |
| `48` | `KEPT_MERKLE_ROOT`   | `.snap` (`SNAPSHOT=7`)    | `32B`                    | Raiz Merkle dos documentos mantidos no sync padrão                       |
| `49` | `PRUNED_MERKLE_ROOT` | `.snap` (`SNAPSHOT=7`)    | `32B`                    | Raiz Merkle dos documentos podados do sync padrão                        |
| `50` | `REVOKED_KEY_PUB`    | `.cmnt` (`CONFIG_KIND=5`) | `32B`                    | Chave pública `Ed25519` congelada/revogada                               |
| `51` | `RECOMMENDED_RELAY`  | `.cmnt` (`CONFIG_KIND=1`) | UTF-8 (`ws://`/`wss://`) | Relay recomendado para descoberta inicial (repetível; nunca obrigatório) |

### Documentos Sincronizados com esta RFC

- [x] `system-design/JORNADA_E_EDGE_CASES.md` — atualizados **E2**, **E3** (conflito congela a chave + aprovação conjunta), **E14** (selamento por época) e tabela de ciclo de vida (Seção 4).
- [x] `system-design/07_COMMUNITY_PROTOCOL_AND_SYNC.md` — atualizado `.snap` para corte de época, aprovação via `COMMUNITY_PICK` e sync em etapas com raízes Merkle.
- [x] `system-design/08_TLV_DOCUMENT_TYPES.md` — documentados `CONFIG_KIND=5` (`KEY_REVOCATION`), tags planejadas `45..51` e `.snap` com `KEPT_MERKLE_ROOT` / `PRUNED_MERKLE_ROOT`.
- [x] `system-design/09_INVT_INVESTMENTS.md` — documentados TTL padrão, cota por época e consolidação em `.snap`.

### Fatiamento Sugerido de Implementação (Respeitando `CONSTRAINTS.md`)

1. **Fase 1 — `@sintetizing/wire`:** Adicionar tags `45..51`, `ConfigKind.KEY_REVOCATION (5)` e testes em `wire.smoke.spec.ts`.
2. **Fase 2 — `@sintetizing/domain`:** Implementar cálculo determinístico de épocas, validação de cotas por época, selamento pós-carência, regra de ancestrais na preparação de snapshot, estado de chave congelada/revogada e consolidação `.invt` no `.snap`.
3. **Fase 3 — `@sintetizing/network` e `@sintetizing/storage`:** Rate-limit genérico por `pubkey` em `LocalNostrRelay` e sincronização em etapas (`gênese + snaps → mantidos + check Merkle → época aberta`).
4. **Fase 4 — `apps/web`:** Filtro transparente "sem apoio ocultos" no feed e em `.invt`, fluxo de botão de pânico / congelamento de chave e indicador de integridade de snapshot.
