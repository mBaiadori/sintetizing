# ADR 003: Síntese por IA via Export/Import em Fases e Deduplicação Universal de Propostas

- **Status:** Aceito
- **Data:** 2026-12-09
- **Contexto:**
  O Sintetize precisa apoiar comunidades a transformar debates longos e múltiplas propostas concorrentes em propostas de síntese claras sem gerar custo operacional fixo de API/GPU na etapa atual, mantendo a soberania local dos usuários (Invariante 4 — a IA nunca vota, nunca veta e nunca publica documentos sem revisão e assinatura humana Ed25519).
  Ao mesmo tempo, quando vários participantes usam ferramentas de IA (ou redigem propostas idênticas offline), podem surgir propostas semanticamente idênticas que fragmentariam apoios (`Pick`) e poluiriam o grafo e a rede.

- **Decisão:**

  1. **Pilar 1 — Deduplicação Universal de Propostas (`contentHash`):**
     - Toda proposta (`DocType.PROPOSAL`) possui um `contentHashHex` determinístico (SHA-256) calculado sobre o seu conteúdo semântico normalizado: `scope`, `title` (NFC + espaços normalizados), `deadlineUnixSeconds` e `fields` ordenados (ignorando `fieldId`, normalizando textos e hashes de mídia).
     - Ficam explicitamente fora do hash: `authorPub`, `authorName`, `seq`, `timestampMs`, `signature` e `parentHashHex` (impedindo duplicatas idênticas apenas por troca de ramificação ou autor).
     - **Na UI (`apps/web`):** antes de assinar e publicar, o editor verifica se já existe uma proposta aberta com o mesmo `contentHashHex` no Assunto e bloqueia a duplicação, oferecendo ir direto à proposta existente para apoiar (`Pick`).
     - **Na projeção (`packages/domain`):** em caso de publicação concorrente offline, todos os nós resolvem deterministicamente mantendo a proposta mais antiga (`menor timestampMs`, desempate por menor `docIdHex`). As duplicatas são colapsadas (`duplicateOfDocIdHex` e `supersededByDocIdHex` apontando para a canônica) para nunca dividir votos.
     - **Na borda do Relay (`packages/network`):** quando `enforceSintetizeGuardian` está ativo, o `LocalNostrRelay` rejeita pacotes `PROPOSAL` com `(communityId, scope, contentHashHex)` já conhecido, poupando banda e armazenamento.

  2. **Pilar 2 — Síntese por IA em 3 Fases com Contrato Único (`sintetize-proposal-v1`):**
     - **Fase 1 (Atual — Custo € 0):**
       - **Exportar `.md`:** o usuário baixa um arquivo `.md` pronto para anexar em qualquer chat de IA que já possua (Gemini, Claude, ChatGPT, Ollama), tanto no nível do Assunto ("Exportar assunto para IA") quanto no Editor ("Exportar modelo para IA"). O arquivo contém o prompt de Secretário Neutro, o contexto estruturado do Assunto/propostas/Oficina e a especificação do formato JSON de **1 única proposta** (`sintetize-proposal-v1`).
       - **Importar Proposta:** o usuário cola a resposta da IA ou envia um arquivo `.json`/`.md`/`.txt` (teto de 100 KB). Um parser estrito na camada de domínio extrai e valida todos os campos contra os limites do protocolo `@sintetizing/wire` (sem `MEDIA` fabricada, URLs estritamente `http://`/`https://`, limites de bytes UTF-8), exibindo pré-visualização e alerta imediato caso já exista proposta idêntica via `contentHashHex`.
       - A proposta importada é carregada exclusivamente no **Editor de Proposta** para revisão e assinatura humana.
     - **Fase 2 (Futura — BYOK / Ollama Local):**
       - O usuário poderá conectar sua própria API key ou modelo local no aparelho reutilizando exatamente o mesmo serializador de contexto, contrato `sintetize-proposal-v1` e pipeline de validação/deduplicação.
     - **Fase 3 (Futura — Serviço `/ai` para Grandes Impasses + Extrator de Mídia por `sha256`):**
       - Para grandes impasses ou lotes extensos, um serviço opcional `/ai` (alinhado ao modelo de `mediaServerUrl`) poderá executar síntese estruturada sob demanda, apoiado por um extrator que converte anexos de mídia em cache textual indexado uma única vez pelo `sha256` imutável do arquivo no `media-worker`.

- **Consequências:**
  - Custo de servidor de IA igual a **€ 0** na Fase 1, preservando privacidade total e compatibilidade com qualquer provedor de IA usado pela comunidade.
  - Prevenção determinística de propostas duplicadas em fluxos online e offline sem exigir alterações no schema binário TLV ou nas regras criptográficas.
  - Evolução incremental garantida para BYOK e `/ai` hospedado sem descarte do contrato de entrada/saída.
