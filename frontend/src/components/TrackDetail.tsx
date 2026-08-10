import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card, Text, Title } from "@tremor/react";
import { fetchTrackDetail, type TrackDetailData } from "../api";
import { parseISO, PlayHistoryChart, StatCard } from "./DetailPage";
import { countLabel, formatCount } from "../lib/format";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });

export function TrackDetail({ spotifyId }: { spotifyId: string }) {
  const navigate = useNavigate();
  const [detail, setDetail] = useState<TrackDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDetail(null);
    setError(null);
    fetchTrackDetail(spotifyId)
      .then(setDetail)
      .catch((e) => setError(String(e)));
  }, [spotifyId]);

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
        {detail?.album_image_url && (
          <img
            src={detail.album_image_url}
            alt={detail.album}
            className="h-20 w-20 rounded-md object-cover shrink-0"
          />
        )}
        {!detail && (
          <div className="h-20 w-20 shrink-0 animate-pulse rounded-md bg-gray-200 dark:bg-gray-700" />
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
              <Text className="truncate text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
                <Link
                  to={`/album/${detail.album_spotify_id}`}
                  className="hover:underline"
                >
                  {detail.album}
                </Link>
              </Text>
              {detail.album_total_listens > 0 ? (
                <Text>
                  On {formatCount(detail.album_listens)} of{" "}
                  {countLabel(detail.album_total_listens, "album listen")}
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

      {/* Stats row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="First played"
          loading={!detail}
          value={detail ? dateFmt.format(parseISO(detail.first_play)) : ""}
        />
        <StatCard
          label="Last played"
          loading={!detail}
          value={detail ? dateFmt.format(parseISO(detail.last_play)) : ""}
        />
        <StatCard
          label="Prime period"
          loading={!detail}
          value={detail ? monthFmt.format(parseISO(detail.prime.bucket_start)) : ""}
          sub={detail ? countLabel(detail.prime.plays, "play") : ""}
        />
      </div>

      {/* Play history chart */}
      <Card>
        <Title>Play history</Title>
        {!detail ? (
          <div className="mt-4 h-52 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
        ) : detail.series.length > 0 ? (
          <div className="mt-4">
            <PlayHistoryChart series={detail.series} bucket={detail.bucket} />
          </div>
        ) : (
          <Text className="mt-4">No play history available.</Text>
        )}
      </Card>
    </main>
  );
}
