import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase client using the SECRET key, which bypasses Row Level
 * Security. Import it only from route handlers / server code. The
 * `server-only` import above makes the build fail if a client component ever
 * pulls this file in, and the key has no NEXT_PUBLIC_ prefix so it can't be
 * inlined into browser bundles either.
 */
let client: SupabaseClient | null = null;

const RETRY_DELAYS_MS = [300, 900];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Cloudflare (in front of supabase.co) answers upstream trouble with an HTML
 * page, e.g. "526: Invalid SSL certificate". Replace it with a short JSON error
 * so error.message (and the failure-alert emails) stay readable.
 */
async function readableError(res: Response): Promise<Response> {
  if (res.ok || !(res.headers.get("content-type") ?? "").includes("text/html")) return res;
  const html = await res.text();
  const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1].replace(/\s+/g, " ").trim();
  const message = `Supabase returned an HTML error page (HTTP ${res.status}${title ? `: ${title}` : ""})`;
  return new Response(JSON.stringify({ message }), {
    status: res.status,
    statusText: res.statusText,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Retries transient failures (network errors, 5xx) with a short backoff — for
 * reads only. Writes are never retried: a request that reached the database
 * but lost its response could otherwise be applied twice.
 */
async function resilientFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const idempotent = method === "GET" || method === "HEAD";
  for (let attempt = 0; ; attempt++) {
    const canRetry = idempotent && attempt < RETRY_DELAYS_MS.length;
    try {
      const res = await fetch(input, init);
      if (res.status < 500 || !canRetry) return await readableError(res);
    } catch (error) {
      if (!canRetry) throw error;
    }
    await sleep(RETRY_DELAYS_MS[attempt]);
  }
}

export function supabaseAdmin(): SupabaseClient {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY are not set — see .env.example.");
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: resilientFetch },
  });
  return client;
}
