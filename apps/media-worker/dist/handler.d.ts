import type { MediaWorkerEnv } from './r2-types.js';
export interface GcRunSummary {
    readonly scannedPending: number;
    readonly reconciledPinned: number;
    readonly deletedExpired: number;
}
/**
 * Executa a varredura de limpeza (GC) sobre uploads temporários em `pending/`.
 * Nunca remove hashes fixados em `pins/` e aplica `min(MEDIA_ORPHAN_DAYS, SERVER_MAX_ORPHAN_DAYS)`.
 */
export declare function runOrphanGc(env: MediaWorkerEnv, nowMs?: number): Promise<GcRunSummary>;
/**
 * Roteador HTTP principal compatível com Cloudflare Workers e Blossom (`HEAD/GET /<sha256>`, `PUT /upload`).
 */
export declare function handleMediaRequest(request: Request, env: MediaWorkerEnv, nowMs?: number): Promise<Response>;
//# sourceMappingURL=handler.d.ts.map