import type { Resolution, VideoFormat } from "@/lib/contract";

export function formatDuration(seconds: number): string {
  const total = Math.max(1, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const tail = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${tail}` : `${minutes}:${tail}`;
}

export function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

export function formatResolution(resolution: Resolution): string {
  return resolution === 2160 ? "4K" : `${resolution}p`;
}

const CODEC_NAMES: Record<string, string> = {
  h264: "H.264",
  hevc: "HEVC",
  h265: "HEVC",
  mjpeg: "Photo JPEG",
  prores: "ProRes",
};

/** The details an editor checks before pulling a file, e.g. "3840 × 2160 · 29.97 fps · H.264". */
export function formatSpecs({ width, height, frameRate, codec }: VideoFormat): string {
  return [
    width && height ? `${width} × ${height}` : null,
    frameRate ? `${Number(frameRate.toFixed(3))} fps` : null,
    codec ? (CODEC_NAMES[codec.toLowerCase()] ?? codec.toUpperCase()) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
