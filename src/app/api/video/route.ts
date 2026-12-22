import { z } from "zod";
import type { VideoResponse } from "@/lib/contract";
import { parseVideoUrl } from "@/lib/video-url";
import { ApiError } from "@/server/errors";
import { json, readJson, route, visitorKey } from "@/server/http";
import { enforceRateLimit } from "@/server/rate-limit";
import { findVideo } from "@/server/storyblocks/videos";

export const runtime = "nodejs";
export const maxDuration = 30;

const bodySchema = z.object({ url: z.string() });

export const POST = route(async (request) => {
  await enforceRateLimit("fetch", visitorKey(request));
  const { url } = await readJson(request, bodySchema);
  const link = parseVideoUrl(url);
  if (!link.ok) throw new ApiError("invalid_url", { message: link.message });

  const body: VideoResponse = { video: await findVideo(link.slug, null) };
  return json(body);
});
