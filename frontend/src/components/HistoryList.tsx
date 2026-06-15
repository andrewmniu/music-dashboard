import { Link } from "react-router-dom";
import type { Play } from "../api";
import { formatAbsolute, formatPlayedAt } from "../lib/format";

interface Props {
  plays: Play[];
  artwork: Record<string, string | null>;
}

export function HistoryList({ plays, artwork }: Props) {
  return (
    <ul className="divide-y divide-tremor-border dark:divide-dark-tremor-border">
      {plays.map((p, i) => {
        const url = artwork[p.track.id];
        return (
          <li key={`${p.played_at}-${i}`} className="flex items-center gap-4 py-3">
            {url ? (
              <img
                src={url}
                alt=""
                loading="lazy"
                className="h-12 w-12 shrink-0 rounded-tremor-small bg-tremor-background-subtle object-cover dark:bg-dark-tremor-background-subtle"
              />
            ) : (
              <div className="h-12 w-12 shrink-0 rounded-tremor-small bg-tremor-background-subtle dark:bg-dark-tremor-background-subtle" />
            )}

            <div className="min-w-0 flex-1">
              <div className="truncate font-medium text-tremor-content-strong dark:text-dark-tremor-content-strong">
                <Link
                  to={`/track/${p.track.id}`}
                  className="hover:underline"
                >
                  {p.track.name ?? "—"}
                </Link>
              </div>
              <div className="truncate text-sm text-tremor-content dark:text-dark-tremor-content">
                {p.track.artist ? (
                  <Link
                    to={`/artist/${encodeURIComponent(p.track.artist)}`}
                    className="hover:text-tremor-content-strong hover:underline dark:hover:text-dark-tremor-content-strong"
                  >
                    {p.track.artist}
                  </Link>
                ) : "—"}
              </div>
            </div>

            <div className="hidden min-w-0 flex-1 truncate text-sm text-tremor-content-subtle dark:text-dark-tremor-content-subtle md:block">
              {p.track.album_id ? (
                <Link
                  to={`/album/${p.track.album_id}`}
                  className="hover:underline hover:text-tremor-content dark:hover:text-dark-tremor-content"
                >
                  {p.track.album ?? "—"}
                </Link>
              ) : (p.track.album ?? "—")}
            </div>

            <div
              className="shrink-0 whitespace-nowrap text-sm tabular-nums text-tremor-content-subtle dark:text-dark-tremor-content-subtle"
              title={formatAbsolute(p.played_at)}
            >
              {formatPlayedAt(p.played_at)}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
