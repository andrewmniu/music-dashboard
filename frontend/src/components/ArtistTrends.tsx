import { useEffect, useMemo, useRef, useState } from "react";
import { LineChart, Text, Title } from "@tremor/react";
import {
  fetchArtistTrends,
  fetchTopArtists,
  searchArtists,
  type ArtistTrends as Trends,
  type Bucket,
} from "../api";
import { toYMD } from "../lib/format";

// Quick zoom presets for the time axis (instead of hand-picking dates).
const RANGES = ["3M", "1Y", "5Y", "All"] as const;
type RangeKey = (typeof RANGES)[number];

/** A picked artist: in the chip row, optionally drawn on the chart. */
interface Pick {
  name: string;
  visible: boolean;
}

/** Resolve a zoom preset to local YYYY-MM-DD bounds ("All" = unbounded). */
function rangeBounds(r: RangeKey): { start?: string; end?: string } {
  if (r === "All") return {};
  const end = new Date();
  const start = new Date(end);
  if (r === "3M") start.setMonth(end.getMonth() - 3);
  if (r === "1Y") start.setFullYear(end.getFullYear() - 1);
  if (r === "5Y") start.setFullYear(end.getFullYear() - 5);
  return { start: toYMD(start), end: toYMD(end) };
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

/** Bucket-start "YYYY-MM-DD" -> axis label, granularity-aware (no tz shift). */
function formatBucket(iso: string, bucket: Bucket): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return bucket === "month" ? monthFmt.format(date) : dayFmt.format(date);
}

export function ArtistTrends() {
  const [rangeKey, setRangeKey] = useState<RangeKey>("1Y");
  const { start: effStart, end: effEnd } = useMemo(
    () => rangeBounds(rangeKey),
    [rangeKey],
  );

  // The picked artists (order = color order); some may be toggled off-screen.
  const [picks, setPicks] = useState<Pick[]>([]);
  const seeded = useRef(false);
  const [data, setData] = useState<Trends | null>(null);
  const [error, setError] = useState<string | null>(null);

  // On range change, merge in that range's top artists. First load shows them;
  // later they arrive hidden so the hand-picked set is preserved.
  useEffect(() => {
    let cancelled = false;
    fetchTopArtists({ start: effStart, end: effEnd, limit: 8 })
      .then((top) => {
        if (cancelled) return;
        setPicks((prev) => {
          const have = new Set(prev.map((p) => p.name));
          const firstLoad = !seeded.current;
          seeded.current = true;
          const additions = top
            .filter((n) => !have.has(n))
            .map((n) => ({ name: n, visible: firstLoad }));
          return [...prev, ...additions];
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
    fetchArtistTrends({ start: effStart, end: effEnd, artists: names })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [namesKey, effStart, effEnd]);

  const chartData = useMemo(
    () =>
      data?.points.map((p) => ({
        ...p,
        date: formatBucket(String(p.date), data.bucket),
      })) ?? [],
    [data],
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
        <div className="flex rounded-tremor-small border border-tremor-border p-0.5 dark:border-dark-tremor-border">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRangeKey(r)}
              className={
                "rounded-[0.3rem] px-2.5 py-1 text-tremor-default " +
                (r === rangeKey
                  ? "bg-tremor-brand text-tremor-brand-inverted"
                  : "text-tremor-content hover:text-tremor-content-strong dark:text-dark-tremor-content dark:hover:text-dark-tremor-content-strong")
              }
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <ArtistPicker selected={picks.map((p) => p.name)} onAdd={add} />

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

      {categories.length > 0 && data && data.points.length > 0 ? (
        <LineChart
          data={chartData}
          index="date"
          categories={categories}
          colors={colors}
          showLegend={false}
          showAnimation
          curveType="monotone"
          connectNulls
          yAxisWidth={40}
          className="h-80"
        />
      ) : (
        <Text className="py-12 text-center text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
          {picks.length === 0
            ? "No artists selected — search above to add some."
            : "No lines shown — click an artist above to display it."}
        </Text>
      )}
    </div>
  );
}

/** Search box with a results dropdown for adding artists to the chart. */
function ArtistPicker({
  selected,
  onAdd,
}: {
  selected: string[];
  onAdd: (name: string) => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Debounced search.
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

  const visible = results.filter((r) => !selected.includes(r));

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
