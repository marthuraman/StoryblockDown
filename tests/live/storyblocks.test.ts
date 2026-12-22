import { describe, expect, it } from "vitest";
import { findVideo, getDownloadUrl } from "@/server/storyblocks/videos";

const enabled = process.env.STORYBLOCKS_LIVE_TEST === "1";
const hasKeys = Boolean(process.env.STORYBLOCKS_PUBLIC_KEY && process.env.STORYBLOCKS_PRIVATE_KEY);
const downloadEnabled = process.env.STORYBLOCKS_LIVE_TEST_DOWNLOAD === "1";

/** A real clip link. Its slug is also the API `url_id` used by the stand-in fixtures. */
const KNOWN_SLUG = "school-of-fish-sharks-swim-in-a-circle-smleuo42x";

describe.skipIf(!enabled || !hasKeys)("live Storyblocks API", () => {
  it("finds a clip by its page slug", async () => {
    const video = await findVideo(KNOWN_SLUG, "live-test");

    expect(video.id).toBeGreaterThan(0);
    expect(video.title).toBeTruthy();
    expect(video.formats.length).toBeGreaterThan(0);
    for (const format of video.formats) {
      expect([2160, 1080, 720]).toContain(format.resolution);
      expect(["MP4", "MOV"]).toContain(format.container);
    }
  });

  it.runIf(downloadEnabled)("returns an HTTPS original-file link", async () => {
    const video = await findVideo(KNOWN_SLUG, "live-test");
    const format = video.formats[0];
    expect(format).toBeDefined();

    const url = await getDownloadUrl(video.id, format!.container, format!.resolution, "live-test");
    expect(url.startsWith("https://")).toBe(true);
  });
});
