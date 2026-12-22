import "server-only";
import { ApiError } from "@/server/errors";

const OFFICIAL_ORIGIN = "https://api.storyblocks.com";
const OFFICIAL_PAGE_ORIGIN = "https://www.storyblocks.com";
const ACCESS_ENTRY = /^([\w.-]{1,64}):([0-9a-f]{64})$/;

export interface StoryblocksConfig {
  origin: string;
  publicKey: string;
  privateKey: string;
  projectId: string;
}

export interface AccessConfig {
  sessionSecret: string;
  /** Maps each person's name to the SHA-256 of their access key. */
  keyHashes: Map<string, string>;
}

export function storyblocksConfig(): StoryblocksConfig {
  const publicKey = read("STORYBLOCKS_PUBLIC_KEY");
  const privateKey = read("STORYBLOCKS_PRIVATE_KEY");
  if (!publicKey || !privateKey) {
    throw new ApiError("not_configured", {
      detail: "Set STORYBLOCKS_PUBLIC_KEY and STORYBLOCKS_PRIVATE_KEY",
    });
  }

  const projectId = read("STORYBLOCKS_PROJECT_ID") ?? "video-downloader";
  if (!/^[\w-]+$/.test(projectId)) {
    throw new ApiError("not_configured", {
      detail: "STORYBLOCKS_PROJECT_ID may only contain letters, numbers, dashes and underscores",
    });
  }

  return { origin: apiOrigin(), publicKey, privateKey, projectId };
}

export type StoryblocksMode = "api" | "page";

/**
 * Both keys present means the signed Storyblocks API; neither means the app reads the
 * clip's public page instead. One key without the other is a setup mistake, not a mode.
 */
export function storyblocksMode(): StoryblocksMode {
  const publicKey = read("STORYBLOCKS_PUBLIC_KEY");
  const privateKey = read("STORYBLOCKS_PRIVATE_KEY");
  if (publicKey && privateKey) return "api";
  if (!publicKey && !privateKey) return "page";
  throw new ApiError("not_configured", {
    detail:
      "Set both STORYBLOCKS_PUBLIC_KEY and STORYBLOCKS_PRIVATE_KEY, or remove both to run without the API",
  });
}

/**
 * Where clip pages are read from. The automated tests point this at a stand-in;
 * any other override host is refused, so a mistyped variable can't send requests
 * somewhere unexpected.
 */
export function pageOrigin(): string {
  return testOriginOverride() ?? OFFICIAL_PAGE_ORIGIN;
}

/**
 * The automated tests run against a stand-in on this machine. Any other host is
 * refused, so a mistyped variable can't send the API keys somewhere else.
 */
function apiOrigin(): string {
  return testOriginOverride() ?? OFFICIAL_ORIGIN;
}

function testOriginOverride(): string | null {
  const override = read("STORYBLOCKS_API_ORIGIN");
  if (!override) return null;
  if (!URL.canParse(override) || new URL(override).hostname !== "127.0.0.1") {
    throw new ApiError("not_configured", {
      detail: "STORYBLOCKS_API_ORIGIN is for tests and only accepts 127.0.0.1. Unset it",
    });
  }
  return new URL(override).origin;
}

/** Downloads stay off until this is set up: an open deployment would hand licensed files to anyone. */
export function accessConfig(): AccessConfig {
  const sessionSecret = read("SESSION_SECRET");
  const entries = read("ACCESS_KEYS")?.split(",");
  if (!sessionSecret || !entries) {
    throw new ApiError("downloads_not_configured", {
      detail: "Set SESSION_SECRET and ACCESS_KEYS (see README)",
    });
  }
  if (sessionSecret.length < 32) {
    throw new ApiError("downloads_not_configured", {
      detail: "SESSION_SECRET must be at least 32 characters",
    });
  }

  const keyHashes = new Map<string, string>();
  for (const entry of entries) {
    const [, name, hash] = ACCESS_ENTRY.exec(entry.trim()) ?? [];
    if (!name || !hash) {
      throw new ApiError("downloads_not_configured", {
        detail: "ACCESS_KEYS has a malformed entry. Create entries with `npm run access-key`",
      });
    }
    keyHashes.set(name, hash);
  }
  return { sessionSecret, keyHashes };
}

function read(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}
