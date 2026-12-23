/** Shapes shared by the API routes and the browser. */

export const CONTAINERS = ["MP4", "MOV"] as const;
export type Container = (typeof CONTAINERS)[number];

/** Storyblocks' own labels. 2160 is shown as 4K. */
export const RESOLUTIONS = [2160, 1080, 720] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export interface VideoFormat {
  container: Container;
  resolution: Resolution;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  codec: string | null;
  sizeBytes: number | null;
}

export interface Video {
  id: number;
  /** The clip's page slug, echoed back when a download needs the page again. */
  slug: string;
  title: string;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  isEditorial: boolean;
  /**
   * False when the deployment runs without Storyblocks API keys: the file behind
   * Download is then the watermarked preview, not a licensed original.
   */
  canDownloadOriginal: boolean;
  /** Never empty: a clip without a downloadable file is reported as an error instead. */
  formats: VideoFormat[];
}

export interface VideoResponse {
  video: Video;
}

export interface DownloadResponse {
  url: string;
}

export type ErrorCode =
  | "invalid_request"
  | "invalid_url"
  | "cross_site_request"
  | "rate_limited"
  | "sign_in_required"
  | "invalid_access_key"
  | "not_configured"
  | "downloads_not_configured"
  | "video_not_found"
  | "no_formats"
  | "format_unavailable"
  | "download_not_permitted"
  | "upstream_auth"
  | "upstream_rate_limited"
  | "upstream_timeout"
  | "upstream_unavailable"
  | "admin_sign_in_required"
  | "admin_sign_in_failed"
  | "admin_not_configured"
  | "upload_unreadable"
  | "internal";

export interface ErrorResponse {
  error: { code: ErrorCode; message: string };
}
