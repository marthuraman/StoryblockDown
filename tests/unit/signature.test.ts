import { expect, it } from "vitest";
import { signature } from "@/server/storyblocks/client";

it("signs a request the way Storyblocks documents it", () => {
  // Computed separately:
  // printf /api/v2/videos/stock-item/details/8180348 | openssl dgst -sha256 -hmac test_private_key1766400000
  expect(
    signature("/api/v2/videos/stock-item/details/8180348", 1766400000, "test_private_key"),
  ).toBe("baf5274b05c7542ecba595ffa22ea7a53fafa6213c5c693b47afec536513b34b");
});
