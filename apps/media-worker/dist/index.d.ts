import type { MediaWorkerEnv, ScheduledEventController } from './r2-types.js';
export * from './r2-types.js';
export * from './security.js';
export * from './handler.js';
declare const _default: {
    fetch(request: Request, env: MediaWorkerEnv): Promise<Response>;
    scheduled(_controller: ScheduledEventController, env: MediaWorkerEnv): Promise<void>;
};
export default _default;
//# sourceMappingURL=index.d.ts.map