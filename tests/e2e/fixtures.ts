import { randomInt } from "node:crypto";
import { fileURLToPath } from "node:url";
import { test as base, expect, type Page } from "@playwright/test";

const media = (name: string) => fileURLToPath(new URL(`./media/${name}`, import.meta.url));

/** A page with its own rate-limit allowance and a stand-in for Storyblocks' CDN. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, runFixture) => {
    const violations: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("Content Security Policy")) violations.push(message.text());
    });
    page.on("pageerror", (error) => violations.push(String(error)));

    const ip = `198.18.${randomInt(256)}.${randomInt(256)}`;
    await page.route("/api/**", (route) =>
      route.continue({ headers: { ...route.request().headers(), "x-real-ip": ip } }),
    );
    await page.route("https://*.cloudfront.net/**", (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname.includes("/thumbnail/")) return route.fulfill({ path: media("thumbnail.jpg") });
      if (pathname.includes("/preview/")) return route.fulfill({ path: media("preview.webm") });
      return route.fulfill({
        contentType: "video/mp4",
        headers: { "content-disposition": "attachment" },
        body: `file for ${pathname}`,
      });
    });

    await runFixture(page);
    expect(violations).toEqual([]);
  },
});

export { expect };
