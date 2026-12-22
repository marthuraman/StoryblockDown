import { describe, expect, it } from "vitest";
import { isClipSlug, parseVideoUrl } from "@/lib/video-url";

// Links to real clips, covering every shape seen: numbers, short and long codes, codes with a
// dash or underscore, and titles with runs of dashes.
const REAL_SLUGS = [
  "london-skyline-at-night-354225492",
  "shallow-wave-timelapse-dpb2zsf",
  "big-angry-barking-dog-hhjedssebj2um1pik",
  "portrait-of-a-cute-mongrel-dog-outdoors-b-jh3qvknju6mq3wm",
  "super-hero-logo-intro-se_jejpquka9wb4lp",
  "laser-vision-correction---ophthalmology-surgery-wthout-anesthesia-close-up-h6fkb0gnkeiz9gn72p",
];

describe("parseVideoUrl", () => {
  it.each(REAL_SLUGS)("accepts %s", (slug) => {
    const url = `https://www.storyblocks.com/video/stock/${slug}`;
    expect(parseVideoUrl(url)).toEqual({ ok: true, slug });
  });

  it.each([
    "https://storyblocks.com/video/stock/shallow-wave-timelapse-dpb2zsf",
    "http://www.storyblocks.com/video/stock/shallow-wave-timelapse-dpb2zsf",
    "www.storyblocks.com/video/stock/shallow-wave-timelapse-dpb2zsf",
    "storyblocks.com/video/stock/shallow-wave-timelapse-dpb2zsf",
    "  https://www.storyblocks.com/video/stock/shallow-wave-timelapse-dpb2zsf/\n",
    "https://www.storyblocks.com/video/stock/shallow-wave-timelapse-dpb2zsf?preview=1#player",
    "HTTPS://WWW.STORYBLOCKS.COM/video/stock/Shallow-Wave-Timelapse-DPB2ZSF",
  ])("accepts the ways people paste a link: %s", (url) => {
    expect(parseVideoUrl(url)).toEqual({ ok: true, slug: "shallow-wave-timelapse-dpb2zsf" });
  });

  it.each([
    "https://example.com/video/stock/clip-dpb2zsf",
    "https://storyblocks.com.example.com/video/stock/clip-dpb2zsf",
    "https://notstoryblocks.com/video/stock/clip-dpb2zsf",
    "https://www.storyblocks.com@example.com/video/stock/clip-dpb2zsf",
    "https://user:pass@www.storyblocks.com/video/stock/clip-dpb2zsf",
    "https://www.storyblocks.com:8443/video/stock/clip-dpb2zsf",
    "https://example.com\\@www.storyblocks.com/video/stock/clip-dpb2zsf",
    "https://www.st\u043eryblocks.com/video/stock/clip-dpb2zsf",
    "http://127.0.0.1/video/stock/clip-dpb2zsf",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/video/stock/clip-dpb2zsf",
    "file:///video/stock/clip-dpb2zsf",
    "javascript://www.storyblocks.com/video/stock/clip-dpb2zsf",
    "ftp://www.storyblocks.com/video/stock/clip-dpb2zsf",
    "not a link",
    `https://www.storyblocks.com/video/stock/${"a".repeat(1000)}`,
  ])("rejects anything that isn't a Storyblocks address: %s", (url) => {
    expect(parseVideoUrl(url)).toMatchObject({
      ok: false,
      message: expect.stringContaining("isn’t a Storyblocks link"),
    });
  });

  it.each([
    "https://www.storyblocks.com",
    "https://www.storyblocks.com/video/search/night",
    "https://www.storyblocks.com/audio/stock/water-bottle-lid-rtoecafbirk0ebi2sg",
    "https://www.storyblocks.com/video/stock/",
    "https://www.storyblocks.com/video/stock/clip-dpb2zsf/related",
    "https://www.storyblocks.com/video/stock/../../account",
    "https://www.storyblocks.com/video/stock/..%2F..%2Faccount",
  ])("asks for a clip when the page isn't one: %s", (url) => {
    expect(parseVideoUrl(url)).toMatchObject({
      ok: false,
      message: expect.stringContaining("single video"),
    });
  });

  it("asks for a link when there is none", () => {
    expect(parseVideoUrl("  ")).toEqual({ ok: false, message: "Paste a Storyblocks video link." });
  });
});

describe("isClipSlug", () => {
  it.each(REAL_SLUGS)("accepts the shape parseVideoUrl produces: %s", (slug) => {
    expect(isClipSlug(slug)).toBe(true);
  });

  it("accepts a slug after the paste helpers have lower-cased it", () => {
    expect(isClipSlug("shallow-wave-timelapse-dpb2zsf")).toBe(true);
  });

  it.each([
    "",
    "UPPERCASE-SLUG",
    "has spaces",
    "slash/inside",
    "dot.tld",
    "../escape",
    "-starts-with-dash",
    `a${"b".repeat(1000)}`,
  ])("rejects %o", (slug) => {
    expect(isClipSlug(slug)).toBe(false);
  });
});
