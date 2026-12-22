import "server-only";
import type { Resolution, Video, VideoFormat } from "@/lib/contract";
import { isMediaUrl } from "@/lib/media-hosts";
import { pageOrigin } from "@/server/config";
import { ApiError } from "@/server/errors";
import { contentNumber } from "@/server/storyblocks/slug";

/** One budget for fetching and reading a clip page. */
const PAGE_TIMEOUT_MS = 15_000;

const NOT_FOUND_MESSAGE =
  "That clip’s page couldn’t be found on Storyblocks. Check the link and try again.";
const NO_PREVIEW_MESSAGE =
  "No downloadable preview was found on this clip’s page. It may be a template, or Storyblocks may have changed the page — fetch the video again.";

/** A normal browser, so the page answers the way it does for a visitor. */
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/**
 * Reads a clip's public page when the Storyblocks API keys aren't configured.
 *
 * The lookup still only ever requests `/video/stock/<slug>` on Storyblocks' own
 * site (or the local stand-in during tests): the slug was validated by
 * `parseVideoUrl` before it gets here, so a pasted link can't steer the fetch.
 * This reads what the page already shows — meta tags, structured data, and the
 * state the player is built from. It doesn't sign in, and the file it offers for
 * download is the page's watermarked preview, never a licensed original.
 */

/** Everything useful found on a clip page. Null means "not found on the page". */
export interface ClipPageFacts {
  title: string | null;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  durationSeconds: number | null;
  isEditorial: boolean;
}

/** Looks the clip up on its public page and shapes it like an API result. */
export async function findVideoOnPage(slug: string): Promise<Video> {
  const facts = parseClipPage(await fetchClipPage(slug));
  if (!facts.title && !facts.previewUrl && !facts.thumbnailUrl) {
    throw new ApiError("upstream_unavailable", {
      detail: `clip page for ${slug} held no recognizable clip data`,
    });
  }
  if (!facts.previewUrl) throw new ApiError("no_formats", { message: NO_PREVIEW_MESSAGE });

  return {
    id: pageId(slug),
    slug,
    title: facts.title ?? "Untitled clip",
    durationSeconds: facts.durationSeconds,
    thumbnailUrl: facts.thumbnailUrl,
    previewUrl: facts.previewUrl,
    isEditorial: facts.isEditorial,
    canDownloadOriginal: false,
    formats: [previewFormat(facts.previewUrl)],
  };
}

/** The clip's public preview file: what Download offers when the API is absent. */
export async function getPreviewUrlOnPage(slug: string): Promise<string> {
  const { previewUrl } = parseClipPage(await fetchClipPage(slug));
  if (!previewUrl) throw new ApiError("no_formats", { message: NO_PREVIEW_MESSAGE });
  return previewUrl;
}

async function fetchClipPage(slug: string): Promise<string> {
  const signal = AbortSignal.timeout(PAGE_TIMEOUT_MS);
  const url = new URL(`/video/stock/${encodeURIComponent(slug)}`, pageOrigin());

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      cache: "no-store",
      redirect: "follow",
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw new ApiError("upstream_timeout", { detail: `/video/stock/${slug}` });
    const cause = error instanceof Error ? (error.cause ?? error.message) : error;
    throw new ApiError("upstream_unavailable", { detail: `/video/stock/${slug}: ${cause}` });
  }

  if (!staysOnStoryblocks(response.url)) {
    throw new ApiError("upstream_unavailable", {
      detail: `clip page left Storyblocks for ${safeOrigin(response.url)}`,
    });
  }
  if (response.status === 404)
    throw new ApiError("video_not_found", { message: NOT_FOUND_MESSAGE });
  if (!response.ok) {
    throw new ApiError("upstream_unavailable", {
      detail: `clip page returned ${response.status} for ${slug}`,
    });
  }
  return response.text();
}

