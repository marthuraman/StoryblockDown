import { expect, it } from "vitest";
import type { VideoFormat } from "@/lib/contract";
import { formatDuration, formatSize, formatSpecs } from "@/lib/format";

it.each([
  [0.4, "0:01"],
  [30.03, "0:30"],
  [59.6, "1:00"],
  [4068, "1:07:48"],
])("formats %s seconds as %s", (seconds, expected) => {
  expect(formatDuration(seconds)).toBe(expected);
});

it.each([
  [2856262447, "2.9 GB"],
  [109860263, "110 MB"],
  [200000, "1 MB"],
])("formats %s bytes as %s", (bytes, expected) => {
  expect(formatSize(bytes)).toBe(expected);
});

const full: VideoFormat = {
  container: "MP4",
  resolution: 2160,
  width: 3840,
  height: 2160,
  frameRate: 29.97002997,
  codec: "h264",
  sizeBytes: 109860263,
};

it("describes a file", () => {
  expect(formatSpecs(full)).toBe("3840 × 2160 · 29.97 fps · H.264");
});

it("leaves out what Storyblocks doesn't say", () => {
  expect(formatSpecs({ ...full, width: null, codec: null })).toBe("29.97 fps");
});
