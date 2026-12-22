import { createHash } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { ACCESS_KEY } from "./tests/support/access-key.ts";
import { PRIVATE_KEY, PUBLIC_KEY } from "./tests/support/stand-in.ts";

const APP = "http://localhost:3100";
const STAND_IN = "http://127.0.0.1:4100";

/** Runs the production build in `.next`, so build first: `npm run build`. */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: APP,
    // Set this to use a Chromium that's already installed instead of Playwright's own.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"] },
    { name: "phone", use: devices["Pixel 7"] },
  ],
  webServer: [
    { command: "node tests/support/serve-stand-in.ts 4100", url: STAND_IN },
    {
      command: "npm start -- --port 3100",
      url: APP,
      env: {
        STORYBLOCKS_API_ORIGIN: STAND_IN,
        STORYBLOCKS_PUBLIC_KEY: PUBLIC_KEY,
        STORYBLOCKS_PRIVATE_KEY: PRIVATE_KEY,
        SESSION_SECRET: "a-session-secret-used-only-in-tests",
        ACCESS_KEYS: `tester:${createHash("sha256").update(ACCESS_KEY).digest("hex")}`,
        // Each test poses as its own visitor through the address header Vercel sets.
        VERCEL: "1",
        // Empty values keep a developer's own .env.local out of the tests.
        UPSTASH_REDIS_REST_URL: "",
        KV_REST_API_URL: "",
      },
    },
  ],
});
