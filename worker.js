/**
 * Shim, not the Worker.
 *
 * The entry point moved to edge/cf.js so the Aliyun ESA runtime can use the
 * same release logic through edge/esa.js (both import edge/release.js).
 * This file stays only because the Cloudflare dashboard's build settings may
 * still name `worker.js` as the script — deleting it would break the next
 * deploy of the live site. Re-exporting costs nothing and keeps one source of
 * truth.
 *
 * Never served: .assetsignore excludes it from the asset store.
 */
export { default } from './edge/cf.js';
