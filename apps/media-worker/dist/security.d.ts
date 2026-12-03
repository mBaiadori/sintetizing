import { type MediaMimeType } from '@sintetizing/wire';
export declare const BLOSSOM_AUTH_KIND = 24242;
export interface VerifiedUploadAuth {
    readonly pubkey: string;
    readonly eventId: string;
    readonly communityId: string;
    readonly expirationSec: number;
}
/**
 * Calcula o SHA-256 em hexadecimal minúsculo (64 chars).
 */
export declare function computeSha256Hex(bytes: Uint8Array): string;
/**
 * Normaliza e valida um identificador SHA-256 hexadecimal (opcionalmente com extensão, estilo Blossom).
 */
export declare function parseSha256PathParam(rawParam: string): string | null;
/**
 * Detecta e valida o MIME real pelos magic bytes / conteúdo do arquivo
 * (exige correspondência com o Content-Type declarado para Office/ODF e Markdown/TXT/CSV).
 */
export declare function inspectMagicBytes(bytes: Uint8Array, declaredContentType?: string | null): MediaMimeType | null;
export declare function getMaxAllowedUploadBytes(): number;
/**
 * Valida cabeçalho `Authorization: Nostr <base64>` (Blossom kind 24242)
 * exigindo assinatura válida, ação "upload", hash x === expectedSha256,
 * comunidade "c" não vazia e expiração curta.
 */
export declare function verifyBlossomUploadAuth(authHeader: string | null, expectedSha256: string, nowMs: number): VerifiedUploadAuth;
/**
 * Comparação em tempo constante para tokens administrativos.
 */
export declare function constantTimeEqual(a: string, b: string): boolean;
//# sourceMappingURL=security.d.ts.map