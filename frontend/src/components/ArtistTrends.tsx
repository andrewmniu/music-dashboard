import { useEffect, useMemo, useRef, useState } from "react";
import { LineChart, Text, Title } from "@tremor/react";
import type { DateRange } from "react-day-picker";
import {
  fetchArtistTrends,
  fetchBounds,
  fetchTopArtists,
  searchArtists,
  type ArtistTrends as Trends,
  type Bucket,
} from "../api";
import { toYMD } from "../lib/format";
import { DateRangeFilter } from "./DateRangeFilter";

// The time window is an explicit [start, end] (ms). Ctrl/⌘+scroll zooms it
// smoothly, centered on the cursor so you can drill into any section. Presets
// are quick jumps that snap the window to a span ending today.
const DAY_MS = 86_400_000;
const PRESETS: { label: string; days: number | null }[] = [
  { label: "3M", days: 90 },
  { label: "1Y", days: 365 },
  { label: "5Y", days: 1825 },
  { label: "All", days: null }, // null = full data range
];
const MIN_SPAN_MS = 14 * DAY_MS; // don't zoom in tighter than two weeks
const ZOOM_RATE = 0.01; // window scale per unit of wheel delta (higher = faster)

interface Window {
  start: number;
  end: number;
}

/** A picked artist: in the chip row, optionally drawn on the chart. */
interface Pick {
  name: string;
  visible: boolean;
}

// Tremor chart colors, cycled across however many artists are selected.
const COLORS = [
  "blue",
  "emerald",
  "amber",
  "rose",
  "violet",
  "cyan",
  "fuchsia",
  "lime",
  "indigo",
  "orange",
  "teal",
  "pink",
];

// 500-shade hex per Tremor/Tailwind color, so the chip dots match the lines.
const COLOR_HEX: Record<string, string> = {
  blue: "#3b82f6",
  emerald: "#10b981",
  amber: "#f59e0b",
  rose: "#f43f5e",
  violet: "#8b5cf6",
  cyan: "#06b6d4",
  fuchsia: "#d946ef",
  lime: "#84cc16",
  indigo: "#6366f1",
  orange: "#f97316",
  teal: "#14b8a6",
  pink: "#ec4899",
};

const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

/** Granularity for a window span (days), mirroring the backend thresholds. */
function bucketFor(spanDays: number): Bucket {
  if (spanDays <= 45) return "day";
  if (spanDays <= 300) return "week";
  return "month";
}

/** Bucket-start "YYYY-MM-DD" -> ms (local midnight, no tz shift). */
function isoToMs(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** Bucket-start "YYYY-MM-DD" -> axis label, granularity-aware (no tz shift). */
function formatBucket(iso: string, bucket: Bucket): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return bucket === "month" ? monthFmt.format(date) : dayFmt.format(date);
}

