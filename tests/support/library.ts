/** Clips served by the stand-in. Titles and links follow real Storyblocks ones. */

export interface LibraryClip {
  id: number;
  title: string;
  url_id: string;
  content_id: number;
  duration: number;
  durationMs: number;
  is_editorial: boolean;
  formats: Partial<Record<"MP4" | "MOV", Format[]>>;
  /** The account isn't allowed to download this one. */
  refused?: boolean;
}

interface Format {
  resolution: 720 | 1080 | 2160;
  width: number;
  height: number;
  file_size_bytes: number;
  video_codec: string;
}

const landscape: LibraryClip["formats"] = {
  MOV: [
    {
      resolution: 2160,
      width: 3840,
      height: 2160,
      file_size_bytes: 2856262447,
      video_codec: "mjpeg",
    },
    {
      resolution: 1080,
      width: 1920,
      height: 1080,
      file_size_bytes: 429421602,
      video_codec: "mjpeg",
    },
  ],
  MP4: [
    {
      resolution: 2160,
      width: 3840,
      height: 2160,
      file_size_bytes: 109860263,
      video_codec: "h264",
    },
    { resolution: 720, width: 1280, height: 720, file_size_bytes: 15780445, video_codec: "h264" },
    { resolution: 1080, width: 1920, height: 1080, file_size_bytes: 31604379, video_codec: "h264" },
  ],
};

const portrait: LibraryClip["formats"] = {
  MP4: [
    { resolution: 1080, width: 1080, height: 1920, file_size_bytes: 24500000, video_codec: "h264" },
  ],
};

function clip(details: Partial<LibraryClip> & Pick<LibraryClip, "id" | "title" | "url_id">) {
  return {
    content_id: 70_000_000 + details.id,
    duration: 30,
    durationMs: 30_030,
    is_editorial: false,
    formats: landscape,
    ...details,
  };
}

/** A letter-code link. */
export const sharks = clip({
  id: 8180348,
  title: "School Of Fish. Sharks swim in a circle.",
  url_id: "school-of-fish-sharks-swim-in-a-circle-smleuo42x",
});

/** A numbered link whose number is also the clip's API id. */
export const moon = clip({
  id: 347403518,
  title: "Full moon moving between clouds timelapse",
  url_id: "full-moon-moving-between-clouds-timelapse-347403518",
  content_id: 347403518,
});

/** A numbered link whose number belongs to a different clip's API id. */
export const london = clip({
  id: 9400121,
  title: "London skyline at night",
  url_id: "london-skyline-at-night-354225492",
  content_id: 354225492,
});
export const notLondon = clip({
  id: 354225492,
  title: "Potter shaping a clay bowl",
  url_id: "potter-shaping-a-clay-bowl-dpb2zsf",
});

/** A letter code that contains a dash, on a clip that shares its title with many others. */
export const dog = clip({
  id: 5200999,
  title: "Portrait of a cute mongrel dog outdoors",
  url_id: "portrait-of-a-cute-mongrel-dog-outdoors-b-jh3qvknju6mq3wm",
});
const dogLookalikes = Array.from({ length: 120 }, (_, index) =>
  clip({
    id: 5200000 + index,
    title: dog.title,
    url_id: `portrait-of-a-cute-mongrel-dog-outdoors-lookalike${index}`,
  }),
);

export const vertical = clip({
  id: 6100200,
  title: "Seagulls interacting on a pier",
  url_id: "seagulls-interacting-on-a-pier-353186512",
  content_id: 353186512,
  is_editorial: true,
  formats: portrait,
});

export const refused = clip({
  id: 6100300,
  title: "Saudi Arabia flag and Oman",
  url_id: "saudi-arabia-flag-and-oman-352584910",
  content_id: 352584910,
  refused: true,
});

export const template = clip({
  id: 6100400,
  title: "Super hero logo intro",
  url_id: "super-hero-logo-intro-se_jejpquka9wb4lp",
  formats: {},
});

export const library: LibraryClip[] = [
  ...dogLookalikes,
  dog,
  notLondon,
  sharks,
  moon,
  london,
  vertical,
  refused,
  template,
];

export function pageUrl(clip: LibraryClip): string {
  return `https://www.storyblocks.com/video/stock/${clip.url_id}`;
}
