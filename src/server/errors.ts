import type { ErrorCode } from "@/lib/contract";

const RESPONSES: Record<ErrorCode, { status: number; message: string }> = {
  invalid_request: {
    status: 400,
    message: "That request wasn’t valid. Reload the page and retry.",
  },
  invalid_url: { status: 400, message: "Paste a Storyblocks video link." },
  cross_site_request: { status: 403, message: "Requests from other sites aren’t accepted." },
  rate_limited: { status: 429, message: "Too many requests. Wait a moment, then try again." },
  sign_in_required: { status: 401, message: "Enter your access key to download files." },
  invalid_access_key: {
    status: 401,
    message: "That access key isn’t valid. Check it and try again.",
  },
  not_configured: {
    status: 503,
    message:
      "This deployment’s Storyblocks API keys aren’t set up correctly. Whoever runs it needs to fix them — or remove both keys to run without the API.",
  },
  downloads_not_configured: {
    status: 503,
    message:
      "Downloads are switched off until access keys are set up. Whoever runs this deployment needs to add them.",
  },
  video_not_found: {
    status: 404,
    message:
      "No matching clip in the Storyblocks API library. Check the link, or try another clip: some on the website aren’t offered through the API.",
  },
  no_formats: {
    status: 404,
    message: "This item has no 720p, 1080p or 4K video file. It may be a template.",
  },
  format_unavailable: {
    status: 404,
    message: "That version is no longer offered. Fetch the video again to see what is.",
  },
  download_not_permitted: {
    status: 403,
    message:
      "Storyblocks refused this download. The API plan may not include it, or its download limit has been reached.",
  },
  upstream_auth: {
    status: 502,
    message:
      "Storyblocks rejected this deployment’s API keys. Whoever runs it needs to check they are correct and active.",
  },
  upstream_rate_limited: {
    status: 503,
    message: "The Storyblocks API limit has been reached. Try again in a few minutes.",
  },
  upstream_timeout: { status: 504, message: "Storyblocks took too long to answer. Try again." },
  upstream_unavailable: {
    status: 502,
    message: "Storyblocks isn’t responding properly right now. Try again in a minute.",
  },
  admin_sign_in_required: {
    status: 401,
    message: "Sign in as the fundraiser admin to do this.",
  },
  admin_sign_in_failed: {
    status: 401,
    message: "Those credentials don’t match. Check them and try again.",
  },
  admin_not_configured: {
    status: 503,
    message:
      "Admin sign-in isn’t set up. Set FUNDRAISER_ADMIN_PASSWORD and FUNDRAISER_SESSION_SECRET, or configure Supabase Auth.",
  },
  upload_unreadable: {
    status: 422,
    message: "We couldn’t read any transactions from that file. Try the bank’s CSV or Excel export.",
  },
  internal: { status: 500, message: "Something broke on our side. Try again." },
};

interface Options {
  /** Shown to the visitor instead of the default text. */
  message?: string;
  /** Written to the server log only. Must never contain keys or signatures. */
  detail?: string;
  retryAfterSeconds?: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail?: string;
  readonly retryAfterSeconds?: number;

  constructor(
    readonly code: ErrorCode,
    { message, detail, retryAfterSeconds }: Options = {},
  ) {
    super(message ?? RESPONSES[code].message);
    this.name = "ApiError";
    this.status = RESPONSES[code].status;
    this.detail = detail;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
