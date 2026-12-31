import { Link } from "react-router-dom";
import type { Play } from "../api";
import { formatAbsolute, formatPlayedAt } from "../lib/format";
import { Artwork } from "./Artwork";

interface Props {
  plays: Play[];
  artwork: Record<string, string | null>;
}

function HistoryRow({ play, src }: { play: Play; src?: string | null }) {
  const { track, played_at } = play;
  const album = track.album ?? "Unknown album";
  return (
    <li className="flex min-w-0 gap-3 border-t border-[var(--line)] py-3 sm:gap-4 sm:py-4">
      <Artwork
        kind="track"
        name={track.name ?? "Track"}
        src={src}
        className="size-24 sm:size-28 lg:size-32"
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <Link
          to={`/track/${encodeURIComponent(track.id)}`}
          className="entity-link line-clamp-2 break-words text-base font-bold leading-5 tracking-tight lg:text-lg lg:leading-6"
          title={track.name ?? undefined}
        >
          {track.name ?? "Unknown track"}
        </Link>
        {track.artist ? (
          <Link
            to={`/artist/${encodeURIComponent(track.artist)}`}
            className="entity-link truncate text-sm font-medium lg:text-base"
            title={track.artist}
          >
            {track.artist}
          </Link>
        ) : <p className="quiet-text text-sm">Unknown artist</p>}
        {track.album_id ? (
          <Link
            to={`/album/${encodeURIComponent(track.album_id)}`}
            className="entity-link quiet-text truncate text-sm"
            title={album}
          >
            {album}
          </Link>
        ) : <p className="quiet-text truncate text-sm" title={album}>{album}</p>}
        <time
          dateTime={played_at}
          title={formatAbsolute(played_at)}
          className="quiet-text mt-auto pt-1 text-xs tabular-nums"
        >
          {formatPlayedAt(played_at)}
        </time>
      </div>
    </li>
  );
}

export function HistoryList({ plays, artwork }: Props) {
  return (
    <ul aria-label="Listening history" className="grid gap-x-8 md:grid-cols-2 lg:gap-x-10">
      {plays.map((play) => (
        <HistoryRow key={play.played_at} play={play} src={artwork[play.track.id]} />
      ))}
    </ul>
  );
}
