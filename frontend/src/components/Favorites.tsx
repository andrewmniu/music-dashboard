import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { DateRange } from "react-day-picker";
import {
  fetchBounds,
  getJSON,
  peekJSON,
  type Bounds,
  type FavoriteAlbum,
  type FavoriteArtist,
  type FavoriteTrack,
  type FavoritesData,
} from "../api";
import { defaultRange, pacificToday } from "../lib/dates";
import { countLabel, formatCount, parseYMD, toYMD } from "../lib/format";
import { useViewState } from "../lib/viewState";
import { Artwork } from "./Artwork";
import { RangeControls } from "./RangeControls";
import "./Favorites.css";

const CATEGORIES = ["artists", "tracks", "albums"] as const;
const TITLES = { artists: "Top artists", tracks: "Top tracks", albums: "Top albums" };
const PAGE_SIZE = 25;

type Category = (typeof CATEGORIES)[number];
type Favorite = FavoriteArtist | FavoriteTrack | FavoriteAlbum;
type RankingPage = { page: number; pages: number; total: number; items: Favorite[] };

interface RankedItem {
  id: string;
  href: string;
  kind: "artist" | "track" | "album";
  name: string;
  artist?: string;
  image?: string | null;
  count: string;
  secondary?: string;
}

function rankedItem(item: Favorite): RankedItem {
  if ("listens" in item) {
    return {
      id: item.spotify_id,
      href: `/album/${encodeURIComponent(item.spotify_id)}`,
      kind: "album",
      name: item.name,
      artist: item.artist,
      image: item.image_url,
      count: countLabel(item.listens, "album listen"),
      secondary: countLabel(item.track_plays, "track play"),
    };
  }
  if ("spotify_id" in item) {
    return {
      id: item.spotify_id,
      href: `/track/${encodeURIComponent(item.spotify_id)}`,
      kind: "track",
      name: item.name,
      artist: item.artist,
      image: item.album_image_url,
      count: countLabel(item.plays, "play"),
    };
  }
  return {
    id: item.name,
    href: `/artist/${encodeURIComponent(item.name)}`,
    kind: "artist",
    name: item.name,
    image: item.image_url,
    count: countLabel(item.plays, "play"),
  };
}

function parseDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = parseYMD(value);
  return toYMD(date) === value ? date : undefined;
}

function queryRange(params: URLSearchParams, fallback: DateRange | undefined) {
  if (params.get("range") === "all") return undefined;
  const from = parseDate(params.get("start"));
  const to = parseDate(params.get("end"));
  if (from && to && from > to) return fallback;
  return from || to ? { from, to } : fallback;
}

function rangeQuery(range: DateRange | undefined) {
  const params = new URLSearchParams();
  if (range?.from) params.set("start", toYMD(range.from));
  if (range?.to) params.set("end", toYMD(range.to));
  return params;
}

function rangeSearch(range: DateRange | undefined) {
  const params = rangeQuery(range);
  if (!params.size) params.set("range", "all");
  return `?${params}`;
}

function useRanking<T>(url: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  const key = `${url}:${attempt}`;
  useEffect(() => {
    let active = true;
    getJSON<T>(url).then(
      (data) => active && setResult({ key, data }),
      (error: unknown) => active && setResult({ key, error: error instanceof Error ? error.message : String(error) }),
    );
    return () => { active = false; };
  }, [key, url]);
  const current = result?.key === key ? result : undefined;
  return {
    data: current?.data ?? peekJSON<T>(url),
    error: current?.error,
    retry: () => setAttempt((n) => n + 1),
  };
}

function FavoriteTile({ item, rank, detailed = false }: { item: RankedItem; rank: number; detailed?: boolean }) {
  return (
    <li className="favorite-tile">
      <Link to={item.href} className={detailed ? "favorite-tile-link surface" : "favorite-tile-link"}>
        <Artwork kind={item.kind} src={item.image} name={item.name}
          className={`favorite-tile-art ${item.kind === "artist" ? "favorite-portrait" : ""}`} />
        <div className="favorite-tile-caption">
          <span className="favorite-rank" aria-label={`Rank ${rank}`}>{formatCount(rank)}</span>
          <div className="favorite-tile-copy">
            <span className="favorite-name" title={item.name}>{item.name}</span>
            {item.artist && <span className="favorite-detail" title={item.artist}>{item.artist}</span>}
            <span className={detailed ? "favorite-ranking-count" : "favorite-detail"}>{item.count}</span>
            {detailed && item.secondary && <span className="favorite-detail">{item.secondary}</span>}
          </div>
        </div>
      </Link>
    </li>
  );
}

