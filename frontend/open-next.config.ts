import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";

// What makes `export const revalidate` and `fetch(…, { next: { revalidate } })`
// work on Cloudflare (#1022). Without these two OpenNext runs its dummy cache:
// nothing is stored and every request renders again.
//
// - incrementalCache: rendered pages and cached fetches, in the R2 bucket bound
//   as NEXT_INC_CACHE_R2_BUCKET (wrangler.toml, one bucket per environment).
//   Keys start with the build id, so a deploy never serves an older build's page.
// - queue: re-renders an expired page after serving the stale copy, by calling
//   this worker through WORKER_SELF_REFERENCE. It drops duplicates per isolate
//   only, so a busy page can be rendered a few times at expiry. The Durable
//   Object queue drops them everywhere, but its class migration has to be
//   applied by `wrangler deploy`, and our documented deploy command is
//   `wrangler versions upload`.
//
// No tag cache: only `revalidateTag`/`revalidatePath` need one, nothing calls
// them, and until one is configured here they do nothing.
//
// Everything stored is shared by every visitor. A page that reads cookies() or
// headers() is dynamic and never stored; never give a fetch that carries a
// user's cookie or token a `revalidate`.
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  queue: memoryQueue,
});
