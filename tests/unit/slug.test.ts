import { describe, expect, it } from "vitest";
import { closestTitlesFirst, contentNumber, searchPhrases } from "@/server/storyblocks/slug";

describe("contentNumber", () => {
  it.each([
    ["london-skyline-at-night-354225492", 354225492],
    ["shallow-wave-timelapse-dpb2zsf", null],
    ["super-hero-logo-intro-se_jejpquka9wb4lp", null],
  ])("%s → %s", (slug, expected) => {
    expect(contentNumber(slug)).toBe(expected);
  });
});

describe("searchPhrases", () => {
  it.each([
    ["london-skyline-at-night-354225492", ["london skyline at night"]],
    // The rest of a code that contains dashes isn't part of the title.
    [
      "aerial-drone-view-over-garbages-along-an-asphalt-road-bd-bpezmwhjxvuckaa",
      ["aerial drone view over garbages along an asphalt road", "aerial drone view over garbages"],
    ],
    ["aerial-view-of-a-harbour-h5-p6bvx-mjasnon2m", ["aerial view of a harbour"]],
    ["super-hero-logo-intro-se_jejpquka9wb4lp", ["super hero logo intro"]],
    ["odessa-ukraine--march-parade-rt_oufef4jtyyar7u", ["odessa ukraine march parade"]],
  ])("%s", (slug, phrases) => {
    expect(searchPhrases(slug)).toEqual(phrases);
  });

  it("keeps the first search of a very long title to twelve words", () => {
    const slug =
      "360-vr-space-3017-virtual-reality-video-flying-through-star-fields-in-space-loop-designed-to-be-used-in-oculus-rift-samsung-gear-vr-and-other-virtual-reality-displays-bsv83ylvxiy68de2w";
    expect(searchPhrases(slug)).toEqual([
      "360 vr space 3017 virtual reality video flying through star fields in",
      "360 vr space 3017 virtual",
    ]);
  });

  it("has nothing to search for when a link holds only a code", () => {
    expect(searchPhrases("354225492")).toEqual([]);
  });
});

describe("closestTitlesFirst", () => {
  it("ranks by shared words and keeps the search's order between equals", () => {
    const titles = ["Night", "London bus", "London Skyline, at Night!", "London skyline at night"];
    const ranked = closestTitlesFirst(
      titles.map((title) => ({ title })),
      "london-skyline-at-night-354225492",
    );
    expect(ranked.map(({ title }) => title)).toEqual([
      "London Skyline, at Night!",
      "London skyline at night",
      "Night",
      "London bus",
    ]);
  });
});
