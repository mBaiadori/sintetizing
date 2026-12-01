# 12 — Modelo de Segurança, Ameaças e Plano de Hardening

> Documento consolidado de segurança do **Sintetize**: mapeia o que já está protegido no código hoje, o que ainda falta implementar antes do lançamento, onde cada defesa vive na arquitetura e o impacto de cada medida.

---

## 1. Objetivo e Princípio Arquitetural

No Sintetize, **não existe servidor confiável nem administrador com superpoderes**. A segurança é construída em **camadas independentes** (_defesa em profundidade_):

1. **Camada Binária (`@sintetizing/wire`):** garante integridade criptográfica (Ed25519) e formato rígido dos pacotes TLV.
2. **Camada de Domínio (`@sintetizing/domain`):** motor determinístico local (`projectCommunityState`) que valida histórico, quórum, prazos, convites e épocas contra os demais documentos.
3. **Camada de Rede (`@sintetizing/network` + Relays + Cloudflare):** reduz ruído, spam e ataques de volume (DDoS / exaustão de disco) antes de chegarem aos usuários.
4. **Camada de Mídia (`apps/media-worker` + `media-index.ts`):** valida binários por conteúdo real (_magic bytes_), deduplica por SHA-256 e isola arquivos de execução.
5. **Camada de Interface (`apps/web`):** protege o usuário contra links/conteúdos maliciosos e nunca confia em dados não validados.

---

## 2. O que Já Existe vs. O que Falta Implementar

### 2.1. Camada Binária e Criptográfica (`packages/wire`)

- **Já existe:**
  - Cabeçalho fixo de 102 bytes com assinatura Ed25519 cobrindo cabeçalho + fita TLV (`unpackAndVerifyDocument`).
  - Validação estrita de limites de tamanho por tag e tamanho máximo de pacote (`WIRE_CONSTANTS.MAX_PACKET_SIZE`).
  - `docId` calculado via SHA-256 em tempo de execução (`calculateDocId`), impedindo divergência entre conteúdo e identificador.
- **Status:** Implementado e testado (`packages/wire/test/wire.spec.ts`).

### 2.2. Segurança do Motor de Governança (`packages/domain`)

- **Já existe (`packages/domain/src/community-engine.ts`):**
  - Cálculo determinístico de quórum sobre membros ativos (`computeQuorumRequired`, `getActiveMembersSetAt`).
  - Corte temporal de votos pelo prazo (`getLatestPicksAt` filtra `timestampMs <= evalMs`).
  - Proteção anti-Sybil na entrada acima de 5 membros ativos: dupla confirmação (_endorsement_) e rodízio/cooldown de quem convidou (`inviteRules`).
  - Rejeição e contabilização de pacotes inválidos na entrada (`rejectedPacketCount`).
- **O que ainda falta mapear/reforçar no motor:**
  - **Selamento temporal estrito por `.snap`:** rejeitar na projeção qualquer pacote com `TIMESTAMP` pertencente a uma época já fechada que não conste no snapshot aprovado (`11_EPOCHS_AND_CURATION.md`).
  - **Cota por autor por época:** limitar criação de assuntos/pedidos `.invt` por membro dentro da época aberta para conter infiltrados.
  - **Desempate de equivocação (`Double-Pick`):** garantir regra única (ex.: menor `docId` em ordem lexicográfica) caso um cliente modificado assine dois `PICK`s diferentes com o mesmo `seq` (`JORNADA_E_EDGE_CASES.md`, E7).
  - **Auditoria de borda no motor:** revisar parsing de todos os blocos TLV opcionais e entradas extremas (_fuzzing_ / testes de limites) para garantir que nenhum pacote malformado cause exceção não tratada ou travamento de UI.

### 2.3. Guardião na Porta dos Relays (`packages/network` e Infraestrutura)

- **Já existe (`packages/network/src/local-relay.ts`):**
  - Validação do envelope Nostr (`isSignedNostrEvent`, `verifyEvent`).
  - Deduplicação por tag `h` (`seenPacketHashes`) e substituição NIP-33 (`d` tag) para rascunhos.
  - Limite de payload WebSocket (`maxPayload: WIRE_CONSTANTS.MAX_PACKET_SIZE * 2`).
