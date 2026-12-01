# 10 — Especificação Enxuta de Mídia, Arquivos e Vídeos

> **Objetivo:** Trazer imagens e PDFs para dentro da plataforma sem inflar pacotes TLV (`<= 100 KB`), evitando arquivos duplicados entre propostas e sínteses, com controle claro de retenção, responsabilidade operacional e segurança.

---

## 1. Decisões de Arquitetura (Resumo)

1. **Identificador único por conteúdo (`SHA-256`):**
   Arquivos internos são endereçados pelo hash `SHA-256` dos bytes finais — nunca por URL fixa de servidor. Se 10 propostas, rascunhos e a síntese apontarem para o mesmo arquivo, **existe apenas 1 cópia no storage**.
2. **Binários fora do TLV e dos relays Nostr:**
   Pacotes `.stze` e `.chat` carregam apenas o ponteiro `FIELD_MEDIA (43)`. Os arquivos ficam em **Cloudflare R2** (egresso zero) atrás de um contrato HTTP compatível com **Blossom** (`HEAD /<sha256>`, `GET /<sha256>`, `PUT /upload`).
3. **Compressão agressiva no navegador:**
   Imagens são reduzidas para no máximo **`1280px`** e convertidas para **WebP (`0.70`)** no cliente (removendo EXIF/GPS) _antes_ do cálculo do `SHA-256`. PDFs preservam os bytes originais com teto enxuto de **`2 MB`**.
4. **Vídeos fora do bucket:**
   Vídeos não entram no R2. A comunidade publica na sua conta externa (YouTube, PeerTube, Vimeo) e referencia a URL via **`FIELD_LINK (28)`** já existente.
5. **Aba "Arquivos da Comunidade":**
   Projeção local construída direto do `IndexedDB` — agrega todos os `FIELD_MEDIA` e links de vídeo da comunidade em uma biblioteca única com botão para **reusar** em qualquer proposta ou síntese.

---

## 2. Contrato Binário (`@sintetizing/wire`)

Mantém o envelope padrão de 102 bytes + fita TLV e o teto de **100 KB** ([CONSTRAINTS.md](../CONSTRAINTS.md)).

### Novas Tags TLV (`43..45`)

| Tag  | Nome                             | Onde entra                                                 | Conteúdo / Formato                                                                              |
| :--: | :------------------------------- | :--------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| `43` | `FIELD_MEDIA`                    | `.stze` (`PROPOSAL`, `EXECUTION`) e `.chat` (`CHAT_DRAFT`) | Ponteiro compacto para arquivo interno (`fieldId`, `label`, `sha256`, `mimeType`, `sizeBytes`)  |
| `44` | `MEDIA_SERVER_URL` _(opcional)_  | `.cmnt` (`CONFIG`)                                         | URL base de servidor Blossom próprio da comunidade (substitui o padrão da plataforma)           |
| `45` | `MEDIA_ORPHAN_DAYS` _(opcional)_ | `.cmnt` (`CONFIG`)                                         | `Uint16` (`1..365`, padrão `15`): dias até expirar arquivos órfãos/não publicados da comunidade |

### Schema Lógico (`StructuredMediaField`)

```typescript
export interface StructuredMediaField {
  readonly fieldId: string; // ID do campo para pareamento no Diff N x N
  readonly label: string; // Título legível (ex.: "Orçamento Assinado.pdf")
  readonly sha256: string; // 64 hex chars (32 bytes no binário) — ID canônico do arquivo
  readonly mimeType: string; // MIME permitido (ex.: "image/webp", "application/pdf")
  readonly sizeBytes: number; // Tamanho final em bytes
}
```

> **Impacto no Diff ($N \times N$):** A comparação de dois campos `FIELD_MEDIA` em propostas diferentes resume-se a `a.sha256 === b.sha256`.

---

## 3. Limites, Compressão e Fluxo de Upload

| Tipo                      | Processamento no navegador                                                                          | MIME aceito                                                         | Teto pós-compressão |
| :------------------------ | :-------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------ | :-----------------: |
| **Imagem**                | Redimensionar (máx. `1280px` no maior lado) + converter para `image/webp` (`0.70`) + strip EXIF/GPS | `image/webp`, `image/png`, `image/jpeg` _(convertidos para WebP)_   |     **500 KB**      |
| **Texto / Planilha leve** | Sem alteração de bytes (UTF-8 estrito, servido com `nosniff` + `attachment`)                        | `text/markdown` (`.md`), `text/plain` (`.txt`), `text/csv` (`.csv`) |     **500 KB**      |
| **Documento / Planilha**  | Sem alteração de bytes (magic bytes `%PDF-` ou ZIP `PK` p/ Office/ODF)                              | `application/pdf`, `.docx`, `.xlsx`, `.odt`, `.ods`                 |      **2 MB**       |
| **Vídeo**                 | Não sobe para o R2 — usar `FIELD_LINK (28)`                                                         | URL `https://` de plataforma externa                                |          —          |

