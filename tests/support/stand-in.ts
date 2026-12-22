import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { library, type LibraryClip } from "./library.ts";

export const PUBLIC_KEY = "test_public_key";
export const PRIVATE_KEY = "test_private_key";

const VIDEOS = "/api/v2/videos";
const PAGE_PREFIX = "/video/stock/";
const CDN = "https://d2v9y0dukr6mq2.cloudfront.net/video";
const MAX_LIFETIME_SECONDS = 36 * 60 * 60;

interface Received {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

interface Fault {
  status?: number;
  body?: string;
  delayMs?: number;
}

/**
 * A local stand-in for api.storyblocks.com, used only by the automated tests. It follows the v2
 * reference for paths, parameters, response shapes and errors, and checks each signature with its
 * own code. It proves the app speaks the documented protocol, not that Storyblocks accepts it:
 * that is what `npm run test:live` is for.
 */
export class StoryblocksStandIn {
  readonly received: Received[] = [];
  /** Replaces the answer to every request while set. */
  fault: Fault | null = null;

  #server = createServer((request, response) => {
    void this.#answer(request, response);
  });

  /** Returns the origin it listens on. */
  async start(port = 0): Promise<string> {
    await new Promise<void>((resolve) => this.#server.listen(port, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.#server.closeAllConnections();
    await new Promise((resolve) => this.#server.close(resolve));
  }

  reset(): void {
    this.received.length = 0;
    this.fault = null;
  }

  async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { pathname, searchParams } = new URL(request.url ?? "/", "http://stand-in");
    let text = "";
    for await (const chunk of request) text += chunk;
    const received: Received = {
      method: request.method ?? "GET",
      path: pathname,
      query: searchParams,
      body: text ? JSON.parse(text) : undefined,
    };
    this.received.push(received);

    // Clip pages are public HTML: no signature, and the app only ever asks for this path.
    if (pathname.startsWith(PAGE_PREFIX)) {
      const { status, html } = pageFor(pathname);
      if (this.fault?.delayMs) await new Promise((done) => setTimeout(done, this.fault?.delayMs));
      response.writeHead(this.fault?.status ?? status, {
        "Content-Type": "text/html; charset=utf-8",
      });
      response.end(this.fault?.body ?? html);
      return;
    }

    const { status, body } = respond(received);
    if (this.fault?.delayMs) await new Promise((done) => setTimeout(done, this.fault?.delayMs));
    response.writeHead(this.fault?.status ?? status, { "Content-Type": "application/json" });
    response.end(this.fault?.body ?? JSON.stringify(body));
  }
}

interface Answer {
  status: number;
  body: unknown;
}

function respond({ method, path, query, body }: Received): Answer {
  if (!isAuthentic(path, query)) return failure(403, "APIKEY header is invalid");

  const endpoint = `${method} ${path.replace(/\/\d+$/, "/:id")}`;
  const id = Number(/\/(\d+)$/.exec(path)?.[1]);
  const clip = library.find((candidate) => candidate.id === id);

  switch (endpoint) {
    case `GET ${VIDEOS}/search`:
      return attributed(query) ?? search(query);
    case `GET ${VIDEOS}/stock-item/details/:id`:
      return clip ? success(details(clip)) : failure(404, "Stock item not found");
    case `POST ${VIDEOS}/stock-item/details`:
      return batchDetails(query, body as { stockItemIds: unknown[] });
    case `GET ${VIDEOS}/stock-item/download/:id`:
      if (!clip) return failure(404, "Stock item not found");
      if (clip.refused) return failure(403, "API function request is invalid.");
      return attributed(query) ?? success(downloadLinks(clip));
    default:
      return failure(404, "Not found");
  }
}

function isAuthentic(path: string, query: URLSearchParams): boolean {
  const expires = Number(query.get("EXPIRES"));
  const now = Date.now() / 1000;
  const expected = createHmac("sha256", PRIVATE_KEY + query.get("EXPIRES"))
    .update(path)
    .digest("hex");
  return (
    query.get("APIKEY") === PUBLIC_KEY &&
    expires > now &&
    expires <= now + MAX_LIFETIME_SECONDS &&
    query.get("HMAC") === expected
  );
}

/** Search and download must say who is asking and for which project. */
function attributed(query: URLSearchParams): Answer | null {
  const valid = query.get("user_id") && /^[\w-]+$/.test(query.get("project_id") ?? "");
  return valid ? null : failure(400, { user_id: "is required", project_id: "is required" });
}

function search(query: URLSearchParams): Answer {
  const size = Number(query.get("results_per_page") ?? 20);
  if (size > 250) return failure(400, { results_per_page: "cannot exceed 250" });

  const keywords = (query.get("keywords") ?? "").toLowerCase().split(/[\s,]+/);
  const matches = library.filter(({ title }) => {
    const words = title.toLowerCase().split(/[^a-z0-9]+/);
    return keywords.some((keyword) => keyword.length > 3 && words.includes(keyword));
  });
  // As documented: no url_id, content_id or formats in search results.
  const results = matches.slice(0, size).map(({ id, title, duration, durationMs }) => ({
    id,
    title,
    type: "footage",
    contentClass: "video",
    is_new: false,
    ...media(id),
    duration,
    durationMs,
    orientation: "horizontal",
  }));
  return success({ total_results: matches.length, results });
}

