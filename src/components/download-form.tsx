import { ArrowDownToLine } from "lucide-react";
import { useRef, useState, type SubmitEvent } from "react";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { callApi, RequestError } from "@/lib/api";
import type { DownloadResponse, Video, VideoFormat } from "@/lib/contract";
import { formatResolution, formatSize, formatSpecs } from "@/lib/format";

/**
 * Each link requested can count against the account's download limit, so a repeat press reuses
 * the last one. Storyblocks' links have lasted 20 to 30 minutes; this stays well inside that.
 */
const LINK_REUSE_MS = 10 * 60 * 1000;

type State =
  | { status: "idle" }
  | { status: "preparing" }
  | { status: "failed"; message: string }
  | { status: "started"; url: string };

interface Props {
  video: Video;
  onSignedInChange: (signedIn: boolean) => void;
}

export function DownloadForm({ video, onSignedInChange }: Props) {
  const [selected, setSelected] = useState(() => {
    const largestMp4 = video.formats.findIndex(({ container }) => container === "MP4");
    return Math.max(0, largestMp4);
  });
  const [state, setState] = useState<State>({ status: "idle" });
  const [askForKey, setAskForKey] = useState(false);
  const links = useRef(new Map<number, { url: string; reusableUntil: number }>());
  const preparing = state.status === "preparing";
  const format = video.formats[selected]!;

  async function download(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preparing) return;
    const accessKey = new FormData(event.currentTarget).get("accessKey");

    setState({ status: "preparing" });
    try {
      if (askForKey) {
        await callApi("POST", "/api/session", { accessKey });
        onSignedInChange(true);
        setAskForKey(false);
      }
      const url = await getLink();
      setState({ status: "started", url });
      // The link tells the browser to save the file, so this page stays where it is.
      window.location.assign(url);
    } catch (error) {
      const { code, message } = error as RequestError;
      if (code === "sign_in_required") {
        onSignedInChange(false);
        setAskForKey(true);
        setState({ status: "idle" });
      } else {
        setState({ status: "failed", message });
      }
    }
  }

  async function getLink(): Promise<string> {
    const saved = links.current.get(selected);
    if (saved && saved.reusableUntil > Date.now()) return saved.url;

    const { container, resolution } = format;
    const body = { id: video.id, container, resolution, slug: video.slug };
    const { url } = await callApi<DownloadResponse>("POST", "/api/download", body);
    links.current.set(selected, { url, reusableUntil: Date.now() + LINK_REUSE_MS });
    return url;
  }

  return (
    <form onSubmit={download} className="mt-7">
      <fieldset disabled={preparing}>
        <legend className="pb-2 font-semibold">Resolution</legend>
        {video.formats.map((option, index) => (
          <FormatOption
            key={index}
            format={option}
            checked={index === selected}
            onSelect={() => {
              setSelected(index);
              setState({ status: "idle" });
            }}
          />
        ))}
      </fieldset>

      {askForKey && (
        <div className="mt-6">
          <label htmlFor="access-key" className="font-semibold">
            Access key
          </label>
          <input
            id="access-key"
            name="accessKey"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            aria-describedby="access-key-hint"
            className="mt-2 h-13 w-full rounded-xl border border-edge bg-field px-4 text-base"
          />
          <p id="access-key-hint" className="mt-2 text-sm text-muted">
            Downloads need a key from whoever runs this app.
          </p>
        </div>
      )}

      <Button
        type="submit"
        busy={preparing}
        icon={<ArrowDownToLine aria-hidden className="size-5" />}
        className="mt-6 w-full"
      >
        {preparing
          ? "Preparing download"
          : `${video.canDownloadOriginal ? "Download" : "Download preview"} ${formatResolution(format.resolution)} ${format.container}`}
      </Button>

      <div className="mt-4">
        {state.status === "failed" && <ErrorMessage>{state.message}</ErrorMessage>}
        <p role="status">
          {state.status === "started" && (
            <>
              Your download has started. If nothing happens,{" "}
              <a href={state.url} className="font-medium underline underline-offset-4">
                open the file directly
              </a>
              .
            </>
          )}
        </p>
      </div>
    </form>
  );
}

interface FormatOptionProps {
  format: VideoFormat;
  checked: boolean;
  onSelect: () => void;
}

function FormatOption({ format, checked, onSelect }: FormatOptionProps) {
  const specs = formatSpecs(format);
  return (
    <label className="flex min-h-15 cursor-pointer items-center gap-3.5 border-t border-line py-2.5 last:border-b">
      <input
        type="radio"
        name="format"
        checked={checked}
        onChange={onSelect}
        className="size-5 shrink-0 appearance-none rounded-full border border-edge checked:border-[6px] checked:border-ink"
      />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{formatResolution(format.resolution)}</span>{" "}
        {format.container}
        {specs && <span className="block text-sm text-muted tabular-nums">{specs}</span>}
      </span>
      {format.sizeBytes && (
        <span className="text-muted tabular-nums">{formatSize(format.sizeBytes)}</span>
      )}
    </label>
  );
}
