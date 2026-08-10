import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card, Text, Title } from "@tremor/react";
import { fetchAlbumDetail, type AlbumDetailData } from "../api";
import { LoadingList, parseISO, PlayHistoryChart, RankedRow, StatCard } from "./DetailPage";
import { countLabel } from "../lib/format";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });

export function AlbumDetail({ spotifyId }: { spotifyId: string }) {
  const navigate = useNavigate();
  const [detail, setDetail] = useState<AlbumDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"listens" | "plays">("listens");

  useEffect(() => {
    setDetail(null);
    setError(null);
    setMode("listens");
    fetchAlbumDetail(spotifyId)
      .then(setDetail)
      .catch((e) => setError(String(e)));
  }, [spotifyId]);

  const hasListens = !!detail && detail.album_listens > 0;
  // The chart takes SeriesPoint[]; map listen counts onto that shape.
  const chartSeries =
    !detail
      ? []
      : hasListens && mode === "listens"
        ? detail.listen_series.map((p) => ({ date: p.date, plays: p.listens }))
        : detail.series;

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
      <div className="flex gap-4 items-start">
        {detail?.image_url && (
          <img
            src={detail.image_url}
            alt={detail.name}
            className="h-24 w-24 rounded-md object-cover shrink-0"
          />
        )}
        {!detail && (
          <div className="h-24 w-24 shrink-0 animate-pulse rounded-md bg-gray-200 dark:bg-gray-700" />
        )}
        <div className="min-w-0">
          {detail ? (
            <>
              <h1 className="text-2xl font-semibold text-tremor-content-strong dark:text-dark-tremor-content-strong truncate">
                {detail.name}
              </h1>
              <Text className="truncate">
                by{" "}
                <Link
                  to={`/artist/${encodeURIComponent(detail.artist)}`}
                  className="hover:underline"
                >
                  {detail.artist}
                </Link>
              </Text>
              {detail.release_date && (
                <Text className="text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
                  {detail.release_date.slice(0, 4)}
                  {detail.total_tracks > 0 ? ` · ${detail.total_tracks} tracks` : ""}
                </Text>
              )}
              {detail.album_listens > 0 ? (
                <Text>
                  {countLabel(detail.album_listens, "full listen")}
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
              <div className="h-8 w-56 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
              <div className="h-4 w-36 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
              <div className="h-4 w-24 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
            </div>
          )}
        </div>
      </div>

      {/* Stats row — listen-based when the album has detected listens, with the
          track-play figure demoted to the sub-line; otherwise play-based. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label={hasListens ? "First full listen" : "First played"}
          loading={!detail}
          value={
            !detail
              ? ""
              : dateFmt.format(parseISO(detail.first_listen ?? detail.first_play.played_at))
          }
          sub={
            !detail
              ? ""
              : hasListens
                ? `first track play ${dateFmt.format(parseISO(detail.first_play.played_at))}`
                : detail.first_play.track
          }
        />
        <StatCard
          label={hasListens ? "Last full listen" : "Last played"}
          loading={!detail}
          value={
            !detail
              ? ""
              : dateFmt.format(parseISO(detail.last_listen ?? detail.last_play.played_at))
          }
          sub={
            !detail
              ? ""
              : hasListens
                ? `last track play ${dateFmt.format(parseISO(detail.last_play.played_at))}`
                : detail.last_play.track
          }
        />
        <StatCard
          label="Prime period"
          loading={!detail}
          value={
            !detail
              ? ""
              : monthFmt.format(
                  parseISO(detail.listen_prime?.bucket_start ?? detail.prime.bucket_start),
                )
          }
          sub={
            !detail
              ? ""
              : detail.listen_prime
                ? `${countLabel(detail.listen_prime.listens, "full listen")} · ${countLabel(detail.listen_prime.plays, "track play")}`
                : countLabel(detail.prime.plays, "play")
          }
        />
      </div>

      {/* Listening history — full listens by default, track plays on request.
          Both modes share an x-axis, so toggling only changes the y values. */}
      <Card>
        <div className="flex items-center justify-between gap-4">
          <Title>Listening history</Title>
          {hasListens && (
            <div className="flex shrink-0 gap-1">
              {(["listens", "plays"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  aria-pressed={mode === m}
                  className={
                    "rounded-tremor-small border px-2 py-0.5 text-xs transition-colors " +
                    (mode === m
                      ? "border-tremor-brand bg-tremor-brand-faint text-tremor-brand dark:border-dark-tremor-brand dark:bg-dark-tremor-brand-faint dark:text-dark-tremor-brand"
                      : "border-tremor-border text-tremor-content-subtle hover:text-tremor-content-strong dark:border-dark-tremor-border dark:text-dark-tremor-content-subtle dark:hover:text-dark-tremor-content-strong")
                  }
                >
                  {m === "listens" ? "Full listens" : "Track plays"}
                </button>
              ))}
            </div>
          )}
        </div>
        {!detail ? (
          <div className="mt-4 h-52 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
        ) : chartSeries.length > 0 ? (
          <div className="mt-4">
            <PlayHistoryChart
              series={chartSeries}
              bucket={detail.bucket}
              unit={mode === "listens" ? "full listen" : "play"}
            />
          </div>
        ) : (
          <Text className="mt-4">No play history available.</Text>
        )}
      </Card>

      {/* Track listing */}
      <Card>
        <Title>Tracks</Title>
        {!detail ? (
          <LoadingList rows={8} />
        ) : (
          <ol className="mt-3 space-y-1">
            {detail.tracks.map((t, i) => (
              <RankedRow
                key={t.spotify_id}
                rank={i + 1}
                name={t.name}
                plays={t.plays}
                href={`/track/${t.spotify_id}`}
              />
            ))}
          </ol>
        )}
      </Card>
    </main>
  );
}