function batchDetails(query: URLSearchParams, body: { stockItemIds: unknown[] }): Answer {
  const size = Number(query.get("results_per_page") ?? 10);
  const found = library.filter(({ id }) => body.stockItemIds.includes(id));
  return success({
    total_results: found.length,
    total_pages: Math.ceil(found.length / size),
    results: {
      invalid_stock_ids: [],
      stock_ids_not_found: [],
      stock_items: found.slice(0, size).map(details),
    },
  });
}

function details(clip: LibraryClip) {
  const { formats, ...fields } = clip;
  delete fields.refused;
  const download_formats = Object.fromEntries(
    Object.entries(formats).map(([container, list]) => [
      container,
      Object.fromEntries(
        list.map((format) => [
          `_${format.resolution}p`,
          { format_name: `HD${container}`, bitrate_kbps: 8231, frame_rate: 29.97, ...format },
        ]),
      ),
    ]),
  );
  return {
    ...fields,
    ...media(clip.id),
    type: "Footage",
    contentClass: "video",
    asset_id: `SBV-${clip.content_id}`,
    description: null,
    expiration_date: null,
    download_formats,
  };
}

function media(id: number) {
  const sizes = ["_180p", "_360p", "_480p", "_720p"];
  return {
    thumbnail_url: `${CDN}/thumbnail/${id}.jpg`,
    preview_urls: Object.fromEntries(
      sizes.map((size) => [size, `${CDN}/preview/${id}${size}.mp4`]),
    ),
  };
}

function downloadLinks({ id, formats }: LibraryClip) {
  const signed = "response-content-disposition=attachment&Expires=1&Signature=stand-in";
  return Object.fromEntries(
    Object.entries(formats).map(([container, list]) => [
      container,
      Object.fromEntries(
        list.map(({ resolution }) => [
          `_${resolution}p`,
          `${CDN}/content/${id}_${resolution}.${container.toLowerCase()}?${signed}`,
        ]),
      ),
    ]),
  );
}

function success(body: unknown): Answer {
  return { status: 200, body };
}

function failure(status: number, errors: unknown): Answer {
  return { status, body: { errors } };
}

/** Serves the clip page the app reads when it has no Storyblocks API keys. */
function pageFor(pathname: string): { status: number; html: string } {
  const slug = decodeURIComponent(pathname.slice(PAGE_PREFIX.length).replace(/\/+$/, ""));

  // Fixtures for the awkward shapes a real page can have.
  if (slug.startsWith("blank-")) {
    return {
      status: 200,
      html: "<!doctype html><html><head><title></title></head><body></body></html>",
    };
  }
  if (slug.startsWith("no-preview-")) {
    return { status: 200, html: noPreviewPage() };
  }
  if (slug.startsWith("embedded-")) {
    return { status: 200, html: embeddedStatePage() };
  }

  const clip = library.find((candidate) => candidate.url_id === slug);
  if (!clip) {
    return { status: 404, html: "<!doctype html><html><body><p>Not found</p></body></html>" };
  }
  return { status: 200, html: clipPage(clip) };
}

/**
 * A full clip page: share meta tags, JSON-LD structured data, and the JSON state
 * the player renders from — the three sources the app reads, in that priority.
 */
function clipPage(clip: LibraryClip): string {
  const preview = `${CDN}/preview/${clip.id}_720p.mp4`;
  const thumbnail = `${CDN}/thumbnail/${clip.id}.jpg`;
  const duration = `PT${clip.durationMs / 1000}S`;
  const state = JSON.stringify({
    stockItem: {
      id: clip.id,
      title: clip.title,
      durationMs: clip.durationMs,
      isEditorial: clip.is_editorial,
      previewUrl: preview,
      thumbnailUrl: thumbnail,
    },
  }).replaceAll("/", "\\/");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${clip.title} | Storyblocks</title>
<meta property="og:title" content="${clip.title} | Storyblocks" />
<meta property="og:image" content="${thumbnail}" />
<script type="application/ld+json">{"@context":"https://schema.org","@type":"VideoObject","name":"${clip.title}","contentUrl":"${preview}","thumbnailUrl":"${thumbnail}","duration":"${duration}"}</script>
</head>
<body>
<div id="player"></div>
<script>window.__STATE__=${state};</script>
</body>
</html>`;
}

/** Only the embedded player state: no meta tags, no JSON-LD. */
function embeddedStatePage(): string {
  return `<!doctype html>
<html lang="en">
<head><title>Embedded preview only | Storyblocks</title></head>
<body><script>window.__STATE__=${JSON.stringify({
    stockItem: {
      title: "Embedded preview only",
      durationMs: 12_500,
      isEditorial: true,
      previewUrl: `${CDN}/preview/5550001_720p.mp4`,
      thumbnailUrl: `${CDN}/thumbnail/5550001.jpg`,
    },
  }).replaceAll("/", "\\/")};</script></body>
</html>`;
}

/** A page that identifies the clip but offers nothing to play or download. */
function noPreviewPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Template item | Storyblocks</title>
<meta property="og:title" content="Template item | Storyblocks" />
<meta property="og:image" content="${CDN}/thumbnail/9999999.jpg" />
</head>
<body><p>This item has no preview.</p></body>
</html>`;
}
