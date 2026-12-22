import { z } from "zod";
import { ApiError } from "@/server/errors";
import { json, readJson, route, visitorKey } from "@/server/http";
import { enforceRateLimit } from "@/server/rate-limit";
import {
  createSession,
  findKeyOwner,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/server/session";

export const runtime = "nodejs";

const bodySchema = z.object({ accessKey: z.string().max(200) });

/** Signs in with an access key. */
export const POST = route(async (request) => {
  await enforceRateLimit("signIn", visitorKey(request));
  const { accessKey } = await readJson(request, bodySchema);
  const user = findKeyOwner(accessKey.trim());
  if (!user) throw new ApiError("invalid_access_key");

  const response = json({ ok: true });
  response.cookies.set(SESSION_COOKIE, createSession(user), sessionCookieOptions);
  return response;
});

/** Signs out. */
export const DELETE = route(async () => {
  const response = json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 });
  return response;
});
