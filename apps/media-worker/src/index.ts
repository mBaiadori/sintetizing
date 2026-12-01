import { handleMediaRequest, runOrphanGc } from './handler.js';
import type { MediaWorkerEnv, ScheduledEventController } from './r2-types.js';

export * from './r2-types.js';
export * from './security.js';
export * from './handler.js';

export default {
  fetch(request: Request, env: MediaWorkerEnv): Promise<Response> {
    return handleMediaRequest(request, env);
  },

  async scheduled(_controller: ScheduledEventController, env: MediaWorkerEnv): Promise<void> {
    await runOrphanGc(env);
  },
};