/** A redirect may move between Storyblocks' own hosts, but never off them. */
function staysOnStoryblocks(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const official =
    url.protocol === "https:" &&
    (url.hostname === "storyblocks.com" || url.hostname.endsWith(".storyblocks.com"));
  // `pageOrigin` may throw `not_configured` for a bad test override: let that surface.
  return official || url.origin === pageOrigin();
}

function safeOrigin(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return "an unreadable address";
  }
}

/**
 * Extracts the clip's facts from a page. Checked in order of authority: the
 * share meta tags, then JSON-LD structured data, then the JSON state the player
 * is rendered from (the same `previewUrl` field browser scripts look for), then
 * a `<video>`/`<source>` tag. Media URLs must sit on Storyblocks' own hosts.
 */
export function parseClipPage(html: string): ClipPageFacts {
  const meta = metaTags(html);
  const structured = structuredData(html);

  const title = firstText([
    meta.get("og:title"),
    meta.get("twitter:title"),
    structured.name,
    embeddedText(html, "title"),
    titleTag(html),
  ]);

  const previewUrl = firstMediaUrl([
    meta.get("og:video:secure_url"),
    meta.get("og:video"),
    structured.contentUrl,
    embeddedText(html, "previewUrl"),
    embeddedText(html, "_720p"),
    ...videoTagSources(html),
  ]);

  const thumbnailUrl = firstMediaUrl([
    meta.get("og:image"),
    structured.thumbnailUrl,
    embeddedText(html, "thumbnailUrl"),
    meta.get("twitter:image"),
    ...videoTagPosters(html),
  ]);

  const durationSeconds =
    secondsFrom(structured.duration) ??
    secondsFrom(meta.get("video:duration")) ??
    embeddedDuration(html, "durationMs") ??
    embeddedDuration(html, "duration");

  return {
    title,
    thumbnailUrl,
    previewUrl,
    durationSeconds,
    isEditorial: /"is[_]?[Ee]ditorial"\s*:\s*(true|false)/.exec(html)?.[1] === "true",
  };
}

/** `<meta>` tags by their property or name, whichever they carry. */
function metaTags(html: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const { 0: tag } of html.matchAll(/<meta\s[^>]*>/gi)) {
    const attrs = attributesOf(tag);
    const key = attrs.get("property") ?? attrs.get("name");
    const content = attrs.get("content");
    if (key && content && !tags.has(key.toLowerCase())) {
      tags.set(key.toLowerCase(), decodeEntities(content));
    }
  }
  return tags;
}

function attributesOf(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  for (const match of tag.matchAll(/([a-z][a-z0-9:-]*)\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    attrs.set(match[1]!.toLowerCase(), match[3] ?? match[4] ?? "");
  }
  return attrs;
}

interface StructuredFacts {
  name?: string;
  contentUrl?: string;
  thumbnailUrl?: string;
  duration?: string;
}

/** The first VideoObject-ish node in the page's JSON-LD blocks. */
function structuredData(html: string): StructuredFacts {
  const blocks = html.matchAll(
    /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const match of blocks) {
    let parsed: unknown;
    try {
      parsed = JSON.parse((match[1] ?? "").replaceAll("\0", ""));
    } catch {
      continue;
    }
    const found = findVideoObject(parsed);
    if (found) return found;
  }
  return {};
}

function findVideoObject(value: unknown): StructuredFacts | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findVideoObject(item);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== "object") return null;

  const node = value as Record<string, unknown>;
  const type = typeof node["@type"] === "string" ? node["@type"] : "";
  if (/VideoObject/i.test(type) || ("contentUrl" in node && "name" in node)) {
    return {
      name: textOf(node.name),
      contentUrl: textOf(node.contentUrl),
      thumbnailUrl: textOf(node.thumbnailUrl),
      duration: textOf(node.duration),
    };
  }
  for (const child of Object.values(node)) {
    const found = findVideoObject(child);
    if (found) return found;
  }
  return null;
}

function textOf(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.find((item): item is string => typeof item === "string");
  }
  return undefined;
}