```text
[Arquivo selecionado]
   │
   ├─► 1. Comprime/valida no cliente ──► calcula sha256(bytes)
   │
   ├─► 2. HEAD /<sha256> no servidor de mídia
   │       ├─ 200 OK (já existe) ──► pula upload, reutiliza sha256
   │       └─ 404 Not Found      ──► 3. PUT /upload (assinado pelo membro) -> salva no R2
   │
   └─► 4. Grava apenas FIELD_MEDIA { fieldId, label, sha256, mimeType, sizeBytes } no .stze/.chat
```

- **Cache na borda:** Respostas `GET /<sha256>` servem com `Cache-Control: public, max-age=31536000, immutable`.
- **Verificação na leitura:** O cliente valida localmente `SHA-256(bytes) === field.sha256` antes de exibir ou liberar download.

---

## 4. Aba "Arquivos da Comunidade" e Vídeos

Derivada localmente dos documentos já sincronizados no `IndexedDB` (sem API extra de listagem):

1. **Fonte de dados:** Todos os blocos `FIELD_MEDIA` e `FIELD_LINK` (de vídeo) presentes nos pacotes `.stze` ativos (com filtro opcional para incluir `.chat`).
2. **Deduplicação:** Itens com o mesmo `sha256` aparecem uma única vez com nome/legenda mais recente, tipo, tamanho, hash curto (`#a3f9c1`) e contador _"Usado em X propostas"_.
3. **Filtros:** `Todos` · `Imagens` · `Documentos (PDF)` · `Vídeos (Links)`.
4. **Reuso:** Seletor _"Escolher dos arquivos da comunidade"_ dentro do editor de propostas e sínteses.
5. **Segurança na UI:** Links de vídeo abrem com validação `https://` e sem HTML arbitrário (`dangerouslySetInnerHTML`), sinalizando que dependem da plataforma externa, enquanto imagens e PDFs são verificados por hash.

---

## 5. Distribuição, Governança e Segurança do Servidor

### 5.1. Privilégios de Edição e Remoção de Tags

No protocolo do Sintetize, documentos assinados são **criptograficamente imutáveis** — ninguém "edita" ou "remove" uma tag de um pacote já publicado sem invalidar a assinatura Ed25519:

| Ação                                                            | Quem tem permissão                                                              | Como funciona                                                                                               |
| :-------------------------------------------------------------- | :------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------- |
| **Alterar/remover `FIELD_MEDIA` em rascunho (`.chat`)**         | Apenas o **autor** (`authorPub`)                                                | Publica uma nova versão do rascunho substituível (`CHAT_DRAFT`) ou o marca como `DELETED`.                  |
| **Alterar/remover `FIELD_MEDIA` em proposta (`.stze`)**         | **Ninguém** edita o passado; qualquer **membro ativo** pode criar nova proposta | Cria uma nova ramificação (`PARENT_HASH`) sem aquele anexo. Propostas congeladas são imutáveis para sempre. |
| **Alterar `MEDIA_ORPHAN_DAYS` ou `MEDIA_SERVER_URL` (`.cmnt`)** | Proposto por qualquer **membro ativo**; aprovado apenas por **quórum**          | Publica nova versão `.cmnt` (`v2+`), que só entra em vigor após atingir o quórum via `COMMUNITY_PICK`.      |
| **Alterar metadados/pins/blocklist no R2**                      | Apenas o **serviço de mídia** (Worker/GC) e **operador autorizado**             | Usuários comuns nunca possuem acesso de escrita/remoção direta aos metadados do bucket.                     |

### 5.2. Controle do Ciclo de Vida das Mídias (Protocolo × Serviço Dedicado)

O protocolo TLV (`.stze`/`.cmnt`/`.chat`) é **declarativo e passivo** — ele registra hashes e regras, mas **não executa código nem dispara exclusões sozinho**. Quem gerencia o ciclo de vida é um **serviço dedicado de mídia** (Cloudflare Worker + Cron/Indexador):