- **O que falta implementar (Impacto direto na rede):**
  - **Guardião _stateless_ `@sintetizing/wire` no relay:** decodificar `event.content` nos kinds `4545`, `4546`, `30545` e rodar `unpackAndVerifyDocument()` + conferir `docIdHex === tag("h")` antes de persistir ou retransmitir. _(Impacto: baixo custo de CPU, zero acoplamento com `@sintetizing/domain`, barra 100% de lixo binário/assinatura falsa na porta)._
  - **Higiene operacional contra flood/zumbis:**
    - Rate-limit por IP e por `pubkey` (eventos/minuto);
    - Limite de conexões WebSocket simultâneas por IP e de assinaturas `REQ` por socket;
    - _Heartbeat_ (`ping`/`pong`) para encerrar conexões ociosas (_Slowloris_);
    - Rejeição de eventos com `created_at` muito no futuro.
  - **Proteção de borda (Cloudflare + Firewall da VPS):**
    - Proxy reverso na Cloudflare escondendo o IP real da VPS (firewall aceitando apenas IPs da Cloudflare);
    - Rate-limit L7 na Cloudflare **sem** CAPTCHA/JS Challenge na rota WebSocket (para não quebrar clientes automáticos/app).

### 2.4. Validação de Binários, Deduplicação e Exclusão de Mídia (`apps/media-worker` + `packages/domain/src/media-index.ts`)

- **Já existe:**
  - **Validação rápida de binário (`apps/media-worker/src/security.ts`):** `inspectMagicBytes()` verifica assinatura real dos bytes (WebP `RIFF...WEBP`, PDF `%PDF-`, Office/ODF `PK\x03\x04`, UTF-8 estrito sem byte nulo para `.md/.txt/.csv`), além de limite de tamanho por MIME (`MEDIA_MIME_MAX_BYTES`).
  - **Hash e deduplicação (`computeSha256Hex` + `media-index.ts`):** arquivos são endereçados pelo SHA-256 (`x === expectedSha256` na autorização Blossom `kind 24242`). Uploads idênticos geram o mesmo hash, evitando duplicação física no storage e consolidando múltiplos usos no índice (`buildCommunityFilesIndex`).
- **O que falta implementar / reforçar:**
  - **Resposta explícita de deduplicação no upload:** garantir que um `HEAD` / pré-checagem por `sha256` (ou retorno rápido no `PUT`) evite reenvio de bytes pela rede quando o binário idêntico já existir no storage.
  - **Política restritiva de exclusão + `.snap`:**
    - Arquivos referenciados em propostas/decisões vigentes **não devem** ser deletáveis arbitrariamente por usuários comuns (para não quebrar provas nem apagar histórico por acidente).
    - Remoção administrativa/legal no storage deve ocorrer apenas via **blocklist/tombstone por `sha256`** no `media-worker`, mantendo as assinaturas dos documentos intactas.
    - Limpeza segura de arquivos órfãos (rascunhos descartados / itens sem apoio) deve ser coordenada com o fechamento de época (`.snap`), garantindo que nenhum arquivo ligado a decisão mantida em `KEPT_MERKLE_ROOT` seja removido inadvertidamente.
  - **Isolamento de execução:** servir anexos com `X-Content-Type-Options: nosniff` e `Content-Disposition: attachment` (especialmente para `.txt`, `.csv`, `.md`, `.pdf`) em domínio/worker isolado do app principal.

### 2.5. Casos Contínuos que Não Podem Ser 100% Travados na Entrada

Mesmo com `@sintetizing/wire` e rate-limit, **um membro infiltrado com chave válida** ainda pode criar propostas irrelevantes ou spam dentro da cota permitida. Isso não pode ser bloqueado 100% por validação sintática na entrada sem centralizar a rede.