function titleTag(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match ? decodeEntities(match[1]!.trim()) || null : null;
}

/** The first `"key":"value"` pair in the page's embedded JSON state. */
function embeddedText(html: string, key: string): string | null {
  const pattern = new RegExp(
    `"${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`,
  );
  const match = pattern.exec(html);
  return match ? decodeJsonString(match[1]!) : null;
}

/** `durationMs` is milliseconds; `duration` may be either, so treat big numbers as ms. */
function embeddedDuration(html: string, key: string): number | null {
  const pattern = new RegExp(`"${key}"\\s*:\\s*(\\d+(?:\\.\\d+)?)`);
  const match = pattern.exec(html);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  return key === "durationMs" || value > 1000 ? value / 1000 : value;
}

/** `src` on a `<video>`/`<source>` tag. Whitespace-anchored, so `data-src` never matches. */
function videoTagSources(html: string): (string | null)[] {
  return [...html.matchAll(/<(?:video|source)\b[^>]*?\ssrc\s*=\s*("([^"]*)"|'([^']*)')/gi)].map(
    (match) => match[2] ?? match[3] ?? null,
  );
}

function videoTagPosters(html: string): (string | null)[] {
  return [...html.matchAll(/<video\b[^>]*?\sposter\s*=\s*("([^"]*)"|'([^']*)')/gi)].map(
    (match) => match[2] ?? match[3] ?? null,
  );
}

/** Seconds from ISO 8601 (`PT30.03S`) or a plain number. */
function secondsFrom(value: string | null | undefined): number | null {
  if (!value) return null;
  const text = value.trim();
  const iso = /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(text);
  if (iso) {
    const seconds = Number(iso[1] ?? 0) * 3600 + Number(iso[2] ?? 0) * 60 + Number(iso[3] ?? 0);
    return seconds > 0 ? seconds : null;
  }
  const numeric = Number(text);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return numeric > 1000 ? numeric / 1000 : numeric;
}

function firstText(candidates: (string | null | undefined)[]): string | null {
  for (const candidate of candidates) {
    const text = candidate?.trim();
    if (text) return stripBrand(text);
  }
  return null;
}

function firstMediaUrl(candidates: (string | null | undefined)[]): string | null {
  for (const candidate of candidates) {
    const url = normalizeUrl(candidate);
    if (url && isMediaUrl(url)) return url;
  }
  return null;
}

/** Protocol-relative URLs (`//host/…`) count as HTTPS. */
function normalizeUrl(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  return text.startsWith("//") ? `https:${text}` : text;
}

/** Drops the "| Storyblocks" tail the share tags and `<title>` add. */
function stripBrand(text: string): string {
  return text.replace(/\s*[|·]\s*Storyblocks\b.*$/i, "").trim();
}

function decodeEntities(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

/** Unescapes a JSON string body: `https:\/\/…` and `\u002F` both become plain text. */
function decodeJsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw.replace(/\\(.)/g, "$1");
  }
}

/** One MP4 entry for the preview file: the page doesn't publish file specs. */
function previewFormat(previewUrl: string): VideoFormat {
  return {
    container: "MP4",
    resolution: resolutionOf(previewUrl),
    width: null,
    height: null,
    frameRate: null,
    codec: null,
    sizeBytes: null,
  };
}

function resolutionOf(url: string): Resolution {
  const match = /(?:^|[^a-z0-9])(2160|1080|720)p/i.exec(url);
  return match ? (Number(match[1]) as Resolution) : 720;
}

/**
 * The link's own number when it has one; otherwise a stable hash of the slug.
 * Either way it only keys this app's state — page mode never sends an id upstream.
 */
function pageId(slug: string): number {
  const number = contentNumber(slug);
  if (number !== null) return number;
  let hash = 0x811c9dc5;
  for (let index = 0; index < slug.length; index += 1) {
    hash ^= slug.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0 || 1;
}
