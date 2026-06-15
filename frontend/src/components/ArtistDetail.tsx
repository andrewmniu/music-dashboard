import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, Text, Title } from "@tremor/react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchArtistDetail, fetchArtistTrends, type ArtistDetailData, type ArtistTrends } from "../api";

const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const axisMonthFmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
const axisDayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

function parseISO(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatAxisBucket(iso: string, bucket: string): string {
  const d = parseISO(iso);
  return bucket === "month" ? axisMonthFmt.format(d) : axisDayFmt.format(d);
}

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
            <Text>{detail.total_plays.toLocaleString()} plays all time</Text>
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
        ) : series && series.points.length > 0 ? (
          <div className="mt-4">
            <ResponsiveContainer width="100%" height={208}>
              <LineChart data={series.points.map((p) => ({ ...p, _label: formatAxisBucket(String(p.date), series.bucket) }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(107,114,128,0.2)" vertical={false} />
                <XAxis
                  dataKey="_label"
                  tick={{ fontSize: 11, fill: "#6b7280" }}
                  axisLine={false}
                  tickLine={false}
                  interval="preserveStartEnd"
                />
                <YAxis
                  width={36}
                  tick={{ fontSize: 11, fill: "#6b7280" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    return (
                      <div className="rounded-tremor-default border border-tremor-border bg-tremor-background p-2 text-tremor-default shadow-tremor-dropdown dark:border-dark-tremor-border dark:bg-dark-tremor-background">
                        <div className="font-medium text-tremor-content-strong dark:text-dark-tremor-content-strong">{label}</div>
                        <div className="text-tremor-content dark:text-dark-tremor-content">
                          {(payload[0]?.value ?? 0).toLocaleString()} plays
                        </div>
                      </div>
                    );
                  }}
                />
                <Line
                  dataKey={name}
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={false}
                  type="monotone"
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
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
                <TrackRow key={t.name} rank={i + 1} name={t.name} plays={t.plays} />
              ))}
            </ol>
          )}
        </Card>
        <Card>
          <Title>Top albums</Title>
          {!detail ? (
            <LoadingList rows={4} />
          ) : (
            <ol className="mt-3 space-y-1">
              {detail.top_albums.map((a, i) => (
                <TrackRow key={a.name} rank={i + 1} name={a.name} plays={a.plays} />
              ))}
            </ol>
          )}
        </Card>
      </div>
    </main>
  );
}

function StatCard({
  label,
  value,
  sub,
  loading,
}: {
  label: string;
  value: string;
  sub: string;
  loading: boolean;
}) {
  return (
    <Card>
      <Text className="text-tremor-content dark:text-dark-tremor-content">{label}</Text>
      {loading ? (
        <div className="mt-1 space-y-1">
          <div className="h-5 w-32 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
          <div className="h-4 w-40 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
        </div>
      ) : (
        <>
          <p className="mt-1 font-semibold text-tremor-content-strong dark:text-dark-tremor-content-strong">
            {value}
          </p>
          <Text className="mt-0.5 truncate text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
            {sub}
          </Text>
        </>
      )}
    </Card>
  );
}

function TrackRow({ rank, name, plays }: { rank: number; name: string; plays: number }) {
  return (
    <li className="flex items-center gap-2 py-1">
      <span className="w-5 shrink-0 text-right tabular-nums text-tremor-content-subtle dark:text-dark-tremor-content-subtle text-sm">
        {rank}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm text-tremor-content-strong dark:text-dark-tremor-content-strong">
        {name}
      </span>
      <span className="shrink-0 tabular-nums text-sm text-tremor-content dark:text-dark-tremor-content">
        {plays.toLocaleString()}
      </span>
    </li>
  );
}

function LoadingList({ rows }: { rows: number }) {
  return (
    <div className="mt-3 space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-4 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
      ))}
    </div>
  );
}
