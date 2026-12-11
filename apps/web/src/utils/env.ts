export const HIDE_TEST_TOOLS = import.meta.env.VITE_HIDE_TEST_TOOLS === 'true';
export const IS_DEV_PWA = typeof __DEV_PWA__ !== 'undefined' && __DEV_PWA__;

/** Ferramentas de Seed são exclusivas de desenvolvimento (`vite` ou `VITE_DEV_PWA=1`), nunca indo para produção. */
export const SHOW_SEED_TOOLS = (import.meta.env.DEV || IS_DEV_PWA) && !HIDE_TEST_TOOLS;

export const SEED_VALIDATION_INFO = {
  label: 'Seed de Validação',
  description:
    '3 comunidades de teste (~115 membros no total): assunto de alto volume com 35 propostas (mistas e derivadas), modos/prazos, governança, investimentos e muitos membros.',
} as const;
