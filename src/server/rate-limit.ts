import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { ApiError } from "@/server/errors";

const LIMITS = {
  fetch: { max: 20, seconds: 60 },
  download: { max: 10, seconds: 60 },
  signIn: { max: 10, seconds: 300 },
} as const;

type LimitName = keyof typeof LIMITS;

interface Outcome {
  allowed: boolean;
  resetsAt: number;
}

export async function enforceRateLimit(name: LimitName, caller: string): Promise<void> {
  const { allowed, resetsAt } =
    (await checkShared(name, caller)) ?? checkInMemory(`${name}:${caller}`, LIMITS[name]);
  if (allowed) return;

  const seconds = Math.max(1, Math.ceil((resetsAt - Date.now()) / 1000));
  throw new ApiError("rate_limited", {
    message: `Too many requests. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`,
    retryAfterSeconds: seconds,
  });
}

const sharedLimiters = new Map<LimitName, Ratelimit>();

/**
 * Counts across every serverless instance through Upstash Redis. Returns null
 * when Upstash isn't set up or doesn't answer, so the caller can fall back.
 */
async function checkShared(name: LimitName, caller: string): Promise<Outcome | null> {
  // Vercel's Upstash integration uses the KV_ names; Upstash's own console uses the others.
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;

  let limiter = sharedLimiters.get(name);
  if (!limiter) {
    const { max, seconds } = LIMITS[name];
    limiter = new Ratelimit({
      redis: new Redis({ url, token, retry: { retries: 1 } }),
      limiter: Ratelimit.slidingWindow(max, `${seconds} s`),
      prefix: `video-downloader:${name}`,
      timeout: 1500,
    });
    sharedLimiters.set(name, limiter);
  }

  try {
    const { success, reset, reason } = await limiter.limit(caller);
    // On timeout the library lets everything through; the in-memory count is the better answer.
    return reason === "timeout" ? null : { allowed: success, resetsAt: reset };
  } catch (error) {
    console.error("[rate-limit] Upstash failed, using the in-memory limit", error);
    return null;
  }
}

const windows = new Map<string, { count: number; resetsAt: number }>();

/** Only sees requests that reach this instance: fine locally, a weak fallback in production. */
function checkInMemory(key: string, { max, seconds }: { max: number; seconds: number }): Outcome {
  const now = Date.now();
  if (windows.size > 5000) {
    for (const [other, { resetsAt }] of windows) if (resetsAt <= now) windows.delete(other);
  }

  let window = windows.get(key);
  if (!window || window.resetsAt <= now) {
    window = { count: 0, resetsAt: now + seconds * 1000 };
    windows.set(key, window);
  }
  window.count += 1;
  return { allowed: window.count <= max, resetsAt: window.resetsAt };
}