export function ArtistTrends() {
  const todayMs = useMemo(() => Date.now(), []);
  const [dataMin, setDataMin] = useState(todayMs - 365 * 20 * DAY_MS);
  const [win, setWin] = useState<Window>({
    start: todayMs - 365 * DAY_MS,
    end: todayMs,
  });
  const [committedWin, setCommittedWin] = useState<Window>(win);

  // Earliest play, so zooming all the way out lands on the full range.
  useEffect(() => {
    fetchBounds()
      .then((b) => {
        const [y, m, d] = b.earliest.split("-").map(Number);
        setDataMin(new Date(y, m - 1, d).getTime());
      })
      .catch(() => {});
  }, []);

  // Debounce the window so continuous scrolling doesn't spam the API.
  useEffect(() => {
    const id = setTimeout(() => setCommittedWin(win), 150);
    return () => clearTimeout(id);
  }, [win]);

  const isAll =
    committedWin.start <= dataMin + DAY_MS && committedWin.end >= todayMs - DAY_MS;
  const { start: effStart, end: effEnd } = useMemo(
    () => ({
      start: isAll ? undefined : toYMD(new Date(committedWin.start)),
      end: toYMD(new Date(committedWin.end)),
    }),
    [committedWin, isAll],
  );

  // The picked artists; some may be toggled off (kept as a chip, no line).
  const [picks, setPicks] = useState<Pick[]>([]);
  const seeded = useRef(false);
  const [data, setData] = useState<Trends | null>(null);
  const [error, setError] = useState<string | null>(null);

  // On range change, keep the selected (visible) artists and replace the
  // unselected suggestions with this range's top artists (hidden by default;
  // shown on first load).
  useEffect(() => {
    let cancelled = false;
    const spanDays = (committedWin.end - committedWin.start) / DAY_MS;
    fetchTopArtists({ start: effStart, end: effEnd, limit: 5, bucket: bucketFor(spanDays) })
      .then((top) => {
        if (cancelled) return;
        // Flip the ref outside the updater so it stays pure (StrictMode-safe).
        const firstLoad = !seeded.current;
        seeded.current = true;
        setPicks((prev) => {
          const kept = prev.filter((p) => p.visible);
          const keptNames = new Set(kept.map((p) => p.name));
          const additions = top
            .filter((n) => !keptNames.has(n))
            .map((n) => ({ name: n, visible: firstLoad }));
          return [...kept, ...additions];
        });
      })
      .catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [effStart, effEnd]);

  // Load series for every picked artist (visible or not) so toggling is instant.
  // Keyed on the names + range, not visibility, to avoid needless refetches.
  const namesKey = picks.map((p) => p.name).join("\u0001");
  useEffect(() => {
    const names = namesKey ? namesKey.split("\u0001") : [];
    if (names.length === 0) {
      setData(null);
      return;
    }
    let cancelled = false;
    setError(null);
    const spanDays = (committedWin.end - committedWin.start) / DAY_MS;
    fetchArtistTrends({ start: effStart, end: effEnd, artists: names, bucket: bucketFor(spanDays) })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [namesKey, effStart, effEnd]);

  // Filter to the live zoom window for immediate viewport feedback on scroll;
  // committedWin data may cover a wider range while a new fetch is in flight.
  const chartData = useMemo(
    () =>
      data?.points
        .filter((p) => {
          const ms = isoToMs(String(p.date));
          return ms >= win.start && ms <= win.end;
        })
        .map((p) => ({
          ...p,
          date: formatBucket(String(p.date), data.bucket),
        })) ?? [],
    [data, win],
  );

  // Stable color per artist by position in the full pick list.
  const colorOf = (name: string) =>
    COLORS[picks.findIndex((p) => p.name === name) % COLORS.length];

  const visible = picks.filter((p) => p.visible);
  const categories = visible.map((p) => p.name);
  const colors = visible.map((p) => colorOf(p.name));

  function toggle(name: string) {
    setPicks((prev) =>
      prev.map((p) => (p.name === name ? { ...p, visible: !p.visible } : p)),
    );
  }
  function remove(name: string) {
    setPicks((prev) => prev.filter((p) => p.name !== name));
  }
  function add(name: string) {
    setPicks((prev) =>
      prev.some((p) => p.name === name)
        ? prev
        : [...prev, { name, visible: true }],
    );
  }

  // Snap to a preset span ending today ("All" = whole data range).
  function applyPreset(days: number | null) {
    setWin({ start: days === null ? dataMin : todayMs - days * DAY_MS, end: todayMs });
  }

  // Custom range from the date picker; clearing resets to the last year.
  function applyCustomRange(range: DateRange | undefined) {
    if (range?.from && range?.to) {
      setWin({ start: range.from.getTime(), end: range.to.getTime() });
    } else if (!range) {
      setWin({ start: todayMs - 365 * DAY_MS, end: todayMs });
    }
  }
  const pickerValue: DateRange = {
    from: new Date(committedWin.start),
    to: new Date(committedWin.end),
  };

  // Ctrl/⌘ + scroll zooms the window, centered on the date under the cursor, so
  // you can drill into a specific section. Scroll down widens, up narrows.
  const chartRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = chartRef.current;
    if (!el) return;
    function onWheel(e: WheelEvent) {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      // Anchor on the plot area (the cartesian grid), falling back to the box.
      const grid = el!.querySelector(".recharts-cartesian-grid")?.getBoundingClientRect();
      const rect = grid ?? el!.getBoundingClientRect();
      // Cursor position as a fraction of the plot width (center if unmeasurable).
      const f =
        rect.width > 0
          ? Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
          : 0.5;
      const factor = Math.exp(e.deltaY * ZOOM_RATE);
      setWin((prev) => {
        const anchor = prev.start + f * (prev.end - prev.start);
        let start = anchor - (anchor - prev.start) * factor;
        let end = anchor + (prev.end - anchor) * factor;
        // Clamp to the data range, then enforce a minimum span around the anchor.
        start = Math.max(dataMin, start);
        end = Math.min(todayMs, end);
        if (end - start < MIN_SPAN_MS) {
          const c = (start + end) / 2;
          start = Math.max(dataMin, c - MIN_SPAN_MS / 2);
          end = Math.min(todayMs, start + MIN_SPAN_MS);
        }
        return { start, end };
      });
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [dataMin, todayMs]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Title>Top artists over time</Title>
          <Text>
            Plays per {data?.bucket ?? "period"} — click a name to show or hide its
            line.
          </Text>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-tremor-small border border-tremor-border p-0.5 dark:border-dark-tremor-border">
            {PRESETS.map((p) => {
              const spanDays = (committedWin.end - committedWin.start) / DAY_MS;
              const endsToday = committedWin.end >= todayMs - DAY_MS;
              const active =
                p.days === null
                  ? isAll
                  : !isAll && endsToday && Math.abs(spanDays - p.days) < 1;
              return (
                <button
                  key={p.label}
                  onClick={() => applyPreset(p.days)}
                  className={
                    "rounded-[0.3rem] px-2.5 py-1 text-tremor-default " +
                    (active
                      ? "bg-tremor-brand text-tremor-brand-inverted"
                      : "text-tremor-content hover:text-tremor-content-strong dark:text-dark-tremor-content dark:hover:text-dark-tremor-content-strong")
                  }
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <DateRangeFilter
            value={pickerValue}
            onChange={applyCustomRange}
            earliest={new Date(dataMin)}
            latest={new Date(todayMs)}
          />
        </div>
      </div>

      <ArtistPicker
        selected={picks.map((p) => p.name)}
        onAdd={add}
        start={effStart}
        end={effEnd}
        bucket={bucketFor((committedWin.end - committedWin.start) / DAY_MS)}
      />

      {picks.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {picks.map((p) => (
            <span
              key={p.name}
              className={
                "inline-flex items-center gap-1.5 rounded-tremor-full border px-2.5 py-1 text-tremor-default " +
                (p.visible
                  ? "border-tremor-border bg-tremor-background text-tremor-content-strong dark:border-dark-tremor-border dark:bg-dark-tremor-background dark:text-dark-tremor-content-strong"
                  : "border-tremor-border bg-tremor-background text-tremor-content-subtle opacity-60 dark:border-dark-tremor-border dark:bg-dark-tremor-background dark:text-dark-tremor-content-subtle")
              }
            >
              <button
                onClick={() => toggle(p.name)}
                className="inline-flex items-center gap-1.5"
                title={p.visible ? "Click to hide line" : "Click to show line"}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full border"
                  style={{
                    backgroundColor: p.visible ? COLOR_HEX[colorOf(p.name)] : "transparent",
                    borderColor: COLOR_HEX[colorOf(p.name)],
                  }}
                />
                {p.name}
              </button>
              <button
                onClick={() => remove(p.name)}
                title="Remove artist"
                className="text-tremor-content-subtle hover:text-tremor-content-strong dark:text-dark-tremor-content-subtle dark:hover:text-dark-tremor-content-strong"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {error && <Text className="text-red-500">{error}</Text>}

      <div ref={chartRef}>
        {!data && !error && (picks.length > 0 || !seeded.current) ? (
          <div className="h-80 animate-pulse rounded-tremor-default bg-gray-200 dark:bg-gray-700" />
        ) : categories.length > 0 && data && data.points.length > 0 ? (
          <LineChart
            data={chartData}
            index="date"
            categories={categories}
            colors={colors}
            showLegend={false}
            showAnimation={false}
            curveType="monotone"
            connectNulls
            yAxisWidth={40}
            className="h-80"
            customTooltip={(props) => (
              <SortedTooltip {...props} colorOf={colorOf} />
            )}
          />
        ) : (
          <Text className="py-12 text-center text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
            {picks.length === 0
              ? "No artists selected — search above to add some."
              : "No lines shown — click an artist above to display it."}
          </Text>
        )}
      </div>

      <Text className="text-right text-tremor-label text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
        Tip: Ctrl/⌘ + scroll over the chart to zoom; it centers on the cursor.
      </Text>
    </div>
  );
}

/** Tooltip listing artists by descending plays at the hovered point. */
function SortedTooltip({
  active,
  payload,
  label,
  colorOf,
}: {
  active?: boolean;
  payload?: { dataKey?: string; name?: string; value?: number }[];
  label?: string;
  colorOf: (name: string) => string;
}) {
  if (!active || !payload?.length) return null;
  const rows = payload
    .filter((p) => p.value != null)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  return (
    <div className="rounded-tremor-default border border-tremor-border bg-tremor-background p-2 text-tremor-default shadow-tremor-dropdown dark:border-dark-tremor-border dark:bg-dark-tremor-background">
      <div className="mb-1 border-b border-tremor-border pb-1 font-medium text-tremor-content-strong dark:border-dark-tremor-border dark:text-dark-tremor-content-strong">
        {label}
      </div>
      <div className="space-y-0.5">
        {rows.map((r) => {
          const name = (r.dataKey ?? r.name) as string;
          return (
            <div key={name} className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: COLOR_HEX[colorOf(name)] }}
                />
                <span className="text-tremor-content dark:text-dark-tremor-content">
                  {name}
                </span>
              </div>
              <span className="tabular-nums font-medium text-tremor-content-strong dark:text-dark-tremor-content-strong">
                {r.value}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Search box with a results dropdown for adding artists to the chart. */
function ArtistPicker({
  selected,
  onAdd,
  start,
  end,
  bucket,
}: {
  selected: string[];
  onAdd: (name: string) => void;
  start?: string;
  end?: string;
  bucket?: Bucket;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // When open with no query, fetch top artists as suggestions.
  useEffect(() => {
    if (!open || q.trim()) return;
    let cancelled = false;
    fetchTopArtists({ start, end, limit: 20, bucket })
      .then((a) => !cancelled && setSuggestions(a))
      .catch(() => !cancelled && setSuggestions([]));
    return () => {
      cancelled = true;
    };
  }, [open, q, start, end, bucket]);

  // Debounced search when there's a query.
  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const id = setTimeout(() => {
      searchArtists(term)
        .then((a) => !cancelled && setResults(a))
        .catch(() => !cancelled && setResults([]));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [q]);

  // Close the dropdown on outside click.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const isSuggesting = !q.trim();
  const candidates = isSuggesting ? suggestions : results;
  const visible = candidates.filter((r) => !selected.includes(r));

  return (
    <div ref={boxRef} className="relative max-w-sm">
      <input
        type="text"
        value={q}
        placeholder="Search artists to add…"
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        className="w-full rounded-tremor-small border border-tremor-border bg-tremor-background px-3 py-2 text-tremor-default text-tremor-content-strong placeholder:text-tremor-content-subtle dark:border-dark-tremor-border dark:bg-dark-tremor-background dark:text-dark-tremor-content-strong dark:placeholder:text-dark-tremor-content-subtle"
      />
      {open && visible.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-tremor-small border border-tremor-border bg-tremor-background py-1 shadow-tremor-dropdown dark:border-dark-tremor-border dark:bg-dark-tremor-background">
          {isSuggesting && (
            <li className="px-3 py-1 text-tremor-label text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
              Top artists in range
            </li>
          )}
          {visible.map((name) => (
            <li key={name}>
              <button
                onClick={() => {
                  onAdd(name);
                  setQ("");
                  setResults([]);
                  setOpen(false);
                }}
                className="block w-full truncate px-3 py-1.5 text-left text-tremor-default text-tremor-content-strong hover:bg-tremor-background-muted dark:text-dark-tremor-content-strong dark:hover:bg-dark-tremor-background-muted"
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
