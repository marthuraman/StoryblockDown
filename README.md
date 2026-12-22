# Storyblocks Video Downloader

A production-oriented Next.js app for finding a Storyblocks clip from its page link, previewing it, and requesting an authorized original file through Storyblocks' official API. With no Storyblocks API keys configured, it still works: lookup, preview, and watermarked-preview downloads run from the clip's public page.

## Important licensing and watermark notes

- The in-page preview is the preview stream returned by Storyblocks and may be watermarked.
- With API keys configured, original files are requested only from Storyblocks' official download endpoint. When the configured API account has download rights, Storyblocks returns a short-lived signed CDN link for the full-quality file rather than the preview.
- Without API keys ("page mode"), the server reads the clip's public page — the same HTML a browser is shown — for metadata and the preview stream, and **Download** serves that watermarked preview file. A licensed original can only ever come from the official API, so page mode never offers one.
- The app never bypasses sign-in or licensing, uses Puppeteer/Selenium, transcodes with FFmpeg, or invents/mocks download URLs.
- Every download goes through this app's access-key session, in both modes. API-mode download-endpoint calls can count against the Storyblocks account's download allowance, so the app requests a link only when the user clicks **Download**; a fresh link is reused briefly instead of spending another download.

## Features

- Paste and validate Storyblocks video page URLs, including numeric and letter-code slugs.
- Fetch title, duration, thumbnail, playable preview, editorial status, and available MP4/MOV formats.
- Resolution selector for 720p, 1080p, and 2160p/4K formats with file specs and sizes when Storyblocks provides them.
- Direct browser download from Storyblocks' signed CDN URL. Large files are not buffered through Vercel functions, avoiding serverless response-size limits.
- Mobile-first responsive UI with light/dark themes and no sideways scrolling.
- Server-side HMAC authentication to Storyblocks; private credentials never reach the browser.
- Strict pasted-URL validation. The pasted page URL is never fetched; only its validated slug is used for API lookup or page reading.
- Runs with zero configuration beyond the access keys: with no Storyblocks API keys set, lookup and preview read the clip's public page and Download offers its watermarked preview file.
- Same-origin API checks, security headers, CSP nonces, HttpOnly signed session cookies, and rate limiting.
- Optional Upstash Redis rate limiting shared across serverless instances, with an in-memory fallback.

## Requirements

- Node.js `^22.18.0 || ^24.0.0`
- npm
- A Storyblocks API account with video search/details/download access — only for original (unwatermarked) files; without it the app runs in page mode (see below)

## Local setup

Install dependencies:

```bash
npm ci
```

Copy the example environment file and fill in server-side values:

```bash
cp .env.example .env.local
```

Generate a session secret:

```bash
openssl rand -hex 32
```

Set it as `SESSION_SECRET` in `.env.local`.

Create one or more visitor access keys. The script prints the plaintext key once and the hashed `ACCESS_KEYS` entry to store in env vars:

```bash
npm run access-key -- alice
```

Example output shape:

```text
Access key for alice:
<plaintext shown once>

Add this entry to ACCESS_KEYS:
alice:<sha256-hex>
```

Put one or more comma-separated entries in `ACCESS_KEYS`. Give each plaintext key only to its named person. Replacing a person's hash ends their existing sessions; removing their entry also ends their sessions.

Optionally set Storyblocks API credentials in `.env.local` — leave both blank to run in page mode (see below), where lookup, preview, and watermarked-preview downloads work with no Storyblocks account at all:

```dotenv
STORYBLOCKS_PUBLIC_KEY=...
STORYBLOCKS_PRIVATE_KEY=...
STORYBLOCKS_PROJECT_ID=video-downloader
SESSION_SECRET=<64 hex chars from openssl rand -hex 32>
ACCESS_KEYS=alice:<sha256-hex>
```

Start development:

```bash
npm run dev
```

Open the local URL printed by Next.js. Metadata lookup and preview work from the clip's public page with no Storyblocks keys; adding both keys switches to API mode, where originals can be downloaded. Either way, downloads require `SESSION_SECRET` and `ACCESS_KEYS`, and the visitor must sign in with an access key when prompted.

## Environment variables

