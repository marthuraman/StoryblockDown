/*
 * A clip's page link ends in a content number (newer clips) or a letter code:
 *
 *   london-skyline-at-night-354225492
 *   sacred-fire-at-traditional-hindu-wedding-in-jodhpur-gcc28qp
 *   portrait-of-a-cute-mongrel-dog-outdoors-b-jh3qvknju6mq3wm
 *
 * Codes can contain dashes, so where the title stops is a guess. That is good enough to search
 * with, because a clip is only accepted once its own identifiers match the link exactly.
 */

/** Words per search: specific first, then short enough that one odd word can't sink it. */
const SEARCH_LENGTHS = [12, 5];

export function contentNumber(slug: string): number | null {
  const digits = /(?:^|-)(\d{1,10})$/.exec(slug)?.[1];
  return digits ? Number(digits) : null;
}

export function searchPhrases(slug: string): string[] {
  const words = slug.split(/-+/).slice(0, -1);
  while (/^.{1,2}$|\d/.test(words.at(-1) ?? "")) words.pop();

  const phrases = SEARCH_LENGTHS.map((length) => words.slice(0, length).join(" "));
  return [...new Set(phrases)].filter(Boolean);
}

/** Equally close titles keep the order the search returned them in. */
export function closestTitlesFirst<T extends { title: string }>(items: T[], slug: string): T[] {
  const slugWords = new Set(wordsOf(slug));
  const closeness = ({ title }: T) => {
    const words = wordsOf(title);
    const shared = words.filter((word) => slugWords.has(word)).length;
    return shared / Math.max(words.length, slugWords.size);
  };
  return items
    .map((item) => ({ item, score: closeness(item) }))
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}
