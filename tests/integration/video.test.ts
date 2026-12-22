import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/video/route";
import {
  dog,
  london,
  moon,
  notLondon,
  pageUrl,
  sharks,
  template,
  vertical,
} from "../support/library";
import { PRIVATE_KEY, PUBLIC_KEY } from "../support/stand-in";
import { loggedErrors, send, standIn, setupStandIn } from "./harness";

setupStandIn();

const lookUp = (url: string) => send(POST, { url });

describe("finding the clip behind a link", () => {
  it("returns what the page needs", async () => {
    const { status, body } = await lookUp(pageUrl(sharks));
    expect(status).toBe(200);
    expect(body.video).toMatchObject({
      id: 8180348,
      title: "School Of Fish. Sharks swim in a circle.",
      durationSeconds: 30.03,
      thumbnailUrl: "https://d2v9y0dukr6mq2.cloudfront.net/video/thumbnail/8180348.jpg",
      previewUrl: "https://d2v9y0dukr6mq2.cloudfront.net/video/preview/8180348_720p.mp4",
      isEditorial: false,
    });
    expect(
      body.video.formats.map((format: { resolution: number; container: string }) =>
        [format.resolution, format.container].join(" "),
      ),
    ).toEqual(["2160 MP4", "2160 MOV", "1080 MP4", "1080 MOV", "720 MP4"]);
    expect(body.video.formats[0]).toEqual({
      container: "MP4",
      resolution: 2160,
      width: 3840,
      height: 2160,
      frameRate: 29.97,
      codec: "h264",
      sizeBytes: 109860263,
    });
  });

  it("asks for a numbered clip directly", async () => {
    const { body } = await lookUp(pageUrl(moon));
    expect(body.video.id).toBe(moon.id);
    expect(standIn.received).toHaveLength(1);
  });

  it("doesn't mistake another clip's id for the number in the link", async () => {
    expect(notLondon.id).toBe(london.content_id);
    const { body } = await lookUp(pageUrl(london));
    expect(body.video).toMatchObject({ id: london.id, title: "London skyline at night" });
  });

  it("finds the right clip among many with the same title", async () => {
    const { body } = await lookUp(pageUrl(dog));
    expect(body.video.id).toBe(dog.id);

    const batches = standIn.received.filter(({ method }) => method === "POST");
    expect(batches).toHaveLength(3);
    for (const { body } of batches) {
      expect((body as { stockItemIds: number[] }).stockItemIds.length).toBeLessThanOrEqual(50);
    }
  });

  it("reports editorial and vertical clips as they are", async () => {
    const { body } = await lookUp(pageUrl(vertical));
    expect(body.video).toMatchObject({
      isEditorial: true,
      formats: [{ resolution: 1080, width: 1080, height: 1920 }],
    });
  });

  it("never settles for a similar clip", async () => {
    const { status, body } = await lookUp(
      "https://www.storyblocks.com/video/stock/london-skyline-at-night-999999999",
    );
    expect(status).toBe(404);
    expect(body.error.code).toBe("video_not_found");
  });

  it("says when an item has no video file to download", async () => {
    const { status, body } = await lookUp(pageUrl(template));
    expect(status).toBe(404);
    expect(body.error.code).toBe("no_formats");
  });

  it("doesn't request a download just to show a clip", async () => {
    await lookUp(pageUrl(sharks));
    expect(standIn.received.filter(({ path }) => path.includes("/download/"))).toEqual([]);
  });

  it("drops media links that aren't on Storyblocks' hosts", async () => {
    standIn.fault = {
      body: JSON.stringify({
        id: moon.id,
        title: moon.title,
        content_id: moon.content_id,
        thumbnail_url: "https://tracker.example/pixel.gif",
        preview_urls: { _720p: "javascript:alert(1)", _360p: "https://cdn.storyblocks.com/a.mp4" },
        download_formats: { MP4: { _720p: {} } },
      }),
    };
    const { body } = await lookUp(pageUrl(moon));
    expect(body.video).toMatchObject({
      thumbnailUrl: null,
      previewUrl: "https://cdn.storyblocks.com/a.mp4",
    });
  });
});

