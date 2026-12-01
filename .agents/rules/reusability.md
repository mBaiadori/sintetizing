# Governança de Código: Reutilização, Escopos e Anti-Duplicação

- **Pesquise antes de criar:** verifique `packages/wire/`, `system-design/06_INTERFACE.md` e `archive/docs/UI_DESIGN_SYSTEM.md`.
- **One-Version Rule:** se algo atende ~80% do caso, estenda/componha o existente em vez de criar versão paralela.
- **Reutilize a stack:** antes de implementar, cheque `shadcn/ui`, `Radix UI`, `@noble/ed25519`, `@noble/hashes`, `Zustand` e `Zod`.
- **Design Tokens e UX:** use apenas tokens/classes semânticas (`--gov-*`, `.gov-touch-target`); nunca use valores arbitrários fora da paleta. Todo elemento interativo deve ter área mínima de **44x44px** e `:focus-visible`.
- **Escopos e tamanho:** componentes em `apps/web/src/components/` cuidam só de renderização/acessibilidade (máx. 150 linhas; decomponha se passar). Storage local, rede P2P e criptografia ficam exclusivamente em hooks/services de `Wire`/`Domain`/`Storage`/`Network`.
- **Tipagem (`CONSTRAINTS.md`):** proibido `any` e supressões (`@ts-ignore`).
