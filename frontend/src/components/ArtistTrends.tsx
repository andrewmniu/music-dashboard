import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DateRange } from "react-day-picker";
import { fetchBounds, peekJSON, type ArtistTrends as ArtistResponse, type Bounds, type Bucket } from "../api";
import { defaultRange, pacificToday } from "../lib/dates";
import { countLabel, formatCount, parseYMD, toYMD } from "../lib/format";
import {
  bucketFor,
  countAt,
  trendStats,
  normalizeSeries,
  loadTrendSeries,
  seriesURL,
  seriesIdsForRequest,
  searchSeries,
  suggestSeries,
  zoomTrendRange,
  type TrendData,
  type TrendItem,
  type TrendMode,
  type TrendQuery,
  type TrendRange,
} from "../lib/trendData";
import { useViewState } from "../lib/viewState";
import { Artwork } from "./Artwork";
import { RangeControls } from "./RangeControls";

// Each chart stroke doubles as the card fill. Pair it with contrasting text.
const COLORS = [
  ["#cf391f", "#fff"], ["#2369de", "#fff"], ["#007b56", "#fff"], ["#943acf", "#fff"], ["#bd8300", "#000"],
  ["#cf2678", "#fff"], ["#0099b5", "#000"], ["#778b13", "#000"], ["#a3532e", "#fff"], ["#605af0", "#fff"],
  ["#db7112", "#000"], ["#148aa0", "#000"], ["#ba378e", "#fff"], ["#49983b", "#000"], ["#a27846", "#000"],
  ["#bc384e", "#fff"], ["#2c90df", "#000"], ["#885791", "#fff"], ["#008b84", "#000"], ["#6e6e72", "#fff"],
].map(([backgroundColor, color]) => ({ backgroundColor, color }));
const MAX_SERIES = COLORS.length;

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const longDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const monthDate = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });

interface Pick {
  item: TrendItem;
  visible: boolean;
  color: number;
}

function toQuery(value: DateRange | undefined): TrendRange {
  if (!value?.from || !value.to) return {};
  return { start: toYMD(value.from), end: toYMD(value.to) };
}

function readDate(param: string | null) {
  if (!param || !/^\d{4}-\d{2}-\d{2}$/.test(param)) return undefined;
  return toYMD(parseYMD(param)) === param ? param : undefined;
}

function TrendArtwork({ mode, item, imageUrls, className }: {
  mode: TrendMode;
  item: TrendItem;
  imageUrls?: Record<string, string | null>;
  className: string;
}) {
  const image = imageUrls && Object.hasOwn(imageUrls, item.id) ? imageUrls[item.id] : item.image;
  return (
    <Artwork
      kind={mode === "artists" ? "artist" : "album"}
      src={image}
      name={item.name}
      className={className}
    />
  );
}

function labelDate(day: string, bucket: Bucket, long = false) {
  const date = parseYMD(day);
  if (bucket === "month") return monthDate.format(date);
  const label = (long ? longDate : shortDate).format(date);
  return long && bucket === "week" ? `Week of ${label}` : label;
}

function useTrendBounds() {
  const [bounds, setBounds] = useState(() => peekJSON<Bounds>("/api/history/bounds"));
  useEffect(() => {
    let current = true;
    fetchBounds().then((value) => {
      if (current) setBounds(value);
    }).catch(() => {});
    return () => { current = false; };
  }, []);
  return bounds;
}

export function Trends() {
  const [params] = useSearchParams();
  const mode = params.get("by") === "album" ? "albums" : "artists";
  // Reset transient requests, search controls and chart focus when switching modes.
  return <TrendPage key={mode} mode={mode} />;
}

