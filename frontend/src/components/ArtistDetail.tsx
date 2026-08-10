import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, Text, Title } from "@tremor/react";
import { fetchArtistDetail, fetchArtistTrends, type ArtistDetailData, type ArtistTrends } from "../api";
import { LoadingList, parseISO, PlayHistoryChart, RankedRow, StatCard } from "./DetailPage";
import { countLabel } from "../lib/format";

const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
const dateFmt  = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export function ArtistDetail({ name }: { name: string }) {
  const navigate = useNavigate();
  const [detail, setDetail] = useState<ArtistDetailData | null>(null);
  const [series, setSeries] = useState<ArtistTrends | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDetail(null);
    setSeries(null);
    setError(null);
    Promise.all([
      fetchArtistDetail(name),
      fetchArtistTrends({ artists: [name] }),
    ])
      .then(([d, s]) => {
        setDetail(d);
        setSeries(s);
      })
      .catch((e) => setError(String(e)));
  }, [name]);

  if (error) {
    return (
      <main className="mx-auto max-w-4xl p-6">
        <button
          onClick={() => navigate(-1)}
          className="mb-4 text-sm text-tremor-content hover:text-tremor-content-strong dark:text-dark-tremor-content dark:hover:text-dark-tremor-content-strong"
        >
          ← Back
        </button>
        <Text className="text-red-500">{error}</Text>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl p-6 space-y-5">
      <button
        onClick={() => navigate(-1)}
        className="text-sm text-tremor-content hover:text-tremor-content-strong dark:text-dark-tremor-content dark:hover:text-dark-tremor-content-strong"
      >
        ← Back
      </button>

      {/* Header */}
      <div>
        {detail ? (
          <>
            <h1 className="text-2xl font-semibold text-tremor-content-strong dark:text-dark-tremor-content-strong">
              {detail.name}
            </h1>
            {detail.album_listens > 0 ? (
              <Text>
                {countLabel(detail.album_listens, "album listen")}
                <span className="text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
                  {" "}· {countLabel(detail.total_plays, "track play")}
                </span>
              </Text>
            ) : (
              <Text>{countLabel(detail.total_plays, "track play")}</Text>
            )}
          </>
        ) : (
          <div className="space-y-2">
            <div className="h-8 w-48 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-4 w-24 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
          </div>
        )}
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="First played"
          loading={!detail}
          value={detail ? dateFmt.format(parseISO(detail.first_play.played_at)) : ""}
          sub={detail ? `${detail.first_play.track}` : ""}
        />
        <StatCard
          label="Last played"
          loading={!detail}
          value={detail ? dateFmt.format(parseISO(detail.last_play.played_at)) : ""}
          sub={detail ? `${detail.last_play.track}` : ""}
        />
        <StatCard
          label="Prime period"
          loading={!detail}
          value={detail ? monthFmt.format(parseISO(detail.prime.bucket_start)) : ""}
          sub={detail ? `${detail.prime.plays.toLocaleString()} plays` : ""}
        />
      </div>

      {/* Trend chart */}
      <Card>
        <Title>Play history</Title>
        {!series && !error ? (
          <div className="mt-4 h-52 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
        ) : series ? (
          <div className="mt-4">
            <PlayHistoryChart
              series={series.points.map((p) => ({ date: String(p.date), plays: Number(p[name] ?? 0) }))}
              bucket={series.bucket}
            />
          </div>
        ) : null}
      </Card>

      {/* Top tracks + albums */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card>
          <Title>Top tracks</Title>
          {!detail ? (
            <LoadingList rows={6} />
          ) : (
            <ol className="mt-3 space-y-1">
              {detail.top_tracks.map((t, i) => (
                <RankedRow key={t.spotify_id} rank={i + 1} name={t.name} plays={t.plays} href={`/track/${t.spotify_id}`} />
              ))}
            </ol>
          )}
        </Card>
        <Card>
          <Title>Top albums</Title>
          <Text className="text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
            by full listens · track plays
          </Text>
          {!detail ? (
            <LoadingList rows={4} />
          ) : (
            <ol className="mt-3 space-y-1">
              {detail.top_albums.map((a, i) => (
                <RankedRow
                  key={a.spotify_id}
                  rank={i + 1}
                  name={a.name}
                  plays={a.listens}
                  secondary={countLabel(a.plays, "play")}
                  href={`/album/${a.spotify_id}`}
                />
              ))}
            </ol>
          )}
        </Card>
      </div>
    </main>
  );
}
