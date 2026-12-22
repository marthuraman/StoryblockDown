import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { ACCESS_KEY } from "../support/access-key.ts";
import { dog, pageUrl, refused, sharks, type LibraryClip } from "../support/library.ts";
import { expect, test } from "./fixtures.ts";

async function fetchVideo(page: Page, clip: LibraryClip) {
  await page.goto("/");
  await page.getByLabel("Paste a Storyblocks video link").fill(pageUrl(clip));
  await page.getByRole("button", { name: "Fetch video" }).click();
  await expect(page.getByRole("heading", { name: clip.title })).toBeVisible();
}

async function signIn(page: Page) {
  await page.getByLabel("Access key").fill(ACCESS_KEY);
  await page.getByLabel("Access key").press("Enter");
}

const downloadButton = (page: Page, format: string) =>
  page.getByRole("button", { name: `Download ${format}` });

/** Scoped, because Next.js keeps an empty alert of its own outside the page's content. */
const errorMessage = (page: Page) => page.getByRole("main").getByRole("alert");

test("fetches, previews and downloads a clip", async ({ page }) => {
  await fetchVideo(page, sharks);
  await expect(page.getByText("0:30")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(5);
  await expect(page.getByRole("radio", { name: /^4K MP4.*110 MB$/ })).toBeChecked();

  const preview = page.locator("video");
  await expect(preview).toHaveAttribute("poster", /thumbnail\/8180348\.jpg$/);
  await preview.evaluate((video: HTMLVideoElement) => {
    video.muted = true;
    return video.play();
  });
  await expect
    .poll(() => preview.evaluate((video: HTMLVideoElement) => video.currentTime))
    .toBeGreaterThan(0);

  await page.getByRole("radio", { name: /^1080p MP4/ }).check();
  await downloadButton(page, "1080p MP4").click();
  await expect(page.getByLabel("Access key")).toBeFocused();

  await page.getByLabel("Access key").fill("not the key");
  await downloadButton(page, "1080p MP4").click();
  await expect(errorMessage(page)).toContainText("access key isn’t valid");

  const downloading = page.waitForEvent("download");
  await signIn(page);
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("8180348_1080.mp4");
  expect(await readFile(await download.path(), "utf8")).toContain("/content/8180348_1080.mp4");

  await expect(page.getByText("Your download has started")).toBeVisible();
  await expect(page.getByLabel("Access key")).toBeHidden();
  await expect(page.getByRole("heading", { name: sharks.title })).toBeVisible();
});

test("reuses a fresh link instead of spending another download", async ({ page }) => {
  let requests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/download")) requests += 1;
  });
  await fetchVideo(page, sharks);
  await downloadButton(page, "4K MP4").click();
  const first = page.waitForEvent("download");
  await signIn(page);
  await first;
  expect(requests).toBe(2);

  const second = page.waitForEvent("download");
  await downloadButton(page, "4K MP4").click();
  await second;
  expect(requests).toBe(2);
});

test("asks for the key again after signing out", async ({ page }) => {
  await fetchVideo(page, sharks);
  await downloadButton(page, "4K MP4").click();
  await signIn(page);
  await expect(page.getByText("Your download has started")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeHidden();

  await fetchVideo(page, sharks);
  await downloadButton(page, "4K MP4").click();
  await expect(page.getByLabel("Access key")).toBeFocused();
});

test("explains a bad link on the spot", async ({ page }) => {
  let requests = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/")) requests += 1;
  });
  await page.goto("/");
  const input = page.getByLabel("Paste a Storyblocks video link");
  await input.fill("https://example.com/video/stock/clip-dpb2zsf");
  await input.press("Enter");
  await expect(errorMessage(page)).toContainText("isn’t a Storyblocks link");
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  expect(requests).toBe(0);

  await input.fill("https://www.storyblocks.com/video/stock/nothing-like-this-dpb2zsf");
  await expect(page.getByText("isn’t a Storyblocks link")).toBeHidden();
  await input.press("Enter");
  await expect(errorMessage(page)).toContainText("No matching clip");
});

test("explains a download Storyblocks refuses", async ({ page }) => {
  await fetchVideo(page, refused);
  await downloadButton(page, "4K MP4").click();
  await signIn(page);
  await expect(errorMessage(page)).toContainText("Storyblocks refused this download");
});

test("keeps the clip downloadable when its preview won't play", async ({ page }) => {
  await page.route("https://*.cloudfront.net/video/preview/**", (route) => route.abort());
  await fetchVideo(page, sharks);
  await expect(page.getByText("There’s no preview to play")).toBeVisible();
  await expect(downloadButton(page, "4K MP4")).toBeEnabled();
});

test("follows the device's theme until told otherwise", async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const toggle = page.getByRole("button", { name: "Switch between light and dark theme" });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const light = await background();

  await toggle.click();
  const dark = await background();
  expect(dark).not.toBe(light);
  await page.reload();
  expect(await background()).toBe(dark);

  // Back on the device's own setting, so the page follows it again.
  await toggle.click();
  expect(await background()).toBe(light);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await background()).toBe(dark);
});

test("never scrolls sideways", async ({ page }) => {
  await fetchVideo(page, dog);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `at ${width}px`).toBe(0);
  }
});
