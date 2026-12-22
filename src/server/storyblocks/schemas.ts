import { z } from "zod";
import { CONTAINERS, RESOLUTIONS, type Video, type VideoFormat } from "@/lib/contract";
import { isMediaUrl } from "@/lib/media-hosts";

// Only what identifies a clip is required. Everything else is optional, so a missing or
// reshaped detail costs that detail and not the whole lookup.
const optionalNumber = z.coerce.number().nullish().catch(null);
const optionalText = z.string().nullish().catch(null);

const formatSchema = z.object({
  file_size_bytes: optionalNumber,
  width: optionalNumber,
  height: optionalNumber,
  frame_rate: optionalNumber,
  video_codec: optionalText,
});

/** `{ MP4: { _1080p: … }, MOV: { … } }`: format details and download links share this layout. */
function byFormat<T extends z.ZodType>(value: T) {
  const byResolution = z
    .object({ _2160p: value.nullish(), _1080p: value.nullish(), _720p: value.nullish() })
    .nullish();
  return z.object({ MP4: byResolution, MOV: byResolution });
}

export const itemSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().catch("Untitled clip"),
  url_id: optionalText,
  content_id: optionalNumber,
  duration: optionalNumber,
  durationMs: optionalNumber,
  is_editorial: z.boolean().nullish().catch(null),
  thumbnail_url: optionalText,
  preview_urls: z.record(z.string(), optionalText).nullish().catch(null),
  download_formats: byFormat(formatSchema).nullish().catch(null),
});
export type StockItem = z.infer<typeof itemSchema>;

export const searchSchema = z.object({
  results: z.array(z.object({ id: z.number().int().positive(), title: z.string().catch("") })),
});

export const batchSchema = z.object({
  results: z.object({ stock_items: z.array(itemSchema) }),
});

export const downloadSchema = byFormat(z.string());

export function toVideo(item: StockItem, slug: string): Video {
  const previews = ["_720p", "_480p", "_360p", "_180p"].map((size) => item.preview_urls?.[size]);
  return {
    id: item.id,
    slug,
    title: item.title,
    durationSeconds: item.durationMs ? item.durationMs / 1000 : (item.duration ?? null),
    thumbnailUrl: firstMediaUrl([item.thumbnail_url]),
    previewUrl: firstMediaUrl(previews),
    isEditorial: item.is_editorial === true,
    canDownloadOriginal: true,
    formats: toFormats(item),
  };
}

/** Largest first, with MP4 ahead of MOV at the same size. */
function toFormats(item: StockItem): VideoFormat[] {
  return RESOLUTIONS.flatMap((resolution) =>
    CONTAINERS.flatMap((container) => {
      const format = item.download_formats?.[container]?.[`_${resolution}p`];
      if (!format) return [];
      return {
        container,
        resolution,
        width: format.width ?? null,
        height: format.height ?? null,
        frameRate: format.frame_rate ?? null,
        codec: format.video_codec ?? null,
        sizeBytes: format.file_size_bytes ?? null,
      };
    }),
  );
}

function firstMediaUrl(candidates: (string | null | undefined)[]): string | null {
  return candidates.find((url) => url && isMediaUrl(url)) ?? null;
}
