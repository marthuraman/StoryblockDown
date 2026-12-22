"use client";

import { useRef, useState, type SubmitEvent } from "react";
import { Button } from "@/components/button";
import { Clip, ClipPlaceholder } from "@/components/clip";
import { ErrorMessage } from "@/components/error-message";
import { ThemeToggle } from "@/components/theme-toggle";
import { callApi, RequestError } from "@/lib/api";
import type { Video, VideoResponse } from "@/lib/contract";
import { parseVideoUrl } from "@/lib/video-url";

type Lookup =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "failed"; message: string }
  | { status: "found"; video: Video };

export function Downloader({ initiallySignedIn }: { initiallySignedIn: boolean }) {
  const [signedIn, setSignedIn] = useState(initiallySignedIn);
  const [lookup, setLookup] = useState<Lookup>({ status: "idle" });
  const input = useRef<HTMLInputElement>(null);
  const loading = lookup.status === "loading";
  const failed = lookup.status === "failed";

  async function fetchVideo(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || !input.current) return;

    const url = input.current.value;
    const link = parseVideoUrl(url);
    if (!link.ok) {
      setLookup({ status: "failed", message: link.message });
      input.current.focus();
      return;
    }

    // Puts a phone's keyboard away, so the clip isn't hidden behind it.
    input.current.blur();
    setLookup({ status: "loading" });
    try {
      const { video } = await callApi<VideoResponse>("POST", "/api/video", { url });
      setLookup({ status: "found", video });
    } catch (error) {
      setLookup({ status: "failed", message: (error as RequestError).message });
    }
  }

  async function signOut() {
    await callApi("DELETE", "/api/session").then(
      () => setSignedIn(false),
      () => undefined,
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
      <header className="flex h-18 items-center justify-between">
        <p className="font-semibold">Storyblocks Video Downloader</p>
        <div className="-mr-3 flex items-center">
          {signedIn && (
            <button
              type="button"
              onClick={signOut}
              className="h-11 rounded-xl px-3 text-muted transition-colors hover:text-ink"
            >
              Sign out
            </button>
          )}
          <ThemeToggle />
        </div>
      </header>

      <main>
        <form onSubmit={fetchVideo} noValidate className="pt-8 pb-10 sm:pt-14 sm:pb-12">
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
            <label htmlFor="url">Paste a Storyblocks video link</label>
          </h1>
          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row">
            <input
              ref={input}
              id="url"
              name="url"
              type="text"
              inputMode="url"
              enterKeyHint="go"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              placeholder="storyblocks.com/video/stock/…"
              aria-invalid={failed}
              aria-describedby={failed ? "url-error" : undefined}
              onFocus={(event) => event.currentTarget.select()}
              onChange={() => failed && setLookup({ status: "idle" })}
              className="h-13 w-full min-w-0 rounded-xl border border-edge bg-field px-4 text-base placeholder:text-muted aria-invalid:border-danger sm:flex-1"
            />
            <Button type="submit" busy={loading}>
              {loading ? "Fetching video" : "Fetch video"}
            </Button>
          </div>
          {failed && (
            <div className="mt-4">
              <ErrorMessage id="url-error">{lookup.message}</ErrorMessage>
            </div>
          )}
        </form>

        <p role="status" className="sr-only">
          {loading && "Fetching video"}
          {lookup.status === "found" && `Found ${lookup.video.title}`}
        </p>
        {loading && <ClipPlaceholder />}
        {lookup.status === "found" && (
          <Clip key={lookup.video.id} video={lookup.video} onSignedInChange={setSignedIn} />
        )}
      </main>
    </div>
  );
}
