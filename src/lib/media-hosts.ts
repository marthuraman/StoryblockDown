/**
 * Domains Storyblocks serves thumbnails and previews from. Its files sit on several
 * CloudFront distributions that can change without notice, hence the whole domain.
 */
const MEDIA_DOMAINS = ["cloudfront.net", "storyblocks.com"];

/** The same hosts in Content-Security-Policy syntax. */
export const MEDIA_CSP_SOURCES = MEDIA_DOMAINS.map((domain) => `https://*.${domain}`).join(" ");

export function isMediaUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname } = new URL(value);
  return protocol === "https:" && MEDIA_DOMAINS.some((domain) => hostname.endsWith(`.${domain}`));
}
