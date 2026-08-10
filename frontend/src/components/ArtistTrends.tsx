import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Text, Title } from "@tremor/react";
import {
  CartesianGrid,
  Line,
  LineChart as RLineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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
  { label: "6M", days: 183 },
  { label: "1Y", days: 365 },
  { label: "2Y", days: 730 },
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
  removing?: boolean;          // chip + line are both exiting (× button)
  lineState?: "entering" | "exiting"; // toggle fade animation phase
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
    start: todayMs - 183 * DAY_MS,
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
  // Annotated because spreading a Record<> into an object literal drops the
  // index signature, leaving TS with just `{ date: string }` — and the y-axis
  // pass below indexes these points by artist name.
  const chartData = useMemo<Record<string, string | number>[]>(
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

  // Fade lines in: when lineState="entering", a CSS @keyframes animation plays
  // immediately on mount (no prior paint needed). After 320ms we clear the state
  // so the normal opacity:1 rule takes over seamlessly.
  const enteringKey = picks.filter((p) => p.lineState === "entering").map((p) => p.name).join(",");
  useEffect(() => {
    if (!enteringKey) return;
    const id = setTimeout(() => {
      setPicks((prev) => prev.map((p) => p.lineState === "entering" ? { ...p, lineState: undefined } : p));
    }, 320);
    return () => clearTimeout(id);
  }, [enteringKey]);

  // Fade lines out: after 310ms (longer than the 300ms CSS transition), remove
  // the series from the DOM entirely.
  const exitingKey = picks.filter((p) => p.lineState === "exiting").map((p) => p.name).join(",");
  useEffect(() => {
    if (!exitingKey) return;
    const id = setTimeout(() => {
      setPicks((prev) => prev.map((p) => p.lineState === "exiting" ? { ...p, lineState: undefined } : p));
    }, 320);
    return () => clearTimeout(id);
  }, [exitingKey]);

  // Names fully visible (no animation in progress) — used to filter tooltip.
  const visibleNames = useMemo(
    () => new Set(picks.filter((p) => p.visible && !p.lineState && !p.removing).map((p) => p.name)),
    [picks],
  );

  // Y-axis upper bound: include entering artists (so axis starts stretching as
  // the line fades in) but exclude exiting/removing (axis starts compressing as
  // the line fades out). Add 10% headroom so the top tick sits above the lines.
  const yMax = useMemo(() => {
    const namesForAxis = new Set(
      picks
        .filter((p) => p.visible && p.lineState !== "exiting" && !p.removing)
        .map((p) => p.name),
    );
    let max = 0;
    for (const point of chartData) {
      for (const name of namesForAxis) {
        const v = Number(point[name] ?? 0);
        if (v > max) max = v;
      }
    }
    return max > 0 ? Math.ceil(max * 1.1) : "auto";
  }, [chartData, picks]);

  // Stable tick values computed from the target yMax so labels don't change
  // on every animation frame (which causes the spaz effect).
  const stableTicks = useMemo(() => {
    if (yMax === "auto" || typeof yMax !== "number" || yMax <= 0) return undefined;
    const roughStep = yMax / 4;
    const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
    const step = Math.ceil(roughStep / magnitude) * magnitude;
    const ticks: number[] = [];
    for (let t = 0; t <= yMax; t += step) ticks.push(Math.round(t));
    if (ticks[ticks.length - 1] < yMax) ticks.push(Math.round(yMax));
    return ticks;
  }, [yMax]);

  // Smoothly animate the Y-axis scale when yMax changes so existing lines
  // ease up/down instead of jumping instantly.
  // Tracks artists added from search whose data hasn't arrived yet. The <Line>
  // is not mounted until data is ready, so the fade-in plays on the real path.
  const awaitingDataRef = useRef<Set<string>>(new Set());

  const [displayYMax, setDisplayYMax] = useState<number | "auto">("auto");
  const displayYMaxRef = useRef<number | "auto">("auto");
  const yMaxAnimRef = useRef<number | null>(null);
  useEffect(() => {
    if (yMax === "auto") {
      if (yMaxAnimRef.current !== null) cancelAnimationFrame(yMaxAnimRef.current);
      displayYMaxRef.current = "auto";
      setDisplayYMax("auto");
      return;
    }
    const target = yMax as number;
    const from = typeof displayYMaxRef.current === "number" ? displayYMaxRef.current : target;
    if (yMaxAnimRef.current !== null) cancelAnimationFrame(yMaxAnimRef.current);
    const DURATION = 300;
    const t0 = performance.now();
    function tick(now: number) {
      const t = Math.min((now - t0) / DURATION, 1);
      const eased = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
      const cur = from + (target - from) * eased;
      displayYMaxRef.current = cur;
      setDisplayYMax(cur);
      if (t < 1) {
        yMaxAnimRef.current = requestAnimationFrame(tick);
      } else {
        yMaxAnimRef.current = null;
      }
    }
    yMaxAnimRef.current = requestAnimationFrame(tick);
    return () => {
      if (yMaxAnimRef.current !== null) cancelAnimationFrame(yMaxAnimRef.current);
    };
  }, [yMax]);

  function toggle(name: string) {
    setPicks((prev) => {
      const pick = prev.find((p) => p.name === name);
      if (!pick) return prev;
      if (pick.visible) {
        return prev.map((p) =>
          p.name !== name ? p : { ...p, visible: false, lineState: "exiting" as const },
        );
      } else {
        return prev.map((p) =>
          p.name !== name ? p : { ...p, visible: true, lineState: "entering" as const },
        );
      }
    });
  }
  function remove(name: string) {
    // Mark for exit animation; delete the pick after the transition completes.
    setPicks((prev) => prev.map((p) => (p.name === name ? { ...p, removing: true } : p)));
    setTimeout(() => {
      setPicks((prev) => prev.filter((p) => p.name !== name));
    }, 320);
  }
  function add(name: string) {
    // If data is already available for this artist (e.g. it was fetched as part
    // of the current seed), animate immediately. Otherwise, hold off mounting
    // the <Line> until the fetch returns so the fade plays on the real path.
    const hasData = data?.artists.includes(name) ?? false;
    setPicks((prev) => {
      if (prev.some((p) => p.name === name)) return prev;
      if (hasData) return [...prev, { name, visible: true, lineState: "entering" as const }];
      awaitingDataRef.current.add(name);
      return [...prev, { name, visible: true }];
    });
  }

  // When a new fetch completes, start the enter animation for any artists that
  // were added while their data was still in flight.
  useEffect(() => {
    if (!data || awaitingDataRef.current.size === 0) return;
    const ready = data.artists.filter((a) => awaitingDataRef.current.has(a));
    if (ready.length === 0) return;
    ready.forEach((a) => awaitingDataRef.current.delete(a));
    setPicks((prev) =>
      prev.map((p) =>
        ready.includes(p.name) && p.visible && !p.lineState && !p.removing
          ? { ...p, lineState: "entering" as const }
          : p,
      ),
    );
  }, [data]);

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
            <ChipItem
              key={p.name}
              pick={p}
              color={COLOR_HEX[colorOf(p.name)]}
              onToggle={() => toggle(p.name)}
              onRemove={() => remove(p.name)}
            />
          ))}
        </div>
      )}

      {error && <Text className="text-red-500">{error}</Text>}

      <div ref={chartRef}>
        {!data && !error && (picks.length > 0 || !seeded.current) ? (
          <div className="h-80 animate-pulse rounded-tremor-default bg-gray-200 dark:bg-gray-700" />
        ) : picks.length > 0 && data && data.points.length > 0 ? (
          <>
            <style>{
              `@keyframes al-fadein{from{opacity:0}to{opacity:1}}` +
              picks
                .map((p, i) =>
                  p.lineState === "entering"
                    ? `.artist-line-${i}{animation:al-fadein 300ms ease forwards}`
                    : `.artist-line-${i}{opacity:${p.visible && !p.lineState && !p.removing ? 1 : 0};transition:opacity 300ms ease}`
                )
                .join("")
            }</style>
            <ResponsiveContainer width="100%" height={320}>
              <RLineChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(107,114,128,0.2)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 12, fill: "#6b7280" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  width={40}
                  tick={{ fontSize: 12, fill: "#6b7280" }}
                  axisLine={false}
                  tickLine={false}
                  domain={[0, displayYMax]}
                  allowDataOverflow
                  ticks={
                    stableTicks && typeof displayYMax === "number"
                      ? stableTicks.filter((t) => t <= displayYMax + 0.5)
                      : stableTicks
                  }
                />
                <Tooltip
                  content={({ active, payload, label }) => (
                    <SortedTooltip
                      active={active}
                      payload={payload?.filter((p) => visibleNames.has(String(p.dataKey)))}
                      label={String(label ?? "")}
                      colorOf={colorOf}
                    />
                  )}
                />
                {picks
                  .filter(
                    (p) =>
                      (p.visible || p.lineState || p.removing) &&
                      !awaitingDataRef.current.has(p.name),
                  )
                  .map((p) => (
                    <Line
                      key={p.name}
                      dataKey={p.name}
                      stroke={COLOR_HEX[colorOf(p.name)]}
                      strokeWidth={2}
                      dot={false}
                      type="monotone"
                      connectNulls
                      isAnimationActive={false}
                      className={`artist-line-${picks.indexOf(p)}`}
                    />
                  ))}
              </RLineChart>
            </ResponsiveContainer>
          </>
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
  // Mirrors recharts' own tooltip payload, which is wider than it looks:
  // dataKey and name can be numbers, and value can be an array.
  payload?: Array<{
    dataKey?: string | number;
    name?: string | number;
    value?: string | number | Array<string | number>;
  }>;
  label?: string;
  colorOf: (name: string) => string;
}) {
  if (!active || !payload?.length) return null;
  const rows = payload
    .map((p) => ({
      name: String(p.dataKey ?? p.name ?? ""),
      value: Number(p.value),
    }))
    .filter((r) => r.name !== "" && Number.isFinite(r.value))
    .sort((a, b) => b.value - a.value);
  return (
    <div className="rounded-tremor-default border border-tremor-border bg-tremor-background p-2 text-tremor-default shadow-tremor-dropdown dark:border-dark-tremor-border dark:bg-dark-tremor-background">
      <div className="mb-1 border-b border-tremor-border pb-1 font-medium text-tremor-content-strong dark:border-dark-tremor-border dark:text-dark-tremor-content-strong">
        {label}
      </div>
      <div className="space-y-0.5">
        {rows.map((r) => (
          <div key={r.name} className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: COLOR_HEX[colorOf(r.name)] }}
              />
              <span className="text-tremor-content dark:text-dark-tremor-content">
                {r.name}
              </span>
            </div>
            <span className="tabular-nums font-medium text-tremor-content-strong dark:text-dark-tremor-content-strong">
              {r.value.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Animated chip for a picked artist. Fades + scales in on mount, out on remove. */
function ChipItem({
  pick,
  color,
  onToggle,
  onRemove,
}: {
  pick: Pick;
  color: string;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const shown = visible && !pick.removing;

  return (
    <span
      className={
        "inline-flex items-center gap-1.5 rounded-tremor-full border px-2.5 py-1 text-tremor-default " +
        "transition-all duration-150 ease-in-out " +
        (pick.visible && !pick.removing
          ? "border-tremor-border bg-tremor-background text-tremor-content-strong dark:border-dark-tremor-border dark:bg-dark-tremor-background dark:text-dark-tremor-content-strong"
          : "border-tremor-border bg-tremor-background text-tremor-content-subtle opacity-60 dark:border-dark-tremor-border dark:bg-dark-tremor-background dark:text-dark-tremor-content-subtle")
      }
      style={{
        opacity: shown ? (pick.visible ? 1 : 0.6) : 0,
        transform: shown ? "scale(1)" : "scale(0.8)",
      }}
    >
      <button
        onClick={onToggle}
        title={pick.visible ? "Click to hide line" : "Click to show line"}
        className="shrink-0"
      >
        <span
          className="block h-2 w-2 rounded-full border"
          style={{
            backgroundColor: pick.visible ? color : "transparent",
            borderColor: color,
          }}
        />
      </button>
      <Link
        to={`/artist/${encodeURIComponent(pick.name)}`}
        className="hover:underline"
      >
        {pick.name}
      </Link>
      <button
        onClick={onRemove}
        title="Remove artist"
        className="text-tremor-content-subtle hover:text-tremor-content-strong dark:text-dark-tremor-content-subtle dark:hover:text-dark-tremor-content-strong"
      >
        ×
      </button>
    </span>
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