describe("refusing bad requests before calling Storyblocks", () => {
  it.each([
    "http://169.254.169.254/latest/meta-data/",
    "http://localhost:3000/video/stock/clip-dpb2zsf",
    "https://www.storyblocks.com@example.com/video/stock/clip-dpb2zsf",
    "https://www.storyblocks.com/video/search/night",
  ])("%s", async (url) => {
    const { status, body } = await lookUp(url);
    expect(status).toBe(400);
    expect(body.error.code).toBe("invalid_url");
    expect(standIn.received).toEqual([]);
  });

  it.each([
    ["a missing url", {}, {}],
    ["a url that isn't text", { url: ["x"] }, {}],
    ["broken JSON", "{", {}],
    ["an oversized body", { url: "x".repeat(5000) }, {}],
    ["a form post", "url=x", { "content-type": "application/x-www-form-urlencoded" }],
  ])("%s", async (_, body, headers) => {
    const response = await send(POST, body, { headers });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("invalid_request");
    expect(standIn.received).toEqual([]);
  });

  it.each([
    ["another site", { "sec-fetch-site": "cross-site" }],
    ["another subdomain", { "sec-fetch-site": "same-site" }],
    ["an older browser on another site", { "sec-fetch-site": "", origin: "https://example.com" }],
  ])("%s", async (_, headers) => {
    const { status, body } = await send(POST, { url: pageUrl(sharks) }, { headers });
    expect(status).toBe(403);
    expect(body.error.code).toBe("cross_site_request");
    expect(standIn.received).toEqual([]);
  });

  it("limits how often one visitor can look clips up", async () => {
    const attempts = [];
    for (let count = 0; count < 21; count += 1) attempts.push(await lookUp("nonsense"));
    expect(attempts.slice(0, 20).every(({ status }) => status === 400)).toBe(true);

    const { status, headers, body } = attempts[20]!;
    expect(status).toBe(429);
    expect(Number(headers.get("retry-after"))).toBeGreaterThan(0);
    expect(body.error.message).toMatch(/Try again in \d+ seconds?\./);

    const other = await send(POST, { url: "nonsense" }, { headers: { "x-real-ip": "192.0.2.1" } });
    expect(other.status).toBe(400);
  });
});

describe("explaining problems with Storyblocks", () => {
  it.each([
    [403, "upstream_auth", 502],
    [429, "upstream_rate_limited", 503],
    [400, "upstream_unavailable", 502],
    [500, "upstream_unavailable", 502],
  ])("answers %s with %s", async (fault, code, status) => {
    standIn.fault = { status: fault, body: '{"errors":"API function request is invalid."}' };
    const response = await lookUp(pageUrl(sharks));
    expect(response.status).toBe(status);
    expect(response.body.error.code).toBe(code);
  });

  it.each(["<html>Bad gateway</html>", '{"results":"soon"}', ""])(
    "handles an unreadable answer: %s",
    async (body) => {
      standIn.fault = { body };
      const response = await lookUp(pageUrl(sharks));
      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe("upstream_unavailable");
    },
  );

  it("reads answers padded with NUL characters", async () => {
    standIn.fault = {
      body: `\0{"id":347403518,"title":"Moon","content_id":347403518,"download_formats":{"MP4":{"_720p":{}}}}\0`,
    };
    expect((await lookUp(pageUrl(moon))).body.video.title).toBe("Moon");
  });

  it("gives up when Storyblocks doesn't answer in time", async () => {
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
});

describe("handling the API keys", () => {
  it("says when they're missing", async () => {
    vi.stubEnv("STORYBLOCKS_PRIVATE_KEY", "");
    const { status, body } = await lookUp(pageUrl(sharks));
    expect(status).toBe(503);
    expect(body.error.code).toBe("not_configured");
  });

  it("says when they're wrong", async () => {
    vi.stubEnv("STORYBLOCKS_PRIVATE_KEY", "wrong");
    const { status, body } = await lookUp(pageUrl(sharks));
    expect(status).toBe(502);
    expect(body.error.code).toBe("upstream_auth");
  });

  it("refuses to send them anywhere but Storyblocks", async () => {
    vi.stubEnv("STORYBLOCKS_API_ORIGIN", "https://api.storyblocks.example");
    const { status, body } = await lookUp(pageUrl(sharks));
    expect(status).toBe(503);
    expect(body.error.code).toBe("not_configured");
  });

  it("keeps them out of responses and logs", async () => {
    const answers = [await lookUp(pageUrl(sharks))];
    standIn.fault = { status: 403, body: '{"errors":"APIKEY header is invalid"}' };
    answers.push(await lookUp(pageUrl(sharks)));

    expect(loggedErrors()).toContain("APIKEY header is invalid");
    const everything = JSON.stringify(answers) + loggedErrors();
    expect(everything).not.toContain(PRIVATE_KEY);
    expect(everything).not.toContain(PUBLIC_KEY);
    expect(everything).not.toContain("HMAC=");
  });
});
