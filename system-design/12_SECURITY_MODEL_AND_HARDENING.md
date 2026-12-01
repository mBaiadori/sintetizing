# 12 — Modelo de Segurança, Ameaças e Plano de Hardening

> Documento consolidado de segurança do **Sintetize**: mapeia o que já está protegido no código hoje, o que ainda falta implementar antes do lançamento, onde cada defesa vive na arquitetura e o impacto de cada medida.

---

## 1. Objetivo e Princípio Arquitetural

No Sintetize, **não existe servidor confiável nem administrador com superpoderes**. A segurança é construída em **camadas independentes** (*defesa em profundidade*):

1. **Camada Binária (`@sintetizing/wire`):** garante integridade criptográfica (Ed25519) e formato rígido dos pacotes TLV.
2. **Camada de Domínio (`@sintetizing/domain`):** motor determinístico local (`projectCommunityState`) que valida histórico, quórum, prazos, convites e épocas contra os demais documentos.
3. **Camada de Rede (`@sintetizing/network` + Relays + Cloudflare):** reduz ruído, spam e ataques de volume (DDoS / exaustão de disco) antes de chegarem aos usuários.
4. **Camada de Mídia (`apps/media-worker` + `media-index.ts`):** valida binários por conteúdo real (*magic bytes*), deduplica por SHA-256 e isola arquivos de execução.
5. **Camada de Interface (`apps/web`):** protege o usuário contra links/conteúdos maliciosos e nunca confia em dados não validados.

---

## 2. O que Já Existe vs. O que Falta Implementar

### 2.1. Camada Binária e Criptográfica (`packages/wire`)
* **Já existe:**
  * Cabeçalho fixo de 102 bytes com assinatura Ed25519 cobrindo cabeçalho + fita TLV (`unpackAndVerifyDocument`).
  * Validação estrita de limites de tamanho por tag e tamanho máximo de pacote (`WIRE_CONSTANTS.MAX_PACKET_SIZE`).
  * `docId` calculado via SHA-256 em tempo de execução (`calculateDocId`), impedindo divergência entre conteúdo e identificador.
* **Status:** Implementado e testado (`packages/wire/test/wire.spec.ts`).

### 2.2. Segurança do Motor de Governança (`packages/domain`)
* **Já existe (`packages/domain/src/community-engine.ts`):**
  * Cálculo determinístico de quórum sobre membros ativos (`computeQuorumRequired`, `getActiveMembersSetAt`).
  * Corte temporal de votos pelo prazo (`getLatestPicksAt` filtra `timestampMs <= evalMs`).
  * Proteção anti-Sybil na entrada acima de 5 membros ativos: dupla confirmação (*endorsement*) e rodízio/cooldown de quem convidou (`inviteRules`).
  * Rejeição e contabilização de pacotes inválidos na entrada (`rejectedPacketCount`).
* **O que ainda falta mapear/reforçar no motor:**
  * **Selamento temporal estrito por `.snap`:** rejeitar na projeção qualquer pacote com `TIMESTAMP` pertencente a uma época já fechada que não conste no snapshot aprovado (`11_EPOCHS_AND_CURATION.md`).
  * **Cota por autor por época:** limitar criação de assuntos/pedidos `.invt` por membro dentro da época aberta para conter infiltrados.
  * **Desempate de equivocação (`Double-Pick`):** garantir regra única (ex.: menor `docId` em ordem lexicográfica) caso um cliente modificado assine dois `PICK`s diferentes com o mesmo `seq` (`JORNADA_E_EDGE_CASES.md`, E7).
  * **Auditoria de borda no motor:** revisar parsing de todos os blocos TLV opcionais e entradas extremas (*fuzzing* / testes de limites) para garantir que nenhum pacote malformado cause exceção não tratada ou travamento de UI.

### 2.3. Guardião na Porta dos Relays (`packages/network` e Infraestrutura)
* **Já existe (`packages/network/src/local-relay.ts`):**
  * Validação do envelope Nostr (`isSignedNostrEvent`, `verifyEvent`).
  * Deduplicação por tag `h` (`seenPacketHashes`) e substituição NIP-33 (`d` tag) para rascunhos.
  * Limite de payload WebSocket (`maxPayload: WIRE_CONSTANTS.MAX_PACKET_SIZE * 2`).
* **O que falta implementar (Impacto direto na rede):**
  * **Guardião *stateless* `@sintetizing/wire` no relay:** decodificar `event.content` nos kinds `4545`, `4546`, `30545` e rodar `unpackAndVerifyDocument()` + conferir `docIdHex === tag("h")` antes de persistir ou retransmitir. *(Impacto: baixo custo de CPU, zero acoplamento com `@sintetizing/domain`, barra 100% de lixo binário/assinatura falsa na porta).*
  * **Higiene operacional contra flood/zumbis:**
    * Rate-limit por IP e por `pubkey` (eventos/minuto);
    * Limite de conexões WebSocket simultâneas por IP e de assinaturas `REQ` por socket;
    * *Heartbeat* (`ping`/`pong`) para encerrar conexões ociosas (*Slowloris*);
    * Rejeição de eventos com `created_at` muito no futuro.
  * **Proteção de borda (Cloudflare + Firewall da VPS):**
    * Proxy reverso na Cloudflare escondendo o IP real da VPS (firewall aceitando apenas IPs da Cloudflare);
    * Rate-limit L7 na Cloudflare **sem** CAPTCHA/JS Challenge na rota WebSocket (para não quebrar clientes automáticos/app).

