/**
 * Shared sub-components for artist / track / album detail pages.
 */
import { Link } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Text } from "@tremor/react";
import type { SeriesPoint } from "../api";
import { countLabel, formatCount } from "../lib/format";

// ── date formatters ──────────────────────────────────────────────────────────

const axisMonthFmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
const axisDayFmt  = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

export function parseISO(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function formatAxisBucket(iso: string, bucket: string): string {
  const d = parseISO(iso);
  return bucket === "month" ? axisMonthFmt.format(d) : axisDayFmt.format(d);
}

// ── StatCard ─────────────────────────────────────────────────────────────────

export function StatCard({
  label,
  value,
  sub,
  loading,
}: {
  label: string;
  value: string;
  sub?: string;
  loading: boolean;
}) {
  return (
    <div className="rounded-tremor-default border border-tremor-border bg-tremor-background p-4 dark:border-dark-tremor-border dark:bg-dark-tremor-background">
      <Text className="text-tremor-content dark:text-dark-tremor-content">{label}</Text>
      {loading ? (
        <div className="mt-1 space-y-1">
          <div className="h-5 w-32 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
          {sub !== undefined && (
            <div className="h-4 w-40 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
          )}
        </div>
      ) : (
        <>
          <p className="mt-1 font-semibold text-tremor-content-strong dark:text-dark-tremor-content-strong">
            {value}
          </p>
          {sub !== undefined && (
            <Text className="mt-0.5 truncate text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
              {sub}
            </Text>
          )}
        </>
      )}
    </div>
  );
}

// ── LoadingList ───────────────────────────────────────────────────────────────

export function LoadingList({ rows }: { rows: number }) {
  return (
    <div className="mt-3 space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-4 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
      ))}
    </div>
  );
}

// ── RankedRow ─────────────────────────────────────────────────────────────────

export function RankedRow({
  rank,
  name,
  plays,
  secondary,
  href,
}: {
  rank: number;
  name: string;
  plays: number;
  /** Optional smaller count shown after the primary one (e.g. track plays). */
  secondary?: string;
  href?: string;
}) {
  return (
    <li className="flex items-center gap-2 py-1">
      <span className="w-5 shrink-0 text-right tabular-nums text-sm text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
        {rank}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm text-tremor-content-strong dark:text-dark-tremor-content-strong">
        {href ? (
          <Link to={href} className="hover:underline">{name}</Link>
        ) : name}
      </span>
      <span className="shrink-0 tabular-nums text-sm text-tremor-content dark:text-dark-tremor-content">
        {formatCount(plays)}
      </span>
      {secondary !== undefined && (
        <span className="w-20 shrink-0 text-right tabular-nums text-xs text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
          {secondary}
        </span>
      )}
    </li>
  );
}

// ── PlayHistoryChart ──────────────────────────────────────────────────────────

export function PlayHistoryChart({
  series,
  bucket,
  unit = "play",
}: {
  series: SeriesPoint[];
  bucket: string;
  /** Singular noun for the tooltip count, e.g. "play" or "full listen". */
  unit?: string;
}) {
  if (series.length === 0) return null;

  const data = series.map((p) => ({
    label: formatAxisBucket(p.date, bucket),
    plays: p.plays,
  }));

  return (
    <ResponsiveContainer width="100%" height={208}>
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(107,114,128,0.2)" vertical={false} />
        <XAxis
          dataKey="label"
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
                <div className="font-medium text-tremor-content-strong dark:text-dark-tremor-content-strong">
                  {label}
                </div>
                <div className="text-tremor-content dark:text-dark-tremor-content">
                  {countLabel(Number(payload[0]?.value ?? 0), unit)}
                </div>
              </div>
            );
          }}
        />
        <Line
          dataKey="plays"
          stroke="#3b82f6"
          strokeWidth={2}
          dot={false}
          type="monotone"
          connectNulls
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