- **Defesa contínua adotada pelo protocolo:**
  - **Picking (curadoria social):** propostas e assuntos sem apoio de outros membros ficam isolados da visualização principal (`README.md`, seção 5).
  - **Snapshots (`.snap`):** ao encerrar cada época, o ruído sem apoio e trocas intermediárias são movidos para `PRUNED_MERKLE_ROOT`, limpando continuamente o peso da rede para os clientes leves (`07_COMMUNITY_PROTOCOL_AND_SYNC.md`, seção 5.2).

---

## 3. Constantes Centrais e Os 4 Fluxos de Segurança

### 3.1. Arquivo Central de Constantes (`packages/wire/src/security-defaults.ts`)

Para evitar constantes espalhadas pelo código e permitir evolução governada sem comprometer a infraestrutura, os parâmetros ficam centralizados em **3 camadas**:

1. **Camada 1 — Invariantes do Protocolo (`PROTOCOL_INVARIANTS`):** imutáveis (`HEADER_SIZE`, `MAX_PACKET_SIZE`, etc.) para preservar compatibilidade entre todos os clientes.
2. **Camada 2 — Dados Avançados da Comunidade (`COMMUNITY_ADVANCED_DEFAULTS`):** valores de _cold start_ com guardrails `[min, max]` que a comunidade pode evoluir via novas versões `.cmnt` (tag repetível `Tag.ADVANCED_PARAM = 46`, 6 bytes por parâmetro `[paramId: Uint16BE | value: Uint32BE]`):
   - `maxClockSkewSec` (tolerância de data futura)
   - `epochDays` (duração da época `.snap`)
   - `snapshotGraceDays` (carência antes de selar a época)
   - `maxSubjectsPerEpoch`, `maxProposalsPerEpoch`, `maxInvtPerEpoch` (cotas anti-flood por autor/época)
   - `bootstrapMaxMembers`, `inviteRotationWindow` (travas anti-Sybil de convite)
   - `mediaOrphanDays`, `maxMediaBytesPerFile` (gestão de mídia)
3. **Camada 3 — Proteção Física do Relay (`RELAY_INFRA_DEFAULTS`):** limites de conexões/IP, eventos/min e bytes/min por IP/`pubkey`, assinaturas por socket e timeout de conexões ociosas. Sempre controlados pelo operador da VPS (via defaults + override por ENV), nunca afrouxáveis por votação externa.

### 3.2. Os 4 Fluxos Ponta a Ponta

1. **Fluxo 1 — Porta do Relay (Anti-Spam de Rede + Guardião TLV):**
   Conexão (Cloudflare sem CAPTCHA no WebSocket) → checagem de `maxConnectionsPerIp` + _heartbeat_ → rate-limit (`maxEventsPerMinPerIp`, `maxBytesPerMinPerIp`, `maxEventsPerMinPerPub`) → `verifyEvent()` + janela de `created_at` → `unpackAndVerifyDocument()` + `docIdHex === tag("h")` nos kinds `4545`/`4546`/`30545` → deduplicação e retransmissão.
2. **Fluxo 2 — Cold Start e Evolução no `.cmnt`:**
   Gênesis nasce sem precisar enviar `ADVANCED_PARAM` (herda `COMMUNITY_ADVANCED_DEFAULTS`) → membro ativo propõe `.cmnt vN` alterando só os campos desejados → `@sintetizing/wire` valida `[min, max]` e ignora `paramId` desconhecido (_forward compatibility_) → aprovado por quórum de `COMMUNITY_PICK`, o motor faz _merge_ determinístico sobre a cadeia vigente (`{ ...DEFAULTS, ...v1, ...vN }`).
3. **Fluxo 3 — Anti-Spam Lógico + Limpeza Contínua (Picking + `.snap`):**
   Motor aplica cotas por época, selamento temporal `.snap` e desempate determinístico de equivocação (`same seq` → menor `docId`); na UI, itens sem apoio ficam fora da lista principal (_picking_); ao fechar a época, o `.snap` poda ruído sem apoio para `PRUNED_MERKLE_ROOT`.