| Variable                                              |          Required | Purpose                                                                                                             |
| ----------------------------------------------------- | ----------------: | ------------------------------------------------------------------------------------------------------------------- |
| `STORYBLOCKS_PUBLIC_KEY`                              |     No (API mode) | Storyblocks public API key, sent as `APIKEY`. Leave both keys empty for page mode.                                  |
| `STORYBLOCKS_PRIVATE_KEY`                             |     No (API mode) | Server-only HMAC signing key. Leave both keys empty for page mode.                                                  |
| `STORYBLOCKS_PROJECT_ID`                              |                No | Storyblocks project ID. Defaults to `video-downloader`; letters, numbers, dashes, underscores only.                 |
| `SESSION_SECRET`                                      | Yes for downloads | Signs the app's 7-day access-key session cookie. Minimum 32 characters.                                             |
| `ACCESS_KEYS`                                         | Yes for downloads | Comma-separated `name:<sha256-hex-of-access-key>` entries created by `npm run access-key`.                          |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` |                No | Shared rate limiting through Upstash Redis.                                                                         |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN`               |                No | Alternative Vercel KV/Upstash REST variable names. Either complete pair works.                                      |
| `DEV_ALLOWED_ORIGINS`                                 |                No | Comma-separated extra hostnames for `next dev` origins, such as a phone-testing tunnel.                             |
| `STORYBLOCKS_API_ORIGIN`                              |        Tests only | Points the API client and page reader at a local stand-in. Only `127.0.0.1` is accepted; leave unset in production. |

Never commit real values. `.env.local` is ignored by Git; `.env.example` contains placeholders only.

## Running without the Storyblocks API

Set neither `STORYBLOCKS_PUBLIC_KEY` nor `STORYBLOCKS_PRIVATE_KEY` (setting only one is treated as a configuration error, not a mode) and the app runs in **page mode**:

- **Lookup** fetches `https://www.storyblocks.com/video/stock/<slug>` — only ever that path, on Storyblocks' own host, built from the already-validated slug — and reads the clip's title, duration, thumbnail, editorial flag, and preview stream from the page's share meta tags, JSON-LD, and the JSON state the player renders from.
- **Download** re-reads the page and serves its watermarked preview file straight from Storyblocks' CDN. Licensed originals require the API and are not offered in this mode; the UI says so.
- Everything else is unchanged: URL validation, access-key sessions, same-origin checks, and rate limits all still apply.

Trade-offs to know about: the preview file is watermarked (the original is not), file specs and format choices aren't published on the page so the resolution list is a single inferred MP4 entry, and the parser depends on Storyblocks' public page shape — if Storyblocks changes or blocks the page, lookups fail with `upstream_unavailable` until the app is updated or API keys are added. Setting both API keys switches back to API mode with no other changes.

## How clip lookup works

With API keys configured, Storyblocks' public video API does not provide a direct “lookup by page URL” endpoint. The server therefore:

1. Strictly validates that the pasted link is `storyblocks.com`/`www.storyblocks.com` with path `/video/stock/<slug>`.
2. Extracts only the lower-cased slug.
3. If the slug ends in a number, requests details for that number and accepts it only when the returned `content_id` matches or the returned `url_id` equals the full slug.
4. Otherwise, searches by title phrases derived from the slug and verifies candidate details by `url_id`/`content_id` before selecting a clip.
5. Returns only Storyblocks media-host URLs for thumbnails/previews and only formats actually present in the API response.

This avoids mistaking another clip that happens to share an ID or a similar title.

Without API keys the lookup is simpler: after the same strict link validation, the server reads that exact clip page (`/video/stock/<slug>` on `storyblocks.com`) and takes the clip the page describes — no search, no candidate matching — keeping only Storyblocks/CloudFront media URLs from it.

## Security model

- Storyblocks calls are signed server-side with HMAC-SHA256 over the request path.
- The `user_id` sent to Storyblocks is a truncated HMAC of the app username, not a name or email.
- In page mode the only upstream request is `GET /video/stock/<slug>` on Storyblocks' own HTTPS host (built from the validated slug); a redirect that leaves Storyblocks is refused, and every media URL taken from the page must be HTTPS on a Storyblocks/CloudFront host.
- API routes require same-origin browser requests and JSON content types, verify session cookies with timing-safe comparisons, and return uniform JSON errors without leaking credentials.
- Download links are returned only after the app session check and only when Storyblocks' download endpoint authorizes the request. A Storyblocks refusal is surfaced as `download_not_permitted`.
- Rate limits: lookup 20/minute per visitor on Vercel, download 10/minute per signed-in person, sign-in attempts 10/5 minutes per visitor. Off Vercel, visitor-IP based limiting falls back to a shared bucket unless you add trusted IP handling.
- The CSP allows media only from Storyblocks/CloudFront media hosts.

## Vercel deployment

1. Import this repository in Vercel. The included `vercel.json` selects the Next.js framework and `iad1` region.
2. Use Node.js 22 or 24 in the project/runtime settings if your Vercel project allows choosing it.
3. Add the environment variables in **Production** (and Preview only if you intentionally want previews to call Storyblocks):
   - `SESSION_SECRET`
   - `ACCESS_KEYS`
   - `STORYBLOCKS_PUBLIC_KEY` and `STORYBLOCKS_PRIVATE_KEY` — optional; add both to enable original-file downloads (API mode), or leave both unset to run in page mode
   - `STORYBLOCKS_PROJECT_ID` (optional)
