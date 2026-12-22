import { createHash, randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import { afterAll, beforeAll, beforeEach, vi } from "vitest";
import * as session from "@/app/api/session/route";
import { PRIVATE_KEY, PUBLIC_KEY, StoryblocksStandIn } from "../support/stand-in";

type Handler = (request: NextRequest) => Promise<NextResponse>;

export const standIn = new StoryblocksStandIn();
let origin = "";
let visitors = 0;
let visitorIp = "";

/** Starts the stand-in and gives every test its own configuration and rate-limit allowance. */
export function setupStandIn(): void {
  beforeAll(async () => {
    origin = await standIn.start();
  });
  afterAll(() => standIn.stop());

  beforeEach(() => {
    standIn.reset();
    visitorIp = `198.51.100.${(visitors += 1)}`;
    vi.stubEnv("STORYBLOCKS_API_ORIGIN", origin);
    vi.stubEnv("STORYBLOCKS_PUBLIC_KEY", PUBLIC_KEY);
    vi.stubEnv("STORYBLOCKS_PRIVATE_KEY", PRIVATE_KEY);
    vi.stubEnv("SESSION_SECRET", "a-session-secret-used-only-in-tests");
    // Visitors are told apart by the address Vercel reports.
    vi.stubEnv("VERCEL", "1");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
}

interface Options {
  method?: string;
  cookie?: string;
  headers?: Record<string, string>;
}

export async function send(handler: Handler, body: unknown, options: Options = {}) {
  const response = await handler(
    new NextRequest("https://downloader.test/api", {
      method: options.method ?? "POST",
      headers: {
        host: "downloader.test",
        "content-type": "application/json",
        "sec-fetch-site": "same-origin",
        "x-real-ip": visitorIp,
        ...(options.cookie && { cookie: options.cookie }),
        ...options.headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
  return { status: response.status, headers: response.headers, body: await response.json() };
}

/** Registers a new person with their own access key. */
export function addPerson() {
  const name = `person-${(visitors += 1)}`;
  const accessKey = randomBytes(24).toString("base64url");
  const hash = createHash("sha256").update(accessKey).digest("hex");
  vi.stubEnv("ACCESS_KEYS", `${name}:${hash}`);
  return { name, accessKey };
}

export async function signIn(accessKey: string): Promise<string> {
  const { headers } = await send(session.POST, { accessKey });
  return headers.get("set-cookie")?.split(";")[0] ?? "";
}

export function loggedErrors(): string {
  return JSON.stringify(vi.mocked(console.error).mock.calls);
}
