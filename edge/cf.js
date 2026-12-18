/**
 * Cloudflare entry (acowork.ai). Runs as a Pages Function/Worker whose static
 * assets are the staged dist/ folder — see wrangler.jsonc and scripts/deploy.mjs.
 */
import { handleRelease, isReleaseRequest } from './release.js';

export default {
  async fetch(request, env, ctx) {
    if (isReleaseRequest(request.url)) {
      return handleRelease(request, env, ctx, caches.default);
    }
    return env.ASSETS.fetch(request);
  },
};
