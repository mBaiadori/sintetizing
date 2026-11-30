export interface R2HTTPMetadata {
    readonly contentType?: string;
    readonly cacheControl?: string;
}
export interface R2PutOptions {
    readonly httpMetadata?: R2HTTPMetadata;
    readonly customMetadata?: Readonly<Record<string, string>>;
}
export interface R2ListOptions {
    readonly prefix?: string;
    readonly cursor?: string;
    readonly limit?: number;
}
export interface R2Object {
    readonly key: string;
    readonly size: number;
    readonly etag: string;
    readonly httpMetadata?: R2HTTPMetadata;
    readonly customMetadata?: Readonly<Record<string, string>>;
}
export interface R2ObjectBody extends R2Object {
    readonly body: ReadableStream<Uint8Array> | null;
    arrayBuffer(): Promise<ArrayBuffer>;
    text(): Promise<string>;
}
export interface R2Objects {
    readonly objects: readonly R2Object[];
    readonly truncated: boolean;
    readonly cursor?: string;
}
export interface R2Bucket {
    head(key: string): Promise<R2Object | null>;
    get(key: string): Promise<R2ObjectBody | null>;
    put(key: string, value: ArrayBuffer | Uint8Array | string, options?: R2PutOptions): Promise<R2Object>;
    delete(keys: string | readonly string[]): Promise<void>;
    list(options?: R2ListOptions): Promise<R2Objects>;
}
export interface MediaWorkerEnv {
    readonly MEDIA_BUCKET: R2Bucket;
    readonly DEFAULT_ORPHAN_DAYS?: string;
    readonly SERVER_MAX_ORPHAN_DAYS?: string;
    readonly ALLOWED_ORIGINS?: string;
    readonly ADMIN_TOKEN?: string;
}
export interface ScheduledEventController {
    readonly scheduledTime: number;
    readonly cron: string;
}
//# sourceMappingURL=r2-types.d.ts.map