### 2.4. Validação de Binários, Deduplicação e Exclusão de Mídia (`apps/media-worker` + `packages/domain/src/media-index.ts`)
* **Já existe:**
  * **Validação rápida de binário (`apps/media-worker/src/security.ts`):** `inspectMagicBytes()` verifica assinatura real dos bytes (WebP `RIFF...WEBP`, PDF `%PDF-`, Office/ODF `PK\x03\x04`, UTF-8 estrito sem byte nulo para `.md/.txt/.csv`), além de limite de tamanho por MIME (`MEDIA_MIME_MAX_BYTES`).
  * **Hash e deduplicação (`computeSha256Hex` + `media-index.ts`):** arquivos são endereçados pelo SHA-256 (`x === expectedSha256` na autorização Blossom `kind 24242`). Uploads idênticos geram o mesmo hash, evitando duplicação física no storage e consolidando múltiplos usos no índice (`buildCommunityFilesIndex`).
* **O que falta implementar / reforçar:**
  * **Resposta explícita de deduplicação no upload:** garantir que um `HEAD` / pré-checagem por `sha256` (ou retorno rápido no `PUT`) evite reenvio de bytes pela rede quando o binário idêntico já existir no storage.
  * **Política restritiva de exclusão + `.snap`:**
    * Arquivos referenciados em propostas/decisões vigentes **não devem** ser deletáveis arbitrariamente por usuários comuns (para não quebrar provas nem apagar histórico por acidente).
    * Remoção administrativa/legal no storage deve ocorrer apenas via **blocklist/tombstone por `sha256`** no `media-worker`, mantendo as assinaturas dos documentos intactas.
    * Limpeza segura de arquivos órfãos (rascunhos descartados / itens sem apoio) deve ser coordenada com o fechamento de época (`.snap`), garantindo que nenhum arquivo ligado a decisão mantida em `KEPT_MERKLE_ROOT` seja removido inadvertidamente.
  * **Isolamento de execução:** servir anexos com `X-Content-Type-Options: nosniff` e `Content-Disposition: attachment` (especialmente para `.txt`, `.csv`, `.md`, `.pdf`) em domínio/worker isolado do app principal.

### 2.5. Casos Contínuos que Não Podem Ser 100% Travados na Entrada
Mesmo com `@sintetizing/wire` e rate-limit, **um membro infiltrado com chave válida** ainda pode criar propostas irrelevantes ou spam dentro da cota permitida. Isso não pode ser bloqueado 100% por validação sintática na entrada sem centralizar a rede.
* **Defesa contínua adotada pelo protocolo:**
  * **Picking (curadoria social):** propostas e assuntos sem apoio de outros membros ficam isolados da visualização principal (`README.md`, seção 5).
  * **Snapshots (`.snap`):** ao encerrar cada época, o ruído sem apoio e trocas intermediárias são movidos para `PRUNED_MERKLE_ROOT`, limpando continuamente o peso da rede para os clientes leves (`07_COMMUNITY_PROTOCOL_AND_SYNC.md`, seção 5.2).

---

## 3. Resumo Executivo: Problema × Solução

| # | Problema Identificado | Solução Proposta | Onde Implementar | Status Atual |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Falta de documentação estruturada de segurança** | Consolidar ameaças, defesas existentes, lacunas e responsabilidades por camada neste documento. | `system-design/12_SECURITY_MODEL_AND_HARDENING.md` | **Feito agora** |
| **2** | **Casos impossíveis de travar 100% na entrada (spam de chave válida)** | Estratégia contínua de **picking** (ocultar itens sem apoio) + **snapshots (`.snap`)** podando ruído a cada época. | `@sintetizing/domain` + `apps/web` | **Parcial** (picking/UI ok; `.snap` em evolução) |
| **3** | **Exclusão de arquivos é arriscada (perda de dados ou quebra de histórico)** | Proibir deleção arbitrária; usar blocklist por `sha256` apenas para moderação e coordenar limpeza de órfãos com o `.snap`. | `apps/media-worker` + `@sintetizing/domain` | **A implementar** |
| **4** | **Validação e duplicação de binários de mídia** | Validar *magic bytes* + tamanho no upload, indexar por SHA-256 e deduplicar binários idênticos antes/durante o envio. | `apps/media-worker/src/security.ts` + `media-index.ts` | **Parcial** (*magic bytes* e SHA-256 ok; pré-checagem/headers a reforçar) |
| **5** | **Segurança do motor e propagação na rede** | (a) Guardião `@sintetizing/wire` + rate-limit no relay; (b) Cloudflare L7 sem CAPTCHA no WebSocket; (c) Selamento `.snap`, cota por época e desempate de equivocação no motor. | `packages/network/src/local-relay.ts`, `packages/domain`, Infra/VPS | **Parcial** (núcleo criptográfico ok; guardião no relay e cotas/épocas a fechar) |

---

## 4. Próximos Passos Antes do Lançamento (Preparação para Validação)

1. **Fechar o Guardião do Relay (`packages/network/src/local-relay.ts`):**
   * Integrar `unpackAndVerifyDocument()` para kinds `4545`/`4546`/`30545` + rate-limit por IP/`pubkey` + timeout de conexões ociosas.
   * *Impacto:* evita que lixo binário e flood de disco se espalhem pelos relays comunitários sem acoplar regras de governança.
2. **Completar travas temporais e de cota no Motor (`packages/domain`):**
   * Garantir testes automatizados para equivocação (`same seq`), selamento de época (`.snap`) e cota por autor.
3. **Endurecer Mídia (`apps/media-worker`):**
   * Garantir cabeçalhos seguros de download (`nosniff`, `attachment`), pré-checagem de deduplicação por SHA-256 e política de tombstone/blocklist.
4. **Checklist de Testes de Validação (Pré-lançamento):**
   * Suite de testes adversariais simulando: pacote adulterado, *Clock Spoofing*, *Double-Pick*, flood WebSocket, upload de executável renomeado para `.webp`/`.pdf` e upload duplicado.
