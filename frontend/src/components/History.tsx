import { useEffect, useMemo, useState } from "react";
import type { DateRange } from "react-day-picker";
import { useSearchParams } from "react-router-dom";
import { fetchArtwork, fetchBounds, getJSON, historyURL, peekJSON, type HistoryPage } from "../api";
import { defaultRange, pacificToday } from "../lib/dates";
import { countLabel, parseYMD, toYMD } from "../lib/format";
import { useViewState } from "../lib/viewState";
import { HistoryList } from "./HistoryList";
import { DateRangeFilter } from "./DateRangeFilter";

function validDay(input: string | null) {
  if (!input || !/^\d{4}-\d{2}-\d{2}$/.test(input)) return;
  const day = parseYMD(input);
  if (toYMD(day) === input) return day;
}

function HistoryResults({ url, onPage }: { url: string; onPage: (page: number) => void }) {
  const [data, setData] = useState(() => peekJSON<HistoryPage>(url));
  const [failure, setFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [art, setArt] = useState<Record<string, string | null>>({});
  useEffect(() => {
    let current = true;
    getJSON<HistoryPage>(url)
      .then((result) => { if (current) setData(result); })
      .catch(() => { if (current) setFailure(true); });
    return () => { current = false; };
  }, [url, attempt]);

  useEffect(() => {
    if (!data?.items.length) return;
    let current = true;
    const ids = [...new Set(data.items.map(({ track }) => track.id))];
    fetchArtwork(ids).then((images) => { if (current) setArt(images); }).catch(() => {
      // Missing artwork should not obscure listening history.
    });
    return () => { current = false; };
  }, [data]);

  return (
    <section className="surface min-w-0 px-3 pb-3 sm:px-5 sm:pb-4" aria-label="Plays">
      {failure && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 py-4">
          {data ? "Showing the last saved results. Refresh failed." : "Couldn’t load your listening history."}
          <button type="button" className="control" onClick={() => {
            setFailure(false);
            setAttempt(attempt + 1);
          }}>Retry</button>
        </div>
      )}
      {!data && !failure && (
        <div role="status" aria-label="Loading history" className="grid gap-4 pt-4 md:grid-cols-2">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton h-24 sm:h-28 lg:h-32" />)}
        </div>
      )}
      {data && <>
        <div className="flex items-baseline justify-between py-3">
          <h2 className="section-heading">{countLabel(data.total, "play")}</h2>
          <span className="quiet-text text-sm">Newest first</span>
        </div>
        {data.items.length ? <HistoryList plays={data.items} artwork={art} /> :
          <p className="quiet-text py-10 text-center">No plays in this range.</p>}
        {data.pages > 1 && (
          <nav aria-label="History pages" className="flex flex-wrap items-center justify-center gap-2 border-t border-[var(--line)] pt-4 sm:justify-between">
            <div className="flex gap-1">
              <button className="control" disabled={data.page <= 1} onClick={() => onPage(1)}>First</button>
              <button className="control" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>Prev</button>
            </div>
            <label className="order-first flex w-full items-center justify-center gap-2 text-sm tabular-nums sm:order-none sm:w-auto">
              Page
              <input key={data.page} className="control w-20 text-center" type="number" min={1}
                max={data.pages} defaultValue={data.page} aria-label="Jump to page"
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                onBlur={(e) => {
                  const n = e.currentTarget.valueAsNumber;
                  const next = Number.isInteger(n) ? Math.min(data.pages, Math.max(1, n)) : data.page;
                  e.currentTarget.value = String(next);
                  if (next !== data.page) onPage(next);
                }} />
              of {data.pages.toLocaleString()}
            </label>
            <div className="flex gap-1">
              <button className="control" disabled={data.page >= data.pages} onClick={() => onPage(data.page + 1)}>Next</button>
              <button className="control" disabled={data.page >= data.pages} onClick={() => onPage(data.pages)}>Last</button>
            </div>
          </nav>
        )}
      </>}
    </section>
  );
}

export function History() {
  const [params, navigate] = useSearchParams();
  const [last, setLast] = useViewState("history", () => ({ range: defaultRange("history"), page: 1 }));
  const [earliest, setEarliest] = useState<Date>();
  const range = useMemo(() => {
    if (params.get("range") === "all") return undefined;
    const from = validDay(params.get("start"));
    const to = validDay(params.get("end"));
    if (from && to && from > to) return last.range;
    return from || to ? { from, to } : last.range;
  }, [params, last.range]);
  const pageParam = Number(params.get("page"));
  const datesInURL = params.has("start") || params.has("end") || params.has("range");
  const page = Number.isSafeInteger(pageParam) && pageParam > 0 && pageParam <= 1_000_000
    ? pageParam : datesInURL ? 1 : last.page;
  const start = range?.from && toYMD(range.from);
  const end = range?.to && toYMD(range.to);
  const url = historyURL({ start, end, page });

  useEffect(() => {
    let current = true;
    fetchBounds().then((bounds) => { if (current && bounds.earliest) setEarliest(parseYMD(bounds.earliest)); })
      .catch(() => { /* The picker still works without a lower bound. */ });
    return () => { current = false; };
  }, []);

  function change(nextRange: DateRange | undefined, nextPage: number) {
    const query = new URLSearchParams();
    if (nextRange?.from) query.set("start", toYMD(nextRange.from));
    if (!nextRange?.from && !nextRange?.to) query.set("range", "all");
    if (nextRange?.to) query.set("end", toYMD(nextRange.to));
    query.set("page", String(nextPage));
    navigate(query);
  }

  useEffect(() => {
    if (last.page !== page || start !== (last.range?.from && toYMD(last.range.from)) ||
        end !== (last.range?.to && toYMD(last.range.to))) {
      setLast({ page, range });
    }
  }, [page, range, start, end, last, setLast]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">History</h1>
        <DateRangeFilter
          value={range}
          onChange={(v) => change(v, 1)}
          earliest={earliest ?? new Date(1970, 0, 1)}
          latest={pacificToday()}
        />
      </div>
      <HistoryResults key={url} url={url} onPage={(p) => change(range, p)} />
    </div>
  );
}
