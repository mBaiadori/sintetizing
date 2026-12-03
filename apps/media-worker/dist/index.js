import { handleMediaRequest, runOrphanGc } from './handler.js';
export * from './r2-types.js';
export * from './security.js';
export * from './handler.js';
export default {
    fetch(request, env) {
        return handleMediaRequest(request, env);
    },
    async scheduled(_controller, env) {
        await runOrphanGc(env);
    },
};
//# sourceMappingURL=index.js.map