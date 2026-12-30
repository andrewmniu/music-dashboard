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
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-[var(--line)] px-1 py-3 last:border-0 md:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_minmax(7.5rem,auto)] md:gap-x-4">
      <Artwork kind="track" name={track.name ?? "Track"} src={src} className="h-11 w-11 shrink-0" />
      <div className="min-w-0">
        <Link
          to={`/track/${encodeURIComponent(track.id)}`}
          className="entity-link block truncate text-sm font-semibold"
          title={track.name ?? undefined}
        >
          {track.name ?? "Unknown track"}
        </Link>
        {track.artist ? (
          <Link
            to={`/artist/${encodeURIComponent(track.artist)}`}
            className="entity-link quiet-text block truncate text-xs"
            title={track.artist}
          >
            {track.artist}
          </Link>
        ) : <p className="quiet-text text-xs">Unknown artist</p>}
        {track.album_id && track.album && (
          <Link
            to={`/album/${encodeURIComponent(track.album_id)}`}
            className="entity-link quiet-text block truncate text-xs md:hidden"
            title={track.album}
          >
            {track.album}
          </Link>
        )}
      </div>

      <div className="quiet-text hidden min-w-0 truncate text-sm md:block">
        {track.album_id ? (
          <Link
            to={`/album/${encodeURIComponent(track.album_id)}`}
            className="entity-link"
            title={track.album ?? undefined}
          >
            {track.album ?? "Unknown album"}
          </Link>
        ) : track.album ?? "—"}
      </div>

      <time
        dateTime={played_at}
        title={formatAbsolute(played_at)}
        className="quiet-text max-w-[6rem] text-right text-xs tabular-nums md:max-w-none md:text-sm"
      >
        {formatPlayedAt(played_at)}
      </time>
    </li>
  );
}

export function HistoryList({ plays, artwork }: Props) {
  return (
    <ul aria-label="Listening history">
      {plays.map((play) => (
        <HistoryRow key={play.played_at} play={play} src={artwork[play.track.id]} />
      ))}
    </ul>
  );
}