4. Optionally connect Upstash Redis and add either `UPSTASH_REDIS_REST_*` or `KV_REST_API_*` variables for shared rate limits.
5. Deploy. After changing env vars or access keys, redeploy so functions pick up the new configuration.

Do not set `STORYBLOCKS_API_ORIGIN` in production.

Large 4K handling: the serverless function returns only a small JSON response containing Storyblocks' signed URL. The browser downloads the file directly from Storyblocks' CDN, so the 4.5 MB serverless response limit and function timeouts for file transfer do not apply to the video bytes. Route `maxDuration` values remain generous for slow upstream metadata/download-link calls.

## Scripts

| Command                       | Purpose                                                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                 | Start Next.js development server.                                                                                                |
| `npm run build`               | Production build.                                                                                                                |
| `npm run start`               | Start the production server from `.next`.                                                                                        |
| `npm run lint`                | Run ESLint.                                                                                                                      |
| `npm run typecheck`           | Generate Next route types and run TypeScript.                                                                                    |
| `npm test`                    | Run unit and integration tests.                                                                                                  |
| `npm run test:e2e`            | Run Playwright browser tests against the production build and a local Storyblocks stand-in. Run `npm run build` first if needed. |
| `npm run check`               | Lint, typecheck, unit/integration tests, production build, and Playwright tests.                                                 |
| `npm run access-key -- alice` | Create a visitor access key and print its hashed `ACCESS_KEYS` entry.                                                            |
| `npm run format`              | Format the repository with Prettier.                                                                                             |

For Playwright with an already-installed Chromium binary, set `CHROMIUM_PATH=/path/to/chromium` before `npm run test:e2e`. Otherwise Playwright uses its configured browser download.

## Testing

Automated tests cover:

- Real-shaped Storyblocks URL parsing and rejection of lookalike hosts, credentials-in-URL, ports, non-video pages, traversal, and metadata-service URLs.
- HMAC signing against an independently computed OpenSSL test vector.
- Slug/title matching, including numeric IDs that collide with another clip's API ID.
- Route-handler integration tests against a local Storyblocks stand-in that validates signatures, attribution parameters, response shapes, and errors.
- Page mode without API keys: reading clip pages (share tags, JSON-LD, embedded player state) from the same stand-in, page-only failures (missing page, unrecognizable page, no preview), the half-configured-keys error, and preview downloads behind the access-key session.
- Session forgery/expiry/revocation, access-key sign-in, same-origin checks, malformed bodies, upstream failures, and rate limits.
- Production-build browser flows for fetch, preview, format selection, access-key sign-in, direct download events, refused downloads, preview failure fallback, themes, and mobile overflow.

Run the full offline check with:

```bash
npm run check
```

### Optional live verification

The offline suite intentionally uses a local stand-in; it proves the documented protocol shape but cannot prove a particular Storyblocks account's entitlements. With real server-side keys in `.env.local` and network access to `api.storyblocks.com`, run:

```bash
STORYBLOCKS_LIVE_TEST=1 npm run test:live
```

That verifies lookup for a known real slug without requesting a file. To also verify that the account returns an original-file HTTPS link, run:

```bash
STORYBLOCKS_LIVE_TEST=1 STORYBLOCKS_LIVE_TEST_DOWNLOAD=1 npm run test:live
```

The download variant calls Storyblocks' download endpoint and may count against the account's download limit/test-key allowance. Use a test key first where possible, then confirm in a browser that the returned file is the expected full-quality Storyblocks file for your licensed account before announcing a production launch.

## Project structure

```text
src/app/                  App Router layout, page, global styles, metadata/icon, error/not-found pages
src/components/           Downloader UI, clip preview, download form, buttons, theme toggle
src/lib/                  Browser-safe contracts, URL parsing, formatting, theme helpers, media-host checks
src/server/               Server-only config, HTTP helpers, sessions, rate limiting, Storyblocks client
src/server/storyblocks/   Signed Storyblocks client, public-page reader, schemas, slug matching, lookup/download operations
scripts/                  Operator utilities (access-key generator)
tests/unit/               Focused unit tests
tests/integration/        Route-handler tests against a local Storyblocks stand-in
tests/live/               Opt-in tests against the real Storyblocks API
tests/e2e/                Playwright production-build browser tests
tests/support/            Stand-in API and shared fixtures
```

## Operational notes

- Storyblocks signed download links are short-lived. If one expires, choose the format again or press Download; the UI reuses a link only for a short window.
- If a clip has no downloadable formats in the API response, the app reports that clearly instead of showing a fake download button.
- Editorial clips are labelled in the UI; whether they may be used or downloaded depends on your Storyblocks license and the API response.
- If Storyblocks rejects the keys, check clock skew, keypair, endpoint permissions, and whether the key is a test key with download restrictions.
- If downloads return `downloads_not_configured`, set both `SESSION_SECRET` and valid `ACCESS_KEYS` entries, then redeploy/restart.
