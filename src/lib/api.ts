import type { ErrorCode, ErrorResponse } from "@/lib/contract";

/** A little longer than the server's own limits, so its explanation arrives first. */
const TIMEOUT_MS = 35_000;

export class RequestError extends Error {
  readonly code: ErrorCode | "network";

  constructor(code: ErrorCode | "network", message: string) {
    super(message);
    this.name = "RequestError";
    this.code = code;
  }
}

/** Calls one of this app's API routes. Always throws a RequestError with a message fit to show. */
export async function callApi<T>(method: "POST" | "DELETE", path: string, body = {}): Promise<T> {
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // A platform error page isn't JSON. The status still says it failed.
    payload = await response.json().catch(() => null);
  } catch {
    throw new RequestError("network", "Can’t reach the server. Check your connection and retry.");
  }
  if (response.ok && payload) return payload as T;

  const error = (payload as ErrorResponse | null)?.error;
  throw new RequestError(
    error?.code ?? "internal",
    error?.message ?? "The server didn’t answer properly. Try again.",
  );
}
