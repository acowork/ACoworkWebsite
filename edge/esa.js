/**
 * Aliyun ESA entry (acowork.cn). Deployed by `esa-cli` from esa.jsonc, which
 * also uploads dist/ as the static side, so this script only ever sees the
 * routed /api/* paths.
 *
 * Two differences from Cloudflare, both handled here rather than in
 * release.js: the runtime passes env as the third argument, not the second,
 * and there is no Cache API — the s-maxage header on the response is what the
 * ESA cache rule acts on.
 */
import { handleRelease, isReleaseRequest } from './release.js';

export default {
  async fetch(request, context, env) {
    if (!isReleaseRequest(request.url)) {
      return new Response('Not Found', { status: 404 });
    }
    return handleRelease(request, env, context, null);
  },
};
