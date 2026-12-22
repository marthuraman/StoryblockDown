import { beforeEach, describe, expect, it, vi } from "vitest";
import * as download from "@/app/api/download/route";
import * as video from "@/app/api/video/route";
import { moon, pageUrl, sharks, vertical } from "../support/library";
import { addPerson, send, signIn, standIn, setupStandIn } from "./harness";

setupStandIn();

// Neither key set: the app falls back to reading clip pages from the stand-in.
beforeEach(() => {
  vi.stubEnv("STORYBLOCKS_PUBLIC_KEY", "");
  vi.stubEnv("STORYBLOCKS_PRIVATE_KEY", "");
});

const lookUp = (url: string) => send(video.POST, { url });
const apiCalls = () => standIn.received.filter(({ path }) => path.startsWith("/api/"));
const pageCalls = () => standIn.received.filter(({ path }) => path.startsWith("/video/stock/"));

describe("looking a clip up from its public page", () => {
  it("reads the page without any Storyblocks API keys", async () => {
    const { status, body } = await lookUp(pageUrl(sharks));
    expect(status).toBe(200);
    expect(body.video).toMatchObject({
      slug: sharks.url_id,
      title: sharks.title,
      durationSeconds: 30.03,
      thumbnailUrl: "https://d2v9y0dukr6mq2.cloudfront.net/video/thumbnail/8180348.jpg",
      previewUrl: "https://d2v9y0dukr6mq2.cloudfront.net/video/preview/8180348_720p.mp4",
      isEditorial: false,
      canDownloadOriginal: false,
    });
    expect(body.video.id).toBeGreaterThan(0);
    expect(body.video.formats).toEqual([
      {
        container: "MP4",
        resolution: 720,
        width: null,
        height: null,
        frameRate: null,
        codec: null,
        sizeBytes: null,
      },
    ]);
    expect(apiCalls()).toEqual([]);
    expect(pageCalls()).toHaveLength(1);
  });

  it("takes the number at the end of the link as the id", async () => {
    const { body } = await lookUp(pageUrl(moon));
    expect(body.video.id).toBe(moon.content_id);
  });

  it("reports an editorial clip as it is", async () => {
    const { body } = await lookUp(pageUrl(vertical));
    expect(body.video).toMatchObject({ isEditorial: true, canDownloadOriginal: false });
  });

  it("finds the clip when only the player's state is on the page", async () => {
    const { status, body } = await lookUp(
      "https://www.storyblocks.com/video/stock/embedded-preview-clip",
    );
    expect(status).toBe(200);
    expect(body.video).toMatchObject({
      title: "Embedded preview only",
      durationSeconds: 12.5,
      isEditorial: true,
      previewUrl: "https://d2v9y0dukr6mq2.cloudfront.net/video/preview/5550001_720p.mp4",
      thumbnailUrl: "https://d2v9y0dukr6mq2.cloudfront.net/video/thumbnail/5550001.jpg",
      canDownloadOriginal: false,
    });
  });

  it("says when the clip's page is gone", async () => {
    const { status, body } = await lookUp(
      "https://www.storyblocks.com/video/stock/nothing-like-this-dpb2zsf",
    );
    expect(status).toBe(404);
    expect(body.error.code).toBe("video_not_found");
    expect(body.error.message).toContain("couldn’t be found");
  });

  it("says so when the page holds nothing it recognizes", async () => {
    const { status, body } = await lookUp(
      "https://www.storyblocks.com/video/stock/blank-page-dpb2zsf",
    );
    expect(status).toBe(502);
    expect(body.error.code).toBe("upstream_unavailable");
  });

  it("says when the page offers nothing to download", async () => {
    const { status, body } = await lookUp(
      "https://www.storyblocks.com/video/stock/no-preview-item-dpb2zsf",
    );
    expect(status).toBe(404);
    expect(body.error.code).toBe("no_formats");
    expect(body.error.message).toContain("No downloadable preview");
  });

  it.each([
    "http://169.254.169.254/latest/meta-data/",
    "https://www.storyblocks.com@example.com/video/stock/clip-dpb2zsf",
    "https://www.storyblocks.com/video/search/night",
  ])("refuses %s before fetching anything", async (url) => {
    const { status, body } = await lookUp(url);
    expect(status).toBe(400);
    expect(body.error.code).toBe("invalid_url");
    expect(standIn.received).toEqual([]);
  });

  it("limits how often one visitor can look clips up", async () => {
    const attempts = [];
    for (let count = 0; count < 21; count += 1) attempts.push(await lookUp(pageUrl(sharks)));
    expect(attempts[20]!.status).toBe(429);
    expect(pageCalls().length).toBeLessThanOrEqual(20);
  });
});

