import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import type { ErrorResponse } from "@/lib/contract";
import { ApiError } from "@/server/errors";

const MAX_BODY_LENGTH = 4096;

type Handler = (request: NextRequest) => Promise<NextResponse>;

/** Wraps a route handler with the same-origin check and uniform JSON errors. */
export function route(handler: Handler): Handler {
  return async (request) => {
    try {
      assertSameOrigin(request);
      return await handler(request);
    } catch (error) {
      return errorResponse(error, request);
    }
  };
}

export function json(body: unknown, init?: ResponseInit): NextResponse {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function readJson<T>(request: NextRequest, schema: z.ZodType<T>): Promise<T> {
  // Browsers can't send this content type across sites without a CORS preflight.
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new ApiError("invalid_request");
  }
  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) throw new ApiError("invalid_request");

  const parsed = schema.safeParse(parseJson(text));
  if (!parsed.success) throw new ApiError("invalid_request");
  return parsed.data;
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Identifies the caller for per-visitor rate limits. */
export function visitorKey(request: NextRequest): string {
  // Vercel sets x-real-ip itself and discards any value the client sends. Elsewhere it could be
  // forged to dodge the limit, so everyone shares one allowance instead.
  const ip = process.env.VERCEL ? request.headers.get("x-real-ip") : null;
  return ip ?? "shared";
}

function assertSameOrigin(request: NextRequest): void {
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    if (site !== "same-origin") throw new ApiError("cross_site_request");
    return;
  }
  // Older browsers only send Origin. Tools like curl send neither, and carry no session to abuse.
  const origin = request.headers.get("origin");
  if (!origin) return;
  const originHost = URL.canParse(origin) ? new URL(origin).host : null;
  if (originHost !== request.headers.get("host")) throw new ApiError("cross_site_request");
}

function errorResponse(error: unknown, request: NextRequest): NextResponse {
  const apiError = error instanceof ApiError ? error : new ApiError("internal");
  if (apiError.status >= 500 || apiError.detail) {
    console.error(
      `[api] ${request.method} ${request.nextUrl.pathname} ${apiError.status} ${apiError.code}`,
      apiError === error ? (apiError.detail ?? "") : error,
    );
  }

  const body: ErrorResponse = { error: { code: apiError.code, message: apiError.message } };
  const response = json(body, { status: apiError.status });
  if (apiError.retryAfterSeconds) {
    response.headers.set("Retry-After", String(apiError.retryAfterSeconds));
  }
  return response;
}
