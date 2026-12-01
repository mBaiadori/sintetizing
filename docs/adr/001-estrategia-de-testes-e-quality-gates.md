# ADR 001: Estratégia de Testes e Quality Gates

- **Status:** Aceito
- **Contexto:** O monorepo está em fase de exploração ativa do protocolo TLV + Nostr, exigindo velocidade de iteração sem abrir mão de segurança binária, tipagem estrita e padronização.
- **Decisão:**
  1. Manter testes obrigatórios focados no núcleo `@sintetizing/wire` (`wire.smoke.spec.ts` e `security-defaults.spec.ts`), conforme `CONSTRAINTS.md`, até a estabilização da interface e dos módulos `domain`/`storage`/`network`.
  2. Aplicar Quality Gates em duas camadas:
     - **Local (`husky` + `lint-staged`):** `eslint --fix` e `prettier --write` apenas nos arquivos alterados no commit.
     - **Remoto (`.github/workflows/ci.yml`):** `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` e `pnpm build` em todo PR para `main`.
- **Consequência:** Nenhum código entra na `main` com erro de tipo, violação de lint/formatação ou falha nos testes do protocolo.
