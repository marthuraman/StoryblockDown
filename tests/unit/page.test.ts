import { describe, expect, it } from "vitest";
import { parseClipPage } from "@/server/storyblocks/page";

const CDN = "https://d2v9y0dukr6mq2.cloudfront.net/video";

describe("reading a clip page", () => {
  it("prefers share tags, then structured data, then the player's state", () => {
    const html = `
<html><head>
<title>Something else | Storyblocks</title>
<meta property="og:title" content="A quiet lake at dawn | Storyblocks" />
<meta property="og:image" content="${CDN}/thumbnail/1.jpg" />
<meta property="og:video:secure_url" content="${CDN}/preview/1_1080p.mp4" />
<script type="application/ld+json">{"@type":"VideoObject","name":"Structured name","contentUrl":"${CDN}/preview/1_ld.mp4","duration":"PT1M5S"}</script>
<script>window.__STATE__={"stockItem":{"title":"Embedded name","previewUrl":"${CDN}/preview/1_emb.mp4","durationMs":9000,"isEditorial":true}};</script>
</head></html>`;
    expect(parseClipPage(html)).toEqual({
      title: "A quiet lake at dawn",
      thumbnailUrl: `${CDN}/thumbnail/1.jpg`,
      previewUrl: `${CDN}/preview/1_1080p.mp4`,
      durationSeconds: 65,
      isEditorial: true,
    });
  });

  it("falls back to JSON-LD when the share tags are missing", () => {
    const html = String.raw`<html><head>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"VideoObject","name":"Structured name","contentUrl":"https:\/\/dm0qx8t0i9gc9.cloudfront.net\/previews\/video-clip_720p.mp4","thumbnailUrl":"https:\/\/dm0qx8t0i9gc9.cloudfront.net\/previews\/thumb.jpg","duration":"PT30.03S"}</script>
</head></html>`;
    expect(parseClipPage(html)).toEqual({
      title: "Structured name",
      thumbnailUrl: "https://dm0qx8t0i9gc9.cloudfront.net/previews/thumb.jpg",
      previewUrl: "https://dm0qx8t0i9gc9.cloudfront.net/previews/video-clip_720p.mp4",
      durationSeconds: 30.03,
      isEditorial: false,
    });
  });

  it("reads a page that only carries the player's embedded state", () => {
    const html = String.raw`<!doctype html><html><head></head><body><script>var x={"stockItem":{"title":"Only embedded","durationMs":45500,"is_editorial":true,"previewUrl":"https:\/\/dm0qx8t0i9gc9.cloudfront.net\/previews\/foo_720p.mp4","thumbnailUrl":"https:\/\/dm0qx8t0i9gc9.cloudfront.net\/thumbs\/foo.jpg"}};</script></body></html>`;
    expect(parseClipPage(html)).toEqual({
      title: "Only embedded",
      thumbnailUrl: "https://dm0qx8t0i9gc9.cloudfront.net/thumbs/foo.jpg",
      previewUrl: "https://dm0qx8t0i9gc9.cloudfront.net/previews/foo_720p.mp4",
      durationSeconds: 45.5,
      isEditorial: true,
    });
  });

  it("takes the media tags when nothing else names a file", () => {
    const html = `<html><head><title>Tagged | Storyblocks</title></head>
<body><video controls poster="${CDN}/thumbnail/9.jpg" src="${CDN}/preview/9_720p.mp4"></video></body></html>`;
    expect(parseClipPage(html)).toEqual({
      title: "Tagged",
      thumbnailUrl: `${CDN}/thumbnail/9.jpg`,
      previewUrl: `${CDN}/preview/9_720p.mp4`,
      durationSeconds: null,
      isEditorial: false,
    });
  });

  it("drops media links that aren't on Storyblocks' hosts", () => {
    const html = `
<meta property="og:title" content="A tracker pixel" />
<meta property="og:video" content="https://tracker.example/x.mp4" />
<meta property="og:image" content="http://insecure.example/x.jpg" />
<script>window.__STATE__={"previewUrl":"javascript:alert(1)","thumbnailUrl":"//tracker.example/pixel.gif"};</script>`;
    expect(parseClipPage(html)).toEqual({
      title: "A tracker pixel",
      thumbnailUrl: null,
      previewUrl: null,
      durationSeconds: null,
      isEditorial: false,
    });
  });

  it("reads a plain <title> and a numeric duration", () => {
    const html = `<html><head><title>Plain title | Storyblocks</title><meta name="video:duration" content="42" /></head></html>`;
    expect(parseClipPage(html)).toMatchObject({ title: "Plain title", durationSeconds: 42 });
  });

  it("reads big plain durations as milliseconds", () => {
    const html = `<script>window.__STATE__={"duration":30030};</script>`;
    expect(parseClipPage(html).durationSeconds).toBe(30.03);
  });

  it("handles ISO durations with hours and minutes", () => {
    const html = `<script type="application/ld+json">{"@type":"VideoObject","name":"Long","contentUrl":"${CDN}/a.mp4","duration":"PT1H2M3S"}</script>`;
    expect(parseClipPage(html).durationSeconds).toBe(3723);
  });

  it("ignores structured data that isn't a video", () => {
    const html = `<script type="application/ld+json">{"@type":"WebSite","name":"Storyblocks"}</script>`;
    expect(parseClipPage(html).title).toBeNull();
  });
});