function TrendPage({ mode }: { mode: TrendMode }) {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const otherQuery = state?.otherTrendQuery;
  function switchMode(next: string) {
    // Bookmark dates belong to one mode. Restore its query on the return trip.
    const target = new URLSearchParams(otherQuery);
    if (next === "albums") target.set("by", "album");
    else target.delete("by");
    setParams(target, { state: { otherTrendQuery: params.toString() } });
  }

  // A fresh album view starts at six months. Preserve edits when switching within Trends.
  const [override, setOverride] = useViewState<TrendRange | null>(
    `trend-filter:${mode}`, null, { restoreLast: mode !== "albums" || otherQuery !== undefined },
  );
  const [picks, setPicks] = useViewState<Pick[] | null>(`trend-picks:${mode}`, null);
  const [pinned, setPinned] = useState<string>();
  const [hovered, setHovered] = useState<string>();
  const [draft, setDraft] = useState<DateRange>();
  const [result, setResult] = useState<{
    key: string;
    data: TrendData;
    loaded?: { range: string; ids: string[] };
  }>();
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  const bounds = useTrendBounds();
  const today = useMemo(() => pacificToday(), []);
  const sixMonths = toQuery(defaultRange(mode, today));
  const stored = override ?? sixMonths;
  const unit = mode === "artists" ? "play" : "listen";
  const entity = mode === "artists" ? "artist" : "album";

  const urlStart = readDate(params.get("start"));
  const urlEnd = readDate(params.get("end"));
  const allTime = params.get("range") === "all";
  const validUrl = Boolean((urlStart || urlEnd) && !(urlStart && urlEnd && urlStart > urlEnd));
  const start = validUrl ? urlStart : allTime ? undefined : stored.start;
  const end = validUrl ? urlEnd : allTime ? undefined : stored.end;
  const bucket = bucketFor(start ?? bounds?.earliest, end ?? toYMD(today));
  const ids = useMemo(() => picks?.map(({ item }) => item.id).sort() ?? [], [picks]);
  const needsSeed = picks === null;
  const needsData = needsSeed || ids.length > 0;
  const rangeKey = JSON.stringify([mode, start, end, bucket]);
  const requestIds = seriesIdsForRequest(ids, rangeKey, result?.loaded);
  const url = needsSeed || !needsData ? undefined
    : seriesURL(mode, { start, end, bucket }, requestIds);
  const requestKey = url ?? rangeKey;
  const cached = url && peekJSON<TrendData | ArtistResponse>(url);
  const snapshot = useMemo(() => cached ? normalizeSeries(cached) : undefined, [cached]);

  useEffect(() => {
    let current = true;
    if (!needsData || result?.key === requestKey || failure?.key === requestKey) return;
    const range = { start, end, bucket };

    async function load() {
      try {
        if (!url) {
          const items = await suggestSeries(mode, range, 5);
          if (!current) return;
          if (items.length) {
            setPicks((previous) => previous ?? items.map((item, i) => ({ item, color: i, visible: true })));
          } else {
            setResult({ key: requestKey, data: { bucket: bucket ?? "month", points: [] } });
          }
          return;
        }
        const previous = result?.loaded?.range === rangeKey
          ? { ids: result.loaded.ids, data: result.data } : undefined;
        const data = await loadTrendSeries(mode, range, requestIds, previous);
        if (current) {
          setFailure(undefined);
          setResult({ key: requestKey, data, loaded: { range: rangeKey, ids: requestIds } });
        }
      } catch (error) {
        if (current) setFailure({
          key: requestKey,
          message: error instanceof Error ? error.message : "The chart could not load.",
        });
      }
    }
    void load();
    return () => { current = false; };
  }, [mode, start, end, bucket, needsData, url, requestKey, rangeKey, requestIds, result, failure, setPicks]);

  // Commit the new axes, points and card totals together. Keep the last plot
  // mounted during a range change, including a failed refresh and its retry.
  const matching = result?.key === requestKey ? result.data : snapshot;
  const data = needsData ? matching ?? result?.data : undefined;
  const error = needsData && failure?.key === requestKey ? failure.message : undefined;
  const updating = needsData && !matching && !error;
  const chartIds = matching ? requestIds : result?.loaded?.ids ?? [];
  const displayedFrom = start ?? (end ? bounds?.earliest ?? end : undefined);
  const dateValue = draft ?? (displayedFrom
    ? { from: parseYMD(displayedFrom), to: end ? parseYMD(end) : today }
    : undefined);
  const chartRef = useRef<HTMLDivElement>(null);

  function applyRange(range: TrendRange) {
    setOverride(range.start === sixMonths.start && range.end === sixMonths.end ? null : range);
    if (params.has("start") || params.has("end") || allTime) {
      const updated = new URLSearchParams(params);
      updated.delete("start");
      updated.delete("end");
      updated.delete("range");
      if (range.start) updated.set("start", range.start);
      if (range.end) updated.set("end", range.end);
      if (!range.start && !range.end) updated.set("range", "all");
      setParams(updated, { replace: true, state });
    }
  }

  function changeRange(value: DateRange | undefined) {
    if (value?.from && !value.to) {
      setDraft(value);
      return;
    }
    setDraft(undefined);
    applyRange(toQuery(value));
  }

  const minDay = bounds?.earliest;
  const maxDay = toYMD(today);
  const zoom = useRef<{ run: (factor: number, focus?: number) => void }>({ run: () => {} });
  function zoomRange(factor: number, focus?: number) {
    if (!minDay) return;
    applyRange(zoomTrendRange(start ?? minDay, end ?? maxDay, minDay, maxDay, factor, focus));
  }
  useEffect(() => {
    zoom.current.run = zoomRange;
  });
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    let timer: number | undefined;
    let factor = 1;
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = chart!.getBoundingClientRect();
      const focus = rect.width ? Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) : 0.5;
      factor *= Math.exp(Math.max(-100, Math.min(100, event.deltaY)) * 0.003);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        zoom.current.run(factor, focus);
        factor = 1;
      }, 90);
    }
    chart.addEventListener("wheel", wheel, { passive: false });
    return () => {
      chart.removeEventListener("wheel", wheel);
      window.clearTimeout(timer);
    };
  }, []);

  const points = data?.points ?? [];
  const visible = picks?.filter((pick) => pick.visible && chartIds.includes(pick.item.id)) ?? [];
  // A pointer preview temporarily overrides a highlight pinned by click or tap.
  const highlighted = visible.some(({ item }) => item.id === hovered) ? hovered : pinned;
  // Draw the highlighted stroke last so shared stretches stay readable.
  const lines = highlighted
    ? visible.sort((a, b) => Number(a.item.id === highlighted) - Number(b.item.id === highlighted))
    : visible;
  const actualBucket = data?.bucket ?? bucket;
  const loading = updating && !data;
  const hasActivity = points.some((point) => visible.some(({ item }) => countAt(point, item.id) > 0));

  function addSeries(item: TrendItem) {
    setPicks((previous) => {
      const existing = previous ?? [];
      if (existing.length >= MAX_SERIES || existing.some((pick) => pick.item.id === item.id)) return existing;
      const color = COLORS.findIndex((_, i) => !existing.some((pick) => pick.color === i));
      return [...existing, { item, color, visible: true }];
    });
  }

  return (
    <div className="trend-page min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title" aria-label={`Listening by ${entity}`}>
          Listening by{" "}
          <span className="relative inline-flex items-center text-[var(--accent)]">
            <select
              aria-label="Listening by"
              className="trend-mode"
              value={mode}
              onChange={(event) => switchMode(event.target.value)}
            >
              <option value="artists">artist</option>
              <option value="albums">album</option>
            </select>
            <svg aria-hidden="true" className="pointer-events-none absolute right-0" width="0.6em" height="0.6em" viewBox="0 0 16 16" fill="none">
              <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </h1>
        <RangeControls value={dateValue} onChange={changeRange} earliest={bounds && parseYMD(bounds.earliest)} latest={today} />
      </div>

      <section aria-label={`${entity} listening chart`} className="surface min-w-0 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
            <h2 className="text-sm font-semibold">
              {mode === "artists" ? "Track plays" : "Detected album listens"}
              {actualBucket && ` per ${actualBucket}`}
            </h2>
            {updating && data && (
              <span role="status" className="text-xs text-[var(--muted)]">
                {result?.loaded?.range === rangeKey ? "Adding lines…" : "Updating range…"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="control min-h-10 min-w-10" disabled={!minDay} aria-label="Zoom out" onClick={() => zoomRange(1.5)}>−</button>
            <button type="button" className="control min-h-10 min-w-10" disabled={!minDay} aria-label="Zoom in" onClick={() => zoomRange(0.67)}>+</button>
          </div>
        </div>

        {error && data && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>Showing the last chart. Refresh failed.</span>
            <button className="control" onClick={() => setFailure(undefined)}>Retry</button>
          </div>
        )}
        <div ref={chartRef} aria-busy={updating} className="min-w-0">
          {loading ? (
            <div role="status" className="trend-plot grid place-items-center rounded-2xl bg-[var(--paper)] text-sm text-[var(--muted)] motion-safe:animate-pulse">
              Loading chart…
            </div>
          ) : error && !data ? (
            <div role="alert" className="trend-plot grid place-content-center justify-items-center gap-3 text-center text-sm">
              <p>{error}</p>
              <button type="button" className="control" onClick={() => setFailure(undefined)}>Retry</button>
            </div>
          ) : hasActivity && actualBucket ? (
            <div className="trend-plot w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  accessibilityLayer
                  data={points}
                  margin={{ top: 12, right: 16, left: 0, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis
                    dataKey="date"
                    minTickGap={34}
                    tickFormatter={(day: string) => labelDate(day, actualBucket)}
                    tick={{ fontSize: 11, fill: "var(--muted)" }}
                    tickLine={false}
                    axisLine={false}
                    tickMargin={12}
                  />
                  <YAxis width={38} allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} />
                  <Tooltip
                    itemSorter={({ value }) => -Number(value)}
                    position={{ y: 8 }}
                    contentStyle={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 12, fontSize: 12, maxWidth: "min(17rem, 60vw)", whiteSpace: "normal" }}
                    labelStyle={{ color: "var(--ink)", fontWeight: 700 }}
                    itemStyle={{ whiteSpace: "normal" }}
                    labelFormatter={(day: string) => labelDate(day, actualBucket, true)}
                    formatter={(value: number, name: string) => [countLabel(value, unit), name]}
                  />
                  {lines.map(({ item, color }) => (
                    <Line
                      key={item.id}
                      name={item.artist ? `${item.name} · ${item.artist}` : item.name}
                      dataKey={(point: TrendData["points"][number]) => countAt(point, item.id)}
                      stroke={COLORS[color].backgroundColor}
                      type="monotoneX"
                      strokeLinecap="round"
                      strokeWidth={highlighted === item.id ? 4 : 2.4}
                      opacity={highlighted && highlighted !== item.id ? 0.18 : 1}
                      dot={points.length === 1}
                      activeDot={{ r: 4 }}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p role="status" className="trend-plot grid place-items-center px-4 text-center text-sm text-[var(--muted)]">
              {visible.length
                ? `No ${unit}s for the selected ${mode} in this range.`
                : picks?.length
                  ? `Show a selected ${entity} or add one to compare.`
                  : `Add an ${entity} to the chart.`}
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="trend-series-label" className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 id="trend-series-label" className="section-heading">Compare {mode}</h2>
            <button
              type="button"
              className="min-h-10 text-sm font-semibold text-[var(--accent)] hover:underline disabled:opacity-50 disabled:no-underline"
              disabled={!picks?.length}
              onClick={() => {
                setPinned(undefined);
                setHovered(undefined);
                setFailure(undefined);
                setPicks([]);
              }}
            >
              Clear all
            </button>
          </div>
          <TrendPicker mode={mode} selected={(picks ?? []).map(({ item }) => item.id)} query={{ start, end, bucket }} onAdd={addSeries} />
        </div>

        {picks && picks.length > 0 && (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {picks.map(({ item, color, visible: isVisible }) => {
              const hasCounts = data && chartIds.includes(item.id);
              const stats = hasCounts ? trendStats(points, item.id) : null;
              const countText = stats
                ? `${countLabel(stats.total, unit)} · Peak ${formatCount(stats.peak)}/${actualBucket}`
                : null;
              const name = item.artist ? `${item.name} · ${item.artist}` : item.name;

              return (
                <li
                  key={item.id}
                  className="trend-card relative isolate flex min-w-0 items-center gap-1.5 rounded-xl p-2 xl:gap-2"
                  style={isVisible ? COLORS[color] : undefined}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== "touch" && isVisible) setHovered(item.id);
                  }}
                  onPointerLeave={() => setHovered(undefined)}
                  onPointerCancel={() => setHovered(undefined)}
                >
                  {/* The card background is a native toggle. Keep links and actions above it. */}
                  <button
                    type="button"
                    aria-label={`Show ${name} on chart`}
                    aria-pressed={isVisible}
                    className="absolute inset-0 z-10 cursor-pointer rounded-xl"
                    onClick={() => {
                      if (pinned === item.id) setPinned(undefined);
                      setPicks((previous) => previous?.map((pick) => pick.item.id === item.id ? { ...pick, visible: !pick.visible } : pick) ?? []);
                    }}
                  />
                  <TrendArtwork mode={mode} item={item} imageUrls={data?.image_urls} className="h-12 w-12" />
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/${entity}/${encodeURIComponent(item.id)}`}
                      className="relative z-20 block w-fit max-w-full truncate text-sm font-bold leading-5 hover:underline"
                      title={name}
                    >
                      {item.name}
                    </Link>
                    {item.artist && <p className="truncate text-xs">{item.artist}</p>}
                    {!hasCounts && data && (
                      <p className="text-xs">{error ? "Counts unavailable" : "Pending…"}</p>
                    )}
                    {isVisible && countText && (
                      <button
                        type="button"
                        aria-label={`Highlight ${item.name}: ${countText}`}
                        aria-pressed={pinned === item.id}
                        onClick={() => setPinned((current) => current === item.id ? undefined : item.id)}
                        className="relative z-20 block w-fit max-w-full break-words text-left text-xs tabular-nums hover:underline aria-pressed:underline"
                      >
                        {countText}
                      </button>
                    )}
                    {!isVisible && countText && <p className="text-xs tabular-nums">{countText}</p>}
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${name}`}
                    className="relative z-20 min-h-10 min-w-10 shrink-0 rounded-md text-xl hover:bg-black/10"
                    onClick={() => {
                      if (pinned === item.id) setPinned(undefined);
                      setHovered(undefined);
                      setPicks((previous) => previous?.filter((pick) => pick.item.id !== item.id) ?? []);
                    }}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function TrendPicker({ mode, selected, onAdd, query }: {
  mode: TrendMode;
  selected: string[];
  onAdd: (item: TrendItem) => void;
  query: TrendQuery;
}) {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ key: string; items: TrendItem[]; failed?: boolean }>();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const popup = useId();
  const term = value.trim();
  const { start, end, bucket } = query;
  const requestKey = JSON.stringify([term, mode, start, end, bucket]);
  const loaded = result?.key === requestKey ? result : undefined;
  const items = loaded?.items.filter((item) => !selected.includes(item.id)) ?? [];

  useEffect(() => {
    if (!open) return;
    let current = true;
    const id = window.setTimeout(() => {
      const request = term ? searchSeries(mode, term, { start, end }) : suggestSeries(mode, { start, end, bucket }, 20);
      request.then((items) => {
        if (current) setResult({ key: requestKey, items });
      }).catch(() => {
        if (current) setResult({ key: requestKey, items: [], failed: true });
      });
    }, term ? 160 : 0);
    return () => {
      current = false;
      window.clearTimeout(id);
    };
  }, [open, term, requestKey, mode, start, end, bucket]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  return (
    <div
      className="relative w-full sm:max-w-[18rem]"
      ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          input.current?.focus();
          setOpen(false);
        }
      }}
    >
      <input
        type="search"
        className="control min-h-10 w-full"
        placeholder={mode === "albums" ? "Find an album or artist" : "Find an artist"}
        aria-label={`Search ${mode} to compare`}
        aria-controls={open ? popup : undefined}
        ref={input}
        value={value}
        maxLength={200}
        disabled={selected.length >= MAX_SERIES}
        onChange={(event) => { setValue(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && open) {
            const first = root.current?.querySelector<HTMLButtonElement>("ul button");
            if (first) {
              event.preventDefault();
              first.focus();
            }
          }
        }}
      />
      {selected.length >= MAX_SERIES && <p className="mt-1 text-xs text-[var(--muted)]">Remove a selection to add another.</p>}
      {open && (
        <div id={popup} className="surface absolute right-0 top-full z-30 mt-1 max-h-64 w-full overflow-auto bg-[var(--panel)] p-1 shadow-lg">
          {items.length > 0 ? (
            <ul aria-label={term ? "Search results" : "Suggestions ranked by peak"}>
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-[var(--paper)] focus-visible:bg-[var(--paper)]"
                    onClick={() => { onAdd(item); setValue(""); input.current?.focus(); setOpen(false); }}
                  >
                    <TrendArtwork mode={mode} item={item} className="h-10 w-10" />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{item.name}</span>
                      {item.artist && <span className="block truncate text-xs text-[var(--muted)]">{item.artist}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="px-3 py-2 text-sm text-[var(--muted)]">
              {!loaded ? "Searching…" : loaded.failed ? "Suggestions could not load." : "No matches to add."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