4. **Fluxo 4 — Gestão de Conteúdo e Mídia (Validação + Deduplicação + Exclusão Segura):**
   Pré-checagem `HEAD /<sha256>` evita reupload de binário idêntico → `PUT` valida Blossom `kind 24242` + `inspectMagicBytes()` + limite de tamanho → entrega com `X-Content-Type-Options: nosniff` e `Content-Disposition: attachment` → exclusão restritiva via blocklist por `sha256` (moderação) e limpeza de órfãos apenas após `mediaOrphanDays` fora de `KEPT_MERKLE_ROOT`.

---

## 4. Resumo Executivo: Problema × Solução

| #     | Problema Identificado                                                        | Solução Proposta                                                                                                                                                                                                                                                            | Onde Implementar                                                  | Status Atual                                                                         |
| :---- | :--------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| **1** | **Falta de documentação estruturada de segurança**                           | Consolidar ameaças, defesas existentes, lacunas e responsabilidades por camada neste documento.                                                                                                                                                                             | `system-design/12_SECURITY_MODEL_AND_HARDENING.md`                | **Implementado**                                                                     |
| **2** | **Casos impossíveis de travar 100% na entrada (spam de chave válida)**       | Estratégia contínua de **picking** (ocultar itens sem apoio) + **snapshots (`.snap`)** selando épocas e podando ruído.                                                                                                                                                      | `@sintetizing/domain` + `apps/web`                                | **Implementado** (cotas/época, selamento `.snap` e picking)                          |
| **3** | **Exclusão de arquivos é arriscada (perda de dados ou quebra de histórico)** | Proibir `DELETE` direto (`405`), usar blocklist por `sha256` (`410`) para takedown e GC apenas sobre `pending/` após `mediaOrphanDays`.                                                                                                                                     | `apps/media-worker/src/handler.ts` + `@sintetizing/domain`        | **Implementado**                                                                     |
| **4** | **Validação e duplicação de binários de mídia**                              | Validar _magic bytes_ + tamanho no upload, pré-checagem `HEAD /<sha256>`, deduplicação CAS e headers `nosniff` + `CSP sandbox` + `attachment`.                                                                                                                              | `apps/media-worker/src/` + `apps/web/src/utils/media-client.ts`   | **Implementado**                                                                     |
| **5** | **Segurança do motor e propagação na rede**                                  | (a) Arquivo central de constantes + `Tag.ADVANCED_PARAM (46)` no `.cmnt`; (b) Guardião `@sintetizing/wire` + rate-limit + heartbeat no relay; (c) Equivocação determinística, cotas/época e selamento `.snap` no motor; (d) Cloudflare L7 sem CAPTCHA no WebSocket (infra). | `packages/wire`, `packages/network`, `packages/domain`, Infra/VPS | **Implementado no código** (pendente apenas config da Cloudflare na VPS em produção) |

---

## 5. Próximos Passos Antes do Lançamento (Preparação para Validação)

1. **Fechar o Guardião do Relay (`packages/network/src/local-relay.ts`):**
   - Integrar `unpackAndVerifyDocument()` para kinds `4545`/`4546`/`30545` + rate-limit por IP/`pubkey` + timeout de conexões ociosas.
   - _Impacto:_ evita que lixo binário e flood de disco se espalhem pelos relays comunitários sem acoplar regras de governança.
2. **Completar travas temporais e de cota no Motor (`packages/domain`):**
   - Garantir testes automatizados para equivocação (`same seq`), selamento de época (`.snap`) e cota por autor.
3. **Endurecer Mídia (`apps/media-worker`):**
   - Garantir cabeçalhos seguros de download (`nosniff`, `attachment`), pré-checagem de deduplicação por SHA-256 e política de tombstone/blocklist.
4. **Checklist de Testes de Validação (Pré-lançamento):**
   - Suite de testes adversariais simulando: pacote adulterado, _Clock Spoofing_, _Double-Pick_, flood WebSocket, upload de executável renomeado para `.webp`/`.pdf` e upload duplicado.
