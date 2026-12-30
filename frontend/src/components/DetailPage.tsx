import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SeriesPoint } from "../api";
import { countLabel, formatCount, parseYMD } from "../lib/format";
import { detailDate } from "../lib/detailDate";
import { Artwork, type ArtworkKind } from "./Artwork";

const axisMonthFmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
const axisDayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
function formatAxisBucket(iso: string, bucket: string): string {
  const date = parseYMD(iso);
  return (bucket === "month" ? axisMonthFmt : axisDayFmt).format(date);
}

export function BackLink({ fallback }: { fallback: string }) {
  const navigate = useNavigate();

  if (!(window.history.state?.idx > 0)) {
    return <Link to={fallback} className="control">Browse {fallback.slice(1)}</Link>;
  }
  return <button type="button" onClick={() => navigate(-1)} className="control">← Back</button>;
}

export function DetailFrame({ children, fallback }: { children: ReactNode; fallback: string }) {
  return (
    <div className="min-w-0 space-y-5">
      <BackLink fallback={fallback} />
      {children}
    </div>
  );
}

export function DetailHero({
  kind,
  name,
  src,
  children,
  stats,
  pending,
}: {
  kind: ArtworkKind;
  name?: string;
  src?: string | null;
  children?: ReactNode;
  stats?: ReactNode;
  pending?: boolean;
}) {
  return (
    <header className="surface detail-hero" data-kind={kind}>
      {name === undefined ? (
        <div className="detail-hero-art skeleton animate-pulse" aria-hidden="true" />
      ) : (
        <Artwork kind={kind} src={src} name={name} className="detail-hero-art" loading="eager" />
      )}
      <div className="min-w-0">
        <p className="eyebrow mb-2">{kind}</p>
        {name === undefined ? (
          <>
            <h1 className="sr-only">Loading {kind}</h1>
            <p className="sr-only" role="status">Loading {kind} details</p>
            <div aria-hidden="true" className="space-y-3">
              <div className="skeleton h-8 w-48 max-w-full animate-pulse sm:h-12 sm:w-64" />
              <div className="skeleton h-4 w-36 max-w-full animate-pulse" />
            </div>
          </>
        ) : (
          <>
            <h1 className="page-title">{name}</h1>
            {children && <div className="quiet-text mt-3 space-y-1 text-sm sm:text-base">{children}</div>}
            {pending && <span className="sr-only" role="status">Refreshing {kind} details</span>}
          </>
        )}
        {stats}
      </div>
    </header>
  );
}

export function DetailError({
  text,
  retry,
  inline = false,
}: {
  text: string;
  retry: () => void;
  inline?: boolean;
}) {
  return (
    <div className="surface flex flex-wrap items-center justify-between gap-4 p-5" role="alert">
      <div className="min-w-0">
        {inline
          ? <p className="font-semibold">Couldn’t update data</p>
          : <h1 className="section-heading">Couldn’t load this page</h1>}
        <p className="quiet-text mt-1 break-words text-sm">{text}</p>
      </div>
      <button type="button" className="control" onClick={retry}>Retry</button>
    </div>
  );
}

export function DetailPanel({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="surface min-w-0 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="section-heading">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export const detailStatsClass = "grid grid-cols-1 gap-3 sm:grid-cols-3";

export function StatCard({
  label,
  value,
  sub,
  loading,
  compact = false,
}: {
  label: string;
  value: string;
  sub?: string;
  loading: boolean;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "album-hero-stat" : "surface min-w-0 p-4 sm:p-5"}>
      <dt className="eyebrow">{label}</dt>
      {loading ? (
        <dd aria-hidden="true" className="mt-2 space-y-2">
          <div className="skeleton h-6 w-28 max-w-full animate-pulse" />
          <div className="skeleton h-4 w-36 max-w-full animate-pulse" />
        </dd>
      ) : (
        <dd className="mt-1">
          <p className="text-lg font-semibold leading-snug tracking-tight">{value}</p>
          {sub && <p className="quiet-text mt-1 break-words text-sm">{sub}</p>}
        </dd>
      )}
    </div>
  );
}

export function LoadingList({ rows }: { rows: number }) {
  return (
    <div className="mt-4 space-y-3" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton h-8 animate-pulse" />
      ))}
    </div>
  );
}

export function RankedRow({
  rank,
  name,
  plays,
  unit = "play",
  secondary,
  href,
  kind,
  src,
}: {
  rank: number;
  name: string;
  plays: number;
  unit?: string;
  secondary?: string;
  href: string;
  kind: ArtworkKind;
  src?: string | null;
}) {
  return (
    <li className="border-b border-[var(--line)] last:border-0">
      <Link to={href} className="entity-link flex min-w-0 items-center gap-3 rounded py-2">
        <span className="quiet-text w-5 shrink-0 text-right text-xs tabular-nums">{rank}</span>
        <Artwork kind={kind} src={src} name={name} className="h-9 w-9 shrink-0" />
        <span className="min-w-0 flex-1 break-words text-sm font-semibold">{name}</span>
        <span className="quiet-text min-w-[3.25rem] text-right text-xs tabular-nums">
          {countLabel(plays, unit)}
          {secondary && <span className="block">{secondary}</span>}
        </span>
      </Link>
    </li>
  );
}

export function PlayHistoryChart({
  series,
  bucket,
  unit = "play",
}: {
  series: SeriesPoint[];
  bucket: string;
  unit?: string;
}) {
  if (!series.length) return <p className="quiet-text mt-4 text-sm">No listening history available.</p>;

  return (
    <div className="mt-4 min-w-0" aria-label={`History by ${bucket}, measured in ${unit}s`}>
      <ResponsiveContainer width="100%" height={232} minWidth={0}>
        <LineChart data={series} accessibilityLayer margin={{ left: 0, right: 12, top: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(date: string) => formatAxisBucket(date, bucket)}
            tick={{ fontSize: 11, fill: "var(--muted)" }}
            axisLine={false}
            tickLine={false}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis
            width={40}
            tick={{ fontSize: 11, fill: "var(--muted)" }}
            tickFormatter={formatCount}
            axisLine={false}
            tickLine={false}
            allowDecimals={false}
          />
          <Tooltip
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              return (
                <div className="surface px-3 py-2 text-sm shadow-sm">
                  <p className="font-semibold">{detailDate(String(label), bucket === "month" ? "month" : "day")}</p>
                  <p className="quiet-text">{countLabel(Number(payload[0]?.value ?? 0), unit)}</p>
                </div>
              );
            }}
          />
          <Line
            dataKey="plays"
            stroke="var(--accent)"
            strokeWidth={2.5}
            dot={series.length === 1}
            type="monotone"
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
