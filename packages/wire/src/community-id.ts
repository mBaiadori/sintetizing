/**
 * Utilitários puros para derivação e validação criptográfica do identificador
 * de comunidade (`communityId`) ancorado ao prefixo da chave pública Ed25519 do fundador.
 *
 * Formato canônico: `<slug>[-<salt4>]--<founderPubPrefix16>`
 * - Usa exclusivamente `[a-z0-9-]`, compatível com rotas URL, tags Nostr `#t` e `Tag.SCOPE`.
 * - O separador `--` seguido de 16 caracteres hex (64 bits da chave pública do fundador)
 *   impede sequestro de gênesis por terceiros que publiquem `.cmnt` v1 com timestamp anterior.
 */

export const GENESIS_FOUNDER_PREFIX_HEX_LENGTH = 16;

const FOUNDER_ANCHOR_REGEX = /--([0-9a-f]{16})$/;

function normalizeSlugPart(raw: string, maxLen: number): string {
  const cleaned = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
  return cleaned || 'comunidade';
}

/**
 * Constrói um `communityId` ancorado criptograficamente ao fundador.
 */
export function buildAnchoredCommunityId(
  titleOrSlug: string,
  founderPubHex: string,
  saltHex?: string,
): string {
  const cleanPub = founderPubHex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanPub)) {
    throw new Error('founderPubHex inválido: esperado 64 caracteres hexadecimais (Ed25519).');
  }
  const slug = normalizeSlugPart(titleOrSlug, 28);
  const founderPrefix = cleanPub.slice(0, GENESIS_FOUNDER_PREFIX_HEX_LENGTH);

  if (saltHex !== undefined && saltHex.trim().length > 0) {
    const cleanSalt = saltHex.trim().toLowerCase();
    if (!/^[0-9a-f]{2,12}$/.test(cleanSalt)) {
      throw new Error('saltHex inválido: esperado 2..12 caracteres hexadecimais.');
    }
    return `${slug}-${cleanSalt}--${founderPrefix}`;
  }

  return `${slug}--${founderPrefix}`;
}

/**
 * Extrai o prefixo hexadecimal (16 chars / 64 bits) da chave pública do fundador
 * embutido em um `communityId` ancorado. Retorna `null` se não estiver ancorado.
 */
export function extractCommunityFounderPrefix(communityId: string): string | null {
  const match = FOUNDER_ANCHOR_REGEX.exec(communityId.trim().toLowerCase());
  return match?.[1] ?? null;
}

/**
 * Verifica se `authorPubHex` corresponde à âncora de fundador do `communityId`.
 */
export function matchesCommunityGenesisAuthor(communityId: string, authorPubHex: string): boolean {
  const expectedPrefix = extractCommunityFounderPrefix(communityId);
  if (!expectedPrefix) {
    return false;
  }
  const normalizedAuthor = authorPubHex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalizedAuthor)) {
    return false;
  }
  return normalizedAuthor.startsWith(expectedPrefix);
}
