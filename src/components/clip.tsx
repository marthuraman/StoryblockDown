import { useState } from "react";
import { DownloadForm } from "@/components/download-form";
import type { Video } from "@/lib/contract";
import { formatDuration } from "@/lib/format";

const LAYOUT = "grid gap-7 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:gap-10";
/** Edge to edge on phones, where the picture needs the room. */
const FRAME = "-mx-5 overflow-hidden sm:mx-0 sm:rounded-xl";

interface Props {
  video: Video;
  onSignedInChange: (signedIn: boolean) => void;
}

export function Clip({ video, onSignedInChange }: Props) {
  const facts = [
    video.durationSeconds ? formatDuration(video.durationSeconds) : null,
    video.isEditorial ? "Editorial use only" : null,
  ].filter(Boolean);

  return (
    <article className={`${LAYOUT} animate-appear`}>
      <Preview video={video} />
      <div>
        <h2 className="line-clamp-4 text-2xl leading-tight font-semibold tracking-tight">
          {video.title}
        </h2>
        {facts.length > 0 && <p className="mt-2 text-muted tabular-nums">{facts.join(" · ")}</p>}
        <DownloadForm video={video} onSignedInChange={onSignedInChange} />
      </div>
    </article>
  );
}

function Preview({ video }: { video: Video }) {
  const [failed, setFailed] = useState(false);
  const playable = video.previewUrl !== null && !failed;
  const sized = video.formats.find(({ width, height }) => width && height);

  return (
    <div>
      <div className={`${FRAME} bg-black`}>
        <video
          src={video.previewUrl ?? undefined}
          poster={video.thumbnailUrl ?? undefined}
          controls={playable}
          playsInline
          preload="metadata"
          aria-label={`Preview of ${video.title}`}
          onError={() => setFailed(true)}
          style={{ aspectRatio: sized ? `${sized.width} / ${sized.height}` : "16 / 9" }}
          className="max-h-[70svh] w-full object-contain"
        />
      </div>
      <p className="mt-3 text-sm text-muted">
        {playable
          ? video.canDownloadOriginal
            ? "The preview may carry a watermark. The file you download doesn’t."
            : "The preview may carry a watermark. Without Storyblocks API keys, downloads are this preview file."
          : "There’s no preview to play for this clip. You can still download it."}
      </p>
    </div>
  );
}

export function ClipPlaceholder() {
  return (
    <div aria-hidden className={`${LAYOUT} animate-pulse`}>
      <div className={`${FRAME} aspect-video bg-line`} />
      <div className="space-y-4">
        <div className="h-7 w-4/5 rounded-md bg-line" />
        <div className="h-5 w-16 rounded-md bg-line" />
        <div className="mt-8 h-44 rounded-md bg-line" />
      </div>
    </div>
  );
}
