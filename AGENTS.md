# Projeto: Sintetize (`sintetizing-monorepo`)

## Stack e Comandos

- Monorepo `pnpm@12.3.4` + TypeScript `5.7` (`apps/*`, `packages/*`)
- Verificações obrigatórias: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm build`

## Regras Inegociáveis

1. Seguir `CONSTRAINTS.md` (zero `any`, `@ts-ignore`, `eslint-disable` ou `it.skip`).
2. Nunca commitar segredos, chaves privadas ou `.env`.
3. Respeitar direção unidirecional: `Wire -> Domain -> Storage -> Network -> UI`.
4. Validar payloads externos na borda (teto de 100 KB, limites TLV e XSS) conforme `system-design/12_SECURITY_MODEL_AND_HARDENING.md`.
5. Alterações em segurança/criptografia, schema TLV, infra ou `CONSTRAINTS.md` exigem aprovação humana.

## Referências (ler sob demanda)

- Contrato de qualidade e testes: `CONSTRAINTS.md`
- Arquitetura e protocolo: `system-design/00_OVERVIEW.md`
- Segurança e hardening: `system-design/12_SECURITY_MODEL_AND_HARDENING.md`
- Decisões técnicas (ADRs): `docs/adr/`
