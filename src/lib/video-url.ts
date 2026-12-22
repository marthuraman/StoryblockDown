const HOSTS = new Set(["storyblocks.com", "www.storyblocks.com"]);
const CLIP_PATH = /^\/video\/stock\/([a-z0-9][a-z0-9_-]*)\/?$/;
const MAX_LENGTH = 1000;

export type ParsedLink = { ok: true; slug: string } | { ok: false; message: string };

/**
 * Reads the clip's slug out of a pasted link.
 *
 * The link itself is never requested. Only the slug goes any further, and only
 * once the host and path match exactly, so a pasted URL can't steer the server
 * towards another address.
 */
export function parseVideoUrl(input: string): ParsedLink {
  const text = input.trim();
  if (!text) return { ok: false, message: "Paste a Storyblocks video link." };

  const url = text.length <= MAX_LENGTH ? toUrl(text) : null;
  const isStoryblocks =
    url !== null &&
    (url.protocol === "https:" || url.protocol === "http:") &&
    HOSTS.has(url.hostname) &&
    url.port === "" &&
    url.username === "" &&
    url.password === "";
  if (!isStoryblocks) {
    return {
      ok: false,
      message: "That isn’t a Storyblocks link. It should start with storyblocks.com/video/stock/.",
    };
  }

  const slug = CLIP_PATH.exec(url.pathname.toLowerCase())?.[1];
  if (!slug) {
    return {
      ok: false,
      message:
        "That link doesn’t point to a single video. Open the clip on Storyblocks and copy its link.",
    };
  }
  return { ok: true, slug };
}

/**
 * Whether a value could be a clip slug from a pasted link: the same shape
 * `parseVideoUrl` accepts, so a download request can name a clip page safely.
 */
export function isClipSlug(value: string): boolean {
  return value.length <= 1000 && /^[a-z0-9][a-z0-9_-]*$/.test(value);
}

function toUrl(text: string): URL | null {
  try {
    return new URL(text.includes("://") ? text : `https://${text}`);
  } catch {
    return null;
  }
}
