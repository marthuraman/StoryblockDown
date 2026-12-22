import "server-only";
import type { Container, Resolution, Video } from "@/lib/contract";
import { isClipSlug } from "@/lib/video-url";
import { storyblocksMode } from "@/server/config";
import { ApiError } from "@/server/errors";
import { callStoryblocks, type Caller } from "@/server/storyblocks/client";
import { findVideoOnPage, getPreviewUrlOnPage } from "@/server/storyblocks/page";
import {
  batchSchema,
  downloadSchema,
  itemSchema,
  searchSchema,
  toVideo,
  type StockItem,
} from "@/server/storyblocks/schemas";
import { closestTitlesFirst, contentNumber, searchPhrases } from "@/server/storyblocks/slug";

const VIDEOS = "/api/v2/videos";

/** One budget for the whole lookup, which can take several calls. */
const LOOKUP_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 15_000;

/** The most the search returns in one page. */
const SEARCH_SIZE = 250;
const BATCH_SIZE = 50;
const MAX_BATCHES = 3;

/**
 * Finds the clip behind a page link. With Storyblocks API keys configured the API has no lookup
 * by link, so this tries the number at the end of the link, then searches for the title and
 * compares identifiers. Without keys the clip's public page is read instead.
 */
export async function findVideo(slug: string, user: string | null): Promise<Video> {
  if (storyblocksMode() === "page") return findVideoOnPage(slug);

  const caller: Caller = { user, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) };
  const item = (await findByNumber(slug, caller)) ?? (await findByTitle(slug, caller));
  if (!item) throw new ApiError("video_not_found");

  const video = toVideo(item, slug);
  if (video.formats.length === 0) throw new ApiError("no_formats");
  return video;
}

/**
 * Asks Storyblocks for the licensed, full-quality file and returns its signed, short-lived link.
 * Every call can count against the account's download limit, so only call this on request.
 * Without API keys there is no licensed endpoint: the link is the clip's public preview file.
 */
export async function getDownloadLink(
  id: number,
  container: Container,
  resolution: Resolution,
  slug: string | undefined,
  user: string,
): Promise<string> {
  if (storyblocksMode() === "page") {
    if (!slug || !isClipSlug(slug)) throw new ApiError("invalid_request");
    return getPreviewUrlOnPage(slug);
  }
  return getDownloadUrl(id, container, resolution, user);
}

/** Asks Storyblocks for the licensed, full-quality file's own signed link. */
export async function getDownloadUrl(
  id: number,
  container: Container,
  resolution: Resolution,
  user: string,
): Promise<string> {
  const links = await callStoryblocks({
    user,
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    path: `${VIDEOS}/stock-item/download/${id}`,
    schema: downloadSchema,
    errors: { 403: "download_not_permitted", 404: "format_unavailable" },
  });
  const url = links[container]?.[`_${resolution}p`];
  if (!url) throw new ApiError("format_unavailable");
  if (!url.startsWith("https://")) {
    throw new ApiError("upstream_unavailable", { detail: "The download link isn't HTTPS" });
  }
  return url;
}

async function findByNumber(slug: string, caller: Caller): Promise<StockItem | null> {
  const number = contentNumber(slug);
  if (number === null) return null;
  try {
    const item = await callStoryblocks({
      ...caller,
      path: `${VIDEOS}/stock-item/details/${number}`,
      schema: itemSchema,
    });
    // The link holds the clip's content_id. The same number can be another clip's id.
    return isSameClip(item, slug) ? item : null;
  } catch (error) {
    if (error instanceof ApiError && error.code === "video_not_found") return null;
    throw error;
  }
}

async function findByTitle(slug: string, caller: Caller): Promise<StockItem | null> {
  const checked = new Set<number>();
  for (const keywords of searchPhrases(slug)) {
    const { results } = await callStoryblocks({
      ...caller,
      path: `${VIDEOS}/search`,
      schema: searchSchema,
      query: { keywords, results_per_page: String(SEARCH_SIZE) },
    });
    const ids = closestTitlesFirst(results, slug)
      .map(({ id }) => id)
      .filter((id) => !checked.has(id))
      .slice(0, BATCH_SIZE * MAX_BATCHES);

    // Search results don't include the link's identifiers. Only the details do.
    for (let start = 0; start < ids.length; start += BATCH_SIZE) {
      const batch = ids.slice(start, start + BATCH_SIZE);
      const details = await callStoryblocks({
        ...caller,
        path: `${VIDEOS}/stock-item/details`,
        schema: batchSchema,
        query: { results_per_page: String(BATCH_SIZE) },
        body: { stockItemIds: batch },
      });
      const match = details.results.stock_items.find((item) => isSameClip(item, slug));
      if (match) return match;
      batch.forEach((id) => checked.add(id));
    }
  }
  return null;
}

function isSameClip(item: StockItem, slug: string): boolean {
  const number = contentNumber(slug);
  return item.url_id?.toLowerCase() === slug || (number !== null && item.content_id === number);
}