1. **Upload temporário (`pinned = false`):** Todo arquivo novo enviado via `PUT /upload` entra marcado como temporário (com data de expiração inicial).
2. **Fixação automática (`pinning`):** Um indexador dedicado lê os documentos `.stze` e `.cmnt` válidos da comunidade nos relays. Ao encontrar um `sha256` referenciado em proposta ou regra publicada, marca o objeto como **`pinned = true`** (imune à limpeza automática).
3. **Limpeza automática (GC Cron):** Periodicamente, o serviço calcula o prazo efetivo `min(MEDIA_ORPHAN_DAYS, teto_do_servidor)` (teto padrão na plataforma oficial: **30 dias**). Arquivos ainda com `pinned = false` (rascunhos `.chat` abandonados ou uploads não publicados) que ultrapassarem esse prazo são removidos do R2.
4. **Propostas congeladas/aprovadas:** Nunca expiram no GC automático enquanto o serviço existir, preservando a auditoria histórica.
5. **Remoção manual (Takedown):** Reservada exclusivamente ao **operador do servidor** para casos legais/abuso (DMCA, conteúdo ilícito), removendo o blob e incluindo o `sha256` na blocklist.

### 5.3. Quem Configura e Mantém o R2 (Distribuição)

A especificação suporta dois modos operacionais sem alterar o cliente ou o formato TLV:

- **Modo Plataforma (Padrão):** A equipe mantenedora do Sintetize configura e mantém a conta Cloudflare (R2 + Worker + CDN) como endpoint padrão do app, arcando com a cota gratuita/gerenciada e aplicando o teto do servidor.
- **Modo Soberano / Comunidade (Self-Hosted):** Qualquer comunidade ou federação que deseje autonomia total configura sua própria conta R2 (ou VPS com Blossom), registra a URL no `.cmnt` via tag `MEDIA_SERVER_URL (44)` (aprovada por quórum) e passa a administrar sua própria infraestrutura e prazos.

### 5.4. Políticas de Segurança, Acesso e Auditoria

1. **Autenticação de Upload (Zero upload anônimo):**
   `PUT /upload` exige autorização assinada pelo membro (envelope assinado estilo Blossom `kind 24242` contendo `sha256`, `authorPub`, `communityId` e expiração curta de ~5 min), além de checagem de associação/rate-limit antes de liberar a gravação.
2. **Validação estrita de conteúdo:**
   O Worker valida **magic bytes** reais do arquivo (garantindo que é WebP ou PDF válido, não confiando apenas no header `Content-Type`), tamanho máximo (`500 KB` imagem / `2 MB` PDF) e blocklist de hashes banidos.
3. **Proteção contra sobrescrita e exclusão não autorizada:**
   - **Zero `DELETE` para clientes:** Nenhum usuário pode apagar objetos no R2 (como o arquivo é deduplicado por hash, apagar quebraria referências de terceiros).
   - **Imutabilidade por chave:** Se o `sha256` já existe no bucket, o servidor **nunca sobrescreve** — retorna sucesso idempotente.
   - **Credenciais isoladas:** Chaves S3/R2 ficam restritas ao Worker/secrets no servidor; o navegador nunca recebe credenciais amplas do bucket.
4. **Política de Leitura:**
   - **Listagem desabilitada:** `ListObjects` bloqueado; arquivos são acessados apenas pelo `sha256` exato (256 bits, inviável de enumerar).
   - **Comunidades abertas:** Leitura via `GET /<sha256>` cacheada na CDN. _(Para comunidades privadas no futuro: cifragem AES-GCM no cliente antes do upload, mantendo o bucket cego)._
5. **Trilha de Auditoria:**
   O serviço mantém log estruturado de eventos críticos:
   - `UPLOAD`: `{ sha256, uploaderPub, communityId, sizeBytes, mimeType, timestamp }`
   - `PIN`: `{ sha256, communityId, sourceDocId, timestamp }`
   - `DELETE`: `{ sha256, reason ("ORPHAN_EXPIRED" | "MODERATION_TAKEDOWN"), actor ("GC_CRON" | operatorId), timestamp }`

---

## 6. Plano de Implementação em Fatias

1. **`packages/wire` & `packages/domain`:** Adicionar tags `FIELD_MEDIA (43)`, `MEDIA_SERVER_URL (44)` e `MEDIA_ORPHAN_DAYS (45)`, codec/validador e suporte no `proposal-diff.ts`.
2. **Serviço de Mídia (Cloudflare Worker + R2):** Implementar `HEAD /<sha256>`, `GET /<sha256>`, `PUT /upload` (assinatura + magic bytes + auditoria) e Cron de pinning/GC.
3. **`apps/web`:** Compressão WebP (`1280px`, `0.70`, máx. `500 KB`) no navegador, limite `2 MB` para PDFs, seletor de reuso no editor e aba **"Arquivos"** no `NavigationRail`.