function FavoriteRow({
  category,
  items,
  href,
}: {
  category: Category;
  items: Favorite[] | undefined;
  href: string;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [scroll, setScroll] = useState({ back: false, forward: false });

  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const sync = () => {
      const back = element.scrollLeft > 2;
      const forward = element.scrollLeft + element.clientWidth < element.scrollWidth - 2;
      setScroll((previous) => previous.back === back && previous.forward === forward
        ? previous : { back, forward });
    };
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    element.addEventListener("scroll", sync, { passive: true });
    sync();
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", sync);
    };
  }, [items]);

  function scrollRow(direction: -1 | 1) {
    const element = list.current;
    const firstCard = element?.firstElementChild;
    if (!element || !firstCard) return;
    const gap = Number.parseFloat(getComputedStyle(element).columnGap) || 0;
    const step = firstCard.getBoundingClientRect().width + gap;
    const cards = Math.max(1, Math.floor(element.clientWidth / step));
    element.scrollBy({
      left: direction * cards * step,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  function onArrowKey(event: KeyboardEvent<HTMLOListElement>) {
    const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!direction || !(event.target instanceof HTMLAnchorElement)) return;
    const neighbors = [...event.currentTarget.querySelectorAll("a")];
    const next = neighbors[neighbors.indexOf(event.target) + direction];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  }

  return (
    <section className="favorite-shelf" aria-labelledby={`favorites-${category}-heading`}>
      <div className="favorite-shelf-heading">
        <h2 id={`favorites-${category}-heading`} className="section-heading">{TITLES[category]}</h2>
        <div className="favorite-shelf-actions">
          <Link to={href} className="favorite-see-all" aria-label={`See all ${category}`}>See all</Link>
          {Boolean(items?.length) && (
            <div className="favorite-shelf-arrows">
              <button type="button" className="control" disabled={!scroll.back}
                aria-label={`Scroll ${category} left`} aria-controls={`favorites-${category}-shelf`}
                onClick={() => scrollRow(-1)}><span aria-hidden="true">‹</span></button>
              <button type="button" className="control" disabled={!scroll.forward}
                aria-label={`Scroll ${category} right`} aria-controls={`favorites-${category}-shelf`}
                onClick={() => scrollRow(1)}><span aria-hidden="true">›</span></button>
            </div>
          )}
        </div>
      </div>
      {items?.length === 0 ? (
        <p className="favorite-empty surface">No {category} in this date range.</p>
      ) : (
        <ol
          ref={list}
          id={`favorites-${category}-shelf`}
          className="favorite-shelf-items"
          aria-busy={!items}
          data-scroll-key={`favorites-${category}`}
          onKeyDown={onArrowKey}
        >
          {items ? items.map(rankedItem).map((item, index) => (
            <FavoriteTile key={item.id} item={item} rank={index + 1} />
          )) : Array.from({ length: 6 }, (_, index) => (
            <li key={index} aria-hidden="true" className="favorite-tile">
              <div className="favorite-tile-art skeleton" />
              <div className="favorite-line-skeleton skeleton" />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function useGridColumns() {
  const grid = useRef<HTMLOListElement>(null);
  const [columns, setColumns] = useState(1);

  useLayoutEffect(() => {
    const list = grid.current;
    if (!list) return;
    const measure = () => {
      // auto-fill resolves to one pixel width per column, even before cards arrive.
      const tracks = getComputedStyle(list).gridTemplateColumns;
      setColumns(tracks.split(/\s+/).length);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  return { grid, columns };
}

function FavoriteRanking({ category, query }: { category: Category; query: string }) {
  const { grid, columns } = useGridColumns();
  const end = useRef<HTMLDivElement>(null);
  // Restore the grid depth on Back without persisting any listening data.
  const [depth, setDepth] = useViewState(`favorites:depth:${category}:${query}`, 1, { restoreLast: false });
  const [pages, setPages] = useState<RankingPage[]>([]);
  const [error, setError] = useState<string>();
  const last = pages.at(-1);
  const hasMore = !last || (last.page < last.pages && last.items.length > 0);
  const loading = !error && hasMore && pages.length < depth;
  const nextPage = pages.length + 1;

  useEffect(() => {
    if (!loading) return;
    const params = new URLSearchParams(query);
    params.set("page", String(nextPage));
    params.set("per_page", String(PAGE_SIZE));
    let active = true;
    getJSON<RankingPage>(`/api/favorites/${category}?${params}`).then(
      (page) => {
        if (active) setPages((previous) => [...previous, page]);
      },
      (reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : String(reason));
      },
    );
    return () => { active = false; };
  }, [category, query, nextPage, loading]);

  useEffect(() => {
    const target = end.current;
    if (!target || !hasMore || loading || error || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setDepth(nextPage);
    }, { rootMargin: "0px 0px 500px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, loading, error, nextPage, setDepth]);

  const cards = useMemo(() => {
    // A live ranking can shift between requests. Keep the first occurrence of each card.
    const items = new Map<string, RankedItem>();
    for (const page of pages) {
      for (const favorite of page.items) {
        const item = rankedItem(favorite);
        if (!items.has(item.id)) items.set(item.id, item);
      }
    }
    return Array.from(items.values(), (item, index) => (
      <FavoriteTile key={item.id} item={item} rank={index + 1} detailed />
    ));
  }, [pages]);

  // Keep API offsets stable on resize. Hold any partial row for the next batch.
  const visibleCount = hasMore ? cards.length - (cards.length % columns) : cards.length;

  return (
    <div className="favorite-ranking">
      <ol ref={grid} className="favorite-ranking-list" aria-busy={loading}>
        {cards.slice(0, visibleCount)}
      </ol>
      {last && !cards.length && <p className="favorite-empty surface">No {category} in this date range.</p>}
      {error ? <RankingError error={error} onRetry={() => setError(undefined)} /> : (
        <div ref={end} className="favorite-ranking-end">
          <span className="favorite-detail" role="status">
            {loading ? `Loading ${last ? "more " : ""}${category}…` : last && last.total > 0 &&
              `${formatCount(visibleCount)} of ${formatCount(last.total)} ${category}`}
          </span>
          {hasMore && !loading && !window.IntersectionObserver && (
            <button className="control" type="button" onClick={() => setDepth(nextPage)}>Load more</button>
          )}
        </div>
      )}
    </div>
  );
}

function RankingError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="favorite-error surface" role="alert">
      <span>{error}</span>
      <button type="button" className="control" onClick={onRetry}>Retry</button>
    </div>
  );
}

function FavoriteShelves({ range }: { range: DateRange | undefined }) {
  const params = rangeQuery(range);
  params.set("limit", "10");
  const { data, error, retry } = useRanking<FavoritesData>(`/api/favorites?${params}`);
  return (
    <div className="favorite-shelves" aria-busy={!data && !error}>
      {error && <RankingError error={error} onRetry={retry} />}
      {(!error || data) && CATEGORIES.map((category) => (
        <FavoriteRow key={category} category={category}
          items={data?.[`top_${category}`]} href={`/favorites/${category}${rangeSearch(range)}`} />
      ))}
    </div>
  );
}

export function Favorites() {
  const { category: routeCategory } = useParams();
  const category = CATEGORIES.find((value) => value === routeCategory);
  const [params, setParams] = useSearchParams();
  const [storedRange, setStoredRange] = useViewState<DateRange | undefined>(
    "favorites:range", () => defaultRange("favorites"),
  );
  const [bounds, setBounds] = useState<Bounds | undefined>(() => peekJSON("/api/history/bounds"));
  const hasRangeQuery = ["start", "end", "range"].some((key) => params.has(key));
  const range = queryRange(params, storedRange);
  const rankingQuery = rangeQuery(range).toString();
  const today = pacificToday();

  useEffect(() => {
    let active = true;
    fetchBounds().then((next) => {
      if (active) setBounds(next);
    }).catch(() => { /* The picker remains usable without the recorded bounds. */ });
    return () => { active = false; };
  }, []);

  function onRangeChange(next: DateRange | undefined) {
    if (category || hasRangeQuery) setParams(rangeSearch(next), { replace: true });
    else setStoredRange(next);
  }

  if (routeCategory && !category) {
    return (
      <section className="favorites-page">
        <h1 className="page-title">Ranking not found</h1>
        <Link to="/favorites" className="favorite-see-all">Back to Favorites</Link>
      </section>
    );
  }

  return (
    <section className="favorites-page" aria-label={category ? TITLES[category] : "Favorites"}>
      <header className="favorite-page-top">
        <div>
          {category && <Link className="favorite-see-all favorite-overview-link" to={`/favorites${rangeSearch(range)}`}>‹ Favorites</Link>}
          <h1 className="page-title">{category ? TITLES[category] : "Favorites"}</h1>
        </div>
        <RangeControls page="favorites" value={range} onChange={onRangeChange}
          earliest={bounds?.earliest ? parseYMD(bounds.earliest) : undefined} latest={today} />
      </header>
      {category ? (
        <FavoriteRanking key={`${category}:${rankingQuery}`} category={category} query={rankingQuery} />
      ) : <FavoriteShelves range={range} />}
    </section>
  );
}
