import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, Text, Title } from "@tremor/react";
import type { DateRange } from "react-day-picker";
import { fetchFavorites, type FavoritesData } from "../api";
import { toYMD } from "../lib/format";
import { LoadingList } from "./DetailPage";

interface Props {
  range?: DateRange;
}

function RankTable({ children }: { children: React.ReactNode }) {
  return <ol className="mt-3 space-y-1">{children}</ol>;
}

function Row({
  rank, thumb, name, sub, meta, href,
}: {
  rank: number;
  thumb?: string | null;
  name: string;
  sub?: string;
  meta: string;
  href?: string;
}) {
  return (
    <li className="flex items-center gap-3 py-1.5">
      <span className="w-5 shrink-0 text-right tabular-nums text-sm text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
        {rank}
      </span>
      {thumb !== undefined && (
        thumb ? (
          <img src={thumb} alt="" className="h-9 w-9 shrink-0 rounded object-cover" />
        ) : (
          <div className="h-9 w-9 shrink-0 rounded bg-tremor-background-subtle dark:bg-dark-tremor-background-subtle" />
        )
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-tremor-content-strong dark:text-dark-tremor-content-strong">
          {href ? <Link to={href} className="hover:underline">{name}</Link> : name}
        </div>
        {sub && (
          <div className="truncate text-xs text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
            {sub}
          </div>
        )}
      </div>
      <span className="shrink-0 tabular-nums text-sm text-tremor-content dark:text-dark-tremor-content">
        {meta}
      </span>
    </li>
  );
}

export function Favorites({ range }: Props) {
  const [data, setData] = useState<FavoritesData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = range?.from ? toYMD(range.from) : undefined;
  const end   = range?.to   ? toYMD(range.to)   : undefined;

  useEffect(() => {
    setData(null);
    setError(null);
    fetchFavorites({ start, end, limit: 10 })
      .then(setData)
      .catch((e) => setError(String(e)));
  }, [start, end]);

  if (error) {
    return <Text className="text-red-500">{error}</Text>;
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {/* Top Artists */}
      <Card>
        <Title>Top artists</Title>
        {!data ? (
          <LoadingList rows={10} />
        ) : (
          <RankTable>
            {data.top_artists.map((a, i) => (
              <Row
                key={a.name}
                rank={i + 1}
                name={a.name}
                meta={`${a.plays.toLocaleString()} plays`}
                href={`/artist/${encodeURIComponent(a.name)}`}
              />
            ))}
          </RankTable>
        )}
      </Card>

      {/* Top Tracks */}
      <Card>
        <Title>Top tracks</Title>
        {!data ? (
          <LoadingList rows={10} />
        ) : (
          <RankTable>
            {data.top_tracks.map((t, i) => (
              <Row
                key={t.spotify_id}
                rank={i + 1}
                thumb={t.album_image_url}
                name={t.name}
                sub={t.artist}
                meta={`${t.plays.toLocaleString()} plays`}
                href={`/track/${t.spotify_id}`}
              />
            ))}
          </RankTable>
        )}
      </Card>

      {/* Top Albums */}
      <Card>
        <Title>Top albums</Title>
        <Text className="text-xs text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
          ranked by full-album listens
        </Text>
        {!data ? (
          <LoadingList rows={10} />
        ) : (
          <RankTable>
            {data.top_albums.map((a, i) => (
              <Row
                key={a.spotify_id}
                rank={i + 1}
                thumb={a.image_url}
                name={a.name}
                sub={a.artist}
                meta={`${a.listens.toLocaleString()} listens`}
                href={`/album/${a.spotify_id}`}
              />
            ))}
          </RankTable>
        )}
      </Card>
    </div>
  );
}
