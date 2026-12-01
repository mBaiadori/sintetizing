import { type RelayInfraLimits } from "@sintetizing/wire";
export interface LocalNostrRelayOptions {
    readonly port?: number;
    readonly host?: string;
    readonly dataDir?: string;
    readonly onLog?: (message: string) => void;
    readonly limits?: Partial<RelayInfraLimits>;
    readonly enforceSintetizeGuardian?: boolean;
    readonly allowedCommunities?: readonly string[];
}
/**
 * Mini-Relay Nostr NIP-01 com Guardião stateless `@sintetizing/wire` e limites
 * operacionais (`RELAY_INFRA_DEFAULTS`): conexões/IP, eventos/min, bytes/min,
 * janela de relógio futuro e heartbeat contra conexões ociosas.
 */
export declare class LocalNostrRelay {
    private readonly port;
    private readonly host;
    private readonly eventsFile;
    private readonly onLog;
    private readonly limits;
    private readonly enforceSintetizeGuardian;
    private readonly allowedCommunities;
    private readonly events;
    private readonly seenPacketHashes;
    private readonly subscriptions;
    private readonly clientIpByWs;
    private readonly connectionsByIp;
    private readonly lastActivityByWs;
    private readonly ipRateWindows;
    private readonly pubRateWindows;
    private server;
    private wss;
    private heartbeatTimer;
    private boundPort;
    private rejectedCount;
    constructor(options?: LocalNostrRelayOptions);
    start(): Promise<number>;
    stop(): Promise<void>;
    private cleanupSocket;
    private sweepIdleConnections;
    private checkIpRateLimit;
    private checkPubRateLimit;
    private validateSintetizeEvent;
    private log;
    private insertVerifiedEvent;
    private loadFromDisk;
    private persistEvent;
    private handleHttp;
    private handleWsMessage;
}
//# sourceMappingURL=local-relay.d.ts.map