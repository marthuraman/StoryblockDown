import { z } from "zod";
import { CONTAINERS, RESOLUTIONS, type DownloadResponse } from "@/lib/contract";
import { ApiError } from "@/server/errors";
import { json, readJson, route } from "@/server/http";
import { enforceRateLimit } from "@/server/rate-limit";
import { readSession, SESSION_COOKIE } from "@/server/session";
import { getDownloadUrl } from "@/server/storyblocks/videos";

export const runtime = "nodejs";
export const maxDuration = 30;

const bodySchema = z.object({
  id: z.number().int().positive(),
  container: z.enum(CONTAINERS),
  resolution: z.literal(RESOLUTIONS),
});

/**
 * Two checks stand between a visitor and an original file: their session here, then Storyblocks'
 * own decision on whether this account may download it. The browser fetches the file straight
 * from Storyblocks' CDN, so its size never matters to this function.
 */
export const POST = route(async (request) => {
  const user = readSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!user) throw new ApiError("sign_in_required");
  await enforceRateLimit("download", user);

  const { id, container, resolution } = await readJson(request, bodySchema);
  const body: DownloadResponse = { url: await getDownloadUrl(id, container, resolution, user) };
  return json(body);
});
