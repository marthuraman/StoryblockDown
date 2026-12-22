import "server-only";
import { createHmac } from "node:crypto";
import { z } from "zod";
import type { ErrorCode } from "@/lib/contract";
import { storyblocksConfig, type StoryblocksConfig } from "@/server/config";
import { ApiError } from "@/server/errors";
import { parseJson } from "@/server/http";

/** Storyblocks accepts up to 36 hours. Keeping it short limits what a leaked URL can do. */
const SIGNATURE_LIFETIME_SECONDS = 300;

export interface Caller {
  /** The signed-in person, or null for someone who is only looking up a clip. */
  user: string | null;
  signal: AbortSignal;
}

interface Call<T> extends Caller {
  path: string;
  schema: z.ZodType<T>;
  query?: Record<string, string>;
  /** Sent as JSON in a POST request. Without it the call is a GET. */
  body?: unknown;
  /** What a refusal or a missing item means for this endpoint. */
  errors?: { 403?: ErrorCode; 404?: ErrorCode };
}

export async function callStoryblocks<T>(call: Call<T>): Promise<T> {
  const { path, schema, signal } = call;
  const config = storyblocksConfig();

  let status: number;
  let text: string;
  try {
    const response = await fetch(signedUrl(call, config), {
      method: call.body ? "POST" : "GET",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: call.body ? JSON.stringify(call.body) : undefined,
      cache: "no-store",
      // Never forward a signed request to an address the API didn't publish.
      redirect: "error",
      signal,
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    if (signal.aborted) throw new ApiError("upstream_timeout", { detail: path });
    const cause = error instanceof Error ? (error.cause ?? error.message) : error;
    throw new ApiError("upstream_unavailable", { detail: `${path}: ${cause}` });
  }

  // Responses have been seen with stray NUL characters, which JSON.parse rejects.
  const payload = parseJson(text.replaceAll("\0", ""));
  if (status !== 200) throw toApiError(call, status, payload);

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiError("upstream_unavailable", {
      detail: `${path}: unexpected response. ${z.prettifyError(parsed.error)}`,
    });
  }
  return parsed.data;
}

function signedUrl({ path, query, user }: Call<unknown>, config: StoryblocksConfig): URL {
  const expires = Math.floor(Date.now() / 1000) + SIGNATURE_LIFETIME_SECONDS;
  const url = new URL(path, config.origin);
  url.search = new URLSearchParams({
    ...query,
    project_id: config.projectId,
    user_id: anonymousId(user, config.privateKey),
    APIKEY: config.publicKey,
    EXPIRES: String(expires),
    HMAC: signature(path, expires, config.privateKey),
  }).toString();
  return url;
}

/** Signs the path alone: the query string isn't part of it. */
export function signature(path: string, expires: number, privateKey: string): string {
  return createHmac("sha256", `${privateKey}${expires}`).update(path).digest("hex");
}

/** Storyblocks asks for an id that stays the same per person but is neither a name nor an email. */
function anonymousId(user: string | null, privateKey: string): string {
  return createHmac("sha256", privateKey)
    .update(user ?? "visitor")
    .digest("hex")
    .slice(0, 32);
}

const errorSchema = z.object({ errors: z.unknown() });

function toApiError({ path, errors }: Call<unknown>, status: number, payload: unknown): ApiError {
  const reason = JSON.stringify(errorSchema.safeParse(payload).data?.errors ?? "no reason given");
  const detail = `${path} returned ${status}: ${reason.slice(0, 300)}`;

  if (status === 404) return new ApiError(errors?.[404] ?? "video_not_found");
  if (status === 429) return new ApiError("upstream_rate_limited", { detail });
  if (status === 401 || status === 403) {
    // "APIKEY header is invalid" means a wrong key or a wrong clock, on any endpoint.
    const keyRejected = /apikey|hmac|expires/i.test(reason);
    return new ApiError((!keyRejected && errors?.[403]) || "upstream_auth", { detail });
  }
  return new ApiError("upstream_unavailable", { detail });
}