describe("explaining trouble with the page", () => {
  it("gives up when the page doesn't answer in time", async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(50));
    standIn.fault = { delayMs: 500 };
    const { status, body } = await lookUp(pageUrl(sharks));
    expect(status).toBe(504);
    expect(body.error.code).toBe("upstream_timeout");
  });

  it("says so when Storyblocks can't be reached", async () => {
    vi.stubEnv("STORYBLOCKS_API_ORIGIN", "http://127.0.0.1:9");
    const { status, body } = await lookUp(pageUrl(sharks));
    expect(status).toBe(502);
    expect(body.error.code).toBe("upstream_unavailable");
  });

  it("refuses a page origin that isn't the local stand-in", async () => {
    vi.stubEnv("STORYBLOCKS_API_ORIGIN", "https://www.storyblocks.com.evil.example");
    const { status, body } = await lookUp(pageUrl(sharks));
    expect(status).toBe(503);
    expect(body.error.code).toBe("not_configured");
    expect(standIn.received).toEqual([]);
  });
});

describe("choosing between the API and the page", () => {
  it("runs with neither key set", async () => {
    expect((await lookUp(pageUrl(sharks))).status).toBe(200);
    expect(apiCalls()).toEqual([]);
  });

  it("refuses half a set of keys instead of guessing", async () => {
    vi.stubEnv("STORYBLOCKS_PRIVATE_KEY", "only-the-private-key");
    const { status, body } = await lookUp(pageUrl(sharks));
    expect(status).toBe(503);
    expect(body.error.code).toBe("not_configured");
    expect(standIn.received).toEqual([]);
  });
});

describe("downloading the preview without the API", () => {
  const request = (cookie?: string, body: Record<string, unknown> = {}) =>
    send(
      download.POST,
      { id: sharks.id, container: "MP4", resolution: 720, slug: sharks.url_id, ...body },
      { cookie },
    );

  it("needs a session first", async () => {
    addPerson();
    const { status, body } = await request();
    expect(status).toBe(401);
    expect(body.error.code).toBe("sign_in_required");
    expect(pageCalls()).toEqual([]);
  });

  it("returns the preview file the page plays", async () => {
    const cookie = await signIn(addPerson().accessKey);
    const { status, body, headers } = await request(cookie);
    expect(status).toBe(200);
    expect(body.url).toBe("https://d2v9y0dukr6mq2.cloudfront.net/video/preview/8180348_720p.mp4");
    expect(headers.get("cache-control")).toBe("no-store");
    expect(pageCalls().at(-1)?.path).toBe(`/video/stock/${sharks.url_id}`);
    expect(apiCalls()).toEqual([]);
  });

  it("won't take a slug that isn't a clip link", async () => {
    const cookie = await signIn(addPerson().accessKey);
    const bad = await Promise.all([
      request(cookie, { slug: "../secrets" }),
      request(cookie, { slug: "UPPERCASE-SLUG" }),
      request(cookie, { slug: "" }),
      request(cookie, { slug: undefined }),
    ]);
    for (const { status } of bad) expect(status).toBe(400);
    expect(pageCalls()).toEqual([]);
  });

  it("keeps downloads behind this app's access keys", async () => {
    addPerson();
    vi.stubEnv("ACCESS_KEYS", "");
    const { status, body } = await request();
    expect(status).toBe(503);
    expect(body.error.code).toBe("downloads_not_configured");
    expect(pageCalls()).toEqual([]);
  });
});
