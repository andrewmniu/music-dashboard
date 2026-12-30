import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DateRange } from "react-day-picker";
import { fetchBounds, getJSON, peekJSON, type ArtistTrends as ArtistResponse, type Bounds, type Bucket } from "../api";
import { defaultRange, pacificToday } from "../lib/dates";
import { countLabel, formatCount, parseYMD, toYMD } from "../lib/format";
import {
  bucketFor,
  countAt,
  completeTrendPoints,
  normalizeSeries,
  seriesURL,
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

const MAX_SERIES = 20;
const COLORS = ["#e65132", "#5479bd", "#258571", "#9763b0", "#bb7816", "#3b829f", "#be4d75", "#75862c"];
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

export function ArtistTrends({ mode = "artists" }: { mode?: TrendMode }) {
  // React Router can render the same component type across these two routes.
  // A key keeps their transient requests, search controls, and chart focus separate.
  return <TrendPage key={mode} mode={mode} />;
}

function TrendPage({ mode }: { mode: TrendMode }) {
  const [params, setParams] = useSearchParams();
  const [stored, setStored] = useViewState<TrendRange>(`trend-range:${mode}`, () => toQuery(defaultRange(mode)));
  const [picks, setPicks] = useViewState<Pick[] | null>(`trend-picks:${mode}`, null);
  const [focused, setFocused] = useState<string>();
  const [selectedDay, setSelectedDay] = useState<string>();
  const [draft, setDraft] = useState<DateRange>();
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: TrendData; error?: string }>();
  const bounds = useTrendBounds();
  const today = useMemo(() => pacificToday(), []);
  const unit = mode === "artists" ? "play" : "listen";
  const entity = mode === "artists" ? "artist" : "album";

  const urlStart = readDate(params.get("start"));
  const urlEnd = readDate(params.get("end"));
  const allTime = params.get("range") === "all";
  const validUrl = Boolean((urlStart || urlEnd) && !(urlStart && urlEnd && urlStart > urlEnd));
  const start = validUrl ? urlStart : allTime ? undefined : stored.start;
  const end = validUrl ? urlEnd : allTime ? undefined : stored.end;
  const bucket = bucketFor(start ?? bounds?.earliest, end ?? toYMD(today));
  const idsKey = JSON.stringify(picks?.map(({ item }) => item.id).sort() ?? []);
  const needsSeed = picks === null;
  const needsData = needsSeed || idsKey !== "[]";
  // A cached series must match the range, bucket and complete set of IDs.
  const url = needsSeed || !needsData ? undefined
    : seriesURL(mode, { start, end, bucket }, JSON.parse(idsKey) as string[]);
  const requestKey = url ?? JSON.stringify([mode, start, end, bucket]);
  const cached = url && peekJSON<TrendData | ArtistResponse>(url);
  const snapshot = useMemo(() => cached ? normalizeSeries(cached) : undefined, [cached]);

  useEffect(() => {
    let current = true;
    if (!needsData) return;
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
        const data = normalizeSeries(await getJSON<TrendData | ArtistResponse>(url));
        if (current) setResult({ key: requestKey, data });
      } catch (error) {
        if (current) setResult({
          key: requestKey,
          error: error instanceof Error ? error.message : "The chart could not load.",
        });
      }
    }
    void load();
    return () => { current = false; };
  }, [mode, start, end, bucket, needsData, url, requestKey, retry, setPicks]);

  const data = needsData && result?.key === requestKey ? result.data ?? snapshot : snapshot;
  const error = needsData && result?.key === requestKey ? result.error : undefined;
  const displayedFrom = start ?? (end ? bounds?.earliest ?? end : undefined);
  const dateValue = draft ?? (displayedFrom
    ? { from: parseYMD(displayedFrom), to: end ? parseYMD(end) : today }
    : undefined);
  const chartRef = useRef<HTMLDivElement>(null);

  function applyRange(range: TrendRange) {
    setStored(range);
    if (params.has("start") || params.has("end") || allTime) {
      const updated = new URLSearchParams(params);
      updated.delete("start");
      updated.delete("end");
      updated.delete("range");
      if (range.start) updated.set("start", range.start);
      if (range.end) updated.set("end", range.end);
      if (!range.start && !range.end) updated.set("range", "all");
      setParams(updated, { replace: true });
    }
    setSelectedDay(undefined);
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
  const rotation = data && bounds ? completeTrendPoints(data, { start, end }, bounds, today) : [];
  const visible = picks?.filter((pick) => pick.visible) ?? [];
  const readout = points.find((point) => point.date === selectedDay);
  const actualBucket = data?.bucket ?? bucket;
  const loading = needsData && !data && !error;
  const hasActivity = points.some((point) => visible.some(({ item }) => countAt(point, item.id) > 0));

  function addSeries(item: TrendItem) {
    setPicks((previous) => {
      const existing = previous ?? [];
      if (existing.length >= MAX_SERIES || existing.some((pick) => pick.item.id === item.id)) return existing;
      const color = COLORS.findIndex((_, i) => !existing.some((pick) => pick.color === i));
      return [...existing, { item, color: color < 0 ? existing.length % COLORS.length : color, visible: true }];
    });
  }

  function moveReadout(offset: number) {
    const current = points.findIndex((point) => point.date === selectedDay);
    const index = current < 0 ? points.length - 1 : Math.min(points.length - 1, Math.max(0, current + offset));
    setSelectedDay(points[index]?.date);
  }

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Listening by {entity}</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {mode === "artists" ? "Track plays" : "Detected album listens"}
            {actualBucket && ` per ${actualBucket}`}
          </p>
        </div>
        <RangeControls page={mode} value={dateValue} onChange={changeRange} earliest={bounds && parseYMD(bounds.earliest)} latest={today} />
      </div>

      <section aria-label={`${entity} listening chart`} className="surface min-w-0 p-3 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <h2 className="text-sm font-semibold">Listening over time</h2>
          <div className="flex items-center gap-2">
            <button type="button" className="control min-h-10 min-w-10" disabled={!minDay} aria-label="Zoom out" onClick={() => zoomRange(1.5)}>−</button>
            <button type="button" className="control min-h-10 min-w-10" disabled={!minDay} aria-label="Zoom in" onClick={() => zoomRange(0.67)}>+</button>
          </div>
        </div>

        {error && data && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>Showing the last chart. Refresh failed.</span>
            <button className="control" onClick={() => { setResult(undefined); setRetry((n) => n + 1); }}>Retry</button>
          </div>
        )}
        <div ref={chartRef} className="min-w-0">
          {loading ? (
            <div role="status" className="my-4 grid h-60 place-items-center rounded-2xl bg-[var(--paper)] text-sm text-[var(--muted)] motion-safe:animate-pulse sm:h-80">
              Loading chart…
            </div>
          ) : error && !data ? (
            <div role="alert" className="grid min-h-60 place-content-center justify-items-center gap-3 text-center text-sm sm:min-h-80">
              <p>{error}</p>
              <button type="button" className="control" onClick={() => { setResult(undefined); setRetry((n) => n + 1); }}>Retry</button>
            </div>
          ) : hasActivity && actualBucket ? (
            <div className="mt-3 h-[260px] w-full sm:h-[350px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  accessibilityLayer
                  data={points}
                  margin={{ top: 12, right: 16, left: 0, bottom: 0 }}
                  onClick={(state) => {
                    if (typeof state?.activeLabel === "string") setSelectedDay(state.activeLabel);
                  }}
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
                    position={{ y: 8 }}
                    contentStyle={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 12, fontSize: 12, maxWidth: "min(17rem, 60vw)", whiteSpace: "normal" }}
                    labelStyle={{ color: "var(--ink)", fontWeight: 700 }}
                    itemStyle={{ whiteSpace: "normal" }}
                    labelFormatter={(day: string) => labelDate(day, actualBucket, true)}
                    formatter={(value: number, name: string) => [countLabel(value, unit), name]}
                  />
                  {readout && <ReferenceLine x={readout.date} stroke="var(--muted)" strokeDasharray="4 4" />}
                  {visible.map(({ item, color }) => (
                    <Line
                      key={item.id}
                      name={item.artist ? `${item.name} · ${item.artist}` : item.name}
                      dataKey={(point: TrendData["points"][number]) => countAt(point, item.id)}
                      stroke={COLORS[color]}
                      strokeWidth={focused === item.id ? 3.6 : 2.4}
                      opacity={focused && focused !== item.id ? 0.35 : 1}
                      dot={points.length === 1}
                      activeDot={{ r: 4 }}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p role="status" className="grid min-h-52 place-items-center px-4 text-center text-sm text-[var(--muted)] sm:min-h-80">
              {visible.length
                ? `No ${unit}s for the selected ${mode} in this range.`
                : `Show a selected ${entity} or add one to compare.`}
            </p>
          )}
        </div>

        {hasActivity && actualBucket && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] px-1 pt-3">
            <p className="text-sm text-[var(--muted)]">
              {readout ? labelDate(readout.date, actualBucket, true) : `Inspect a ${actualBucket}`}
            </p>
            <div className="flex items-center gap-2" aria-label="Inspect chart values">
              <button className="control min-h-10 min-w-10" type="button" aria-label={`Previous ${actualBucket}`} disabled={readout?.date === points[0]?.date} onClick={() => moveReadout(-1)}>‹</button>
              <button className="control min-h-10 min-w-10" type="button" aria-label={`Next ${actualBucket}`} disabled={readout?.date === points.at(-1)?.date} onClick={() => moveReadout(1)}>›</button>
              {readout && <button className="control min-h-10" type="button" onClick={() => setSelectedDay(undefined)}>Clear</button>}
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="trend-series-label" className="surface min-w-0 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="trend-series-label" className="section-heading">Compare {mode}</h2>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {rotation.length >= 2 ? "In rotation counts complete periods only." : `Suggested by peak ${unit}s in the range.`}
            </p>
          </div>
          <TrendPicker mode={mode} selected={(picks ?? []).map(({ item }) => item.id)} query={{ start, end, bucket }} onAdd={addSeries} />
        </div>

        {picks && picks.length > 0 && (
          <ul className="mt-4 grid gap-2 lg:grid-cols-2">
            {picks.map(({ item, color, visible: isVisible }) => {
              const count = points.reduce((sum, point) => sum + countAt(point, item.id), 0);
              const peak = points.reduce((maximum, point) => Math.max(maximum, countAt(point, item.id)), 0);
              const active = rotation.filter((point) => countAt(point, item.id) > 0).length;
              const rotationTotal = rotation.reduce((sum, point) => sum + countAt(point, item.id), 0);
              const countText = readout
                ? countLabel(countAt(readout, item.id), unit)
                : rotation.length >= 2
                  ? `${formatCount(active)} of ${formatCount(rotation.length)} ${actualBucket}s · ${countLabel(rotationTotal, unit)}`
                  : data ? countLabel(count, unit) : null;

              return (
                <li key={item.id} className="flex min-w-0 items-center gap-2 rounded-2xl border border-[var(--line)] p-2.5">
                  <TrendArtwork mode={mode} item={item} imageUrls={data?.image_urls} className="h-12 w-12 sm:h-14 sm:w-14" />
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/${entity}/${encodeURIComponent(item.id)}`}
                      className="block truncate text-sm font-semibold hover:underline"
                      title={item.artist ? `${item.name} · ${item.artist}` : item.name}
                    >
                      {item.name}
                    </Link>
                    {item.artist && <p className="truncate text-xs text-[var(--muted)]">{item.artist}</p>}
                    {isVisible && countText && (
                      <button
                        type="button"
                        aria-label={`Highlight ${item.name}: ${countText}`}
                        aria-pressed={focused === item.id}
                        onClick={() => setFocused((current) => current === item.id ? undefined : item.id)}
                        className="max-w-full break-words text-left text-xs tabular-nums text-[var(--muted)] hover:underline"
                      >
                        {countText}
                      </button>
                    )}
                    {isVisible && data && !readout && (
                      <p className="text-xs tabular-nums text-[var(--muted)]">
                        Peak {countLabel(peak, unit)}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={`Show ${item.name} on chart`}
                    aria-pressed={isVisible}
                    title={isVisible ? "Hide line" : "Show line"}
                    className="control min-h-10 min-w-10 shrink-0"
                    onClick={() => {
                      setFocused(undefined);
                      setPicks((previous) => previous?.map((pick) => pick.item.id === item.id ? { ...pick, visible: !pick.visible } : pick) ?? []);
                    }}
                  >
                    <span className="mx-auto block h-3 w-3 rounded-full border-2" style={{ background: isVisible ? COLORS[color] : "transparent", borderColor: COLORS[color] }} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${item.name}`}
                    className="min-h-10 min-w-8 shrink-0 rounded-md text-xl text-[var(--muted)] hover:bg-[var(--paper)]"
                    onClick={() => {
                      setFocused(undefined);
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
      className="relative w-full sm:max-w-[20rem]"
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
        className="control min-h-11 w-full"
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
