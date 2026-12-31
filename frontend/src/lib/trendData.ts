import {
  albumTrendsURL,
  artistTrendsURL,
  getJSON,
  peekJSON,
  type ArtistList,
  type ArtistTrends,
  fetchTopAlbums,
  fetchTopArtists,
  searchAlbums,
  searchArtists,
  type AlbumTrendItem,
  type Bucket,
} from "../api";

export type TrendMode = "artists" | "albums";

export interface TrendItem {
  id: string;
  name: string;
  artist?: string;
  image?: string | null;
}

export interface TrendRange {
  start?: string;
  end?: string;
}

export interface TrendQuery extends TrendRange {
  bucket?: Bucket;
}

export interface TrendPoint {
  date: string;
  counts: Record<string, number>;
}

export interface TrendData {
  image_urls?: ArtistList["image_urls"];
  points: TrendPoint[];
  bucket: Bucket;
}

const DAY_MS = 86_400_000;

function artistItems({ artists, image_urls }: ArtistList): TrendItem[] {
  return artists.map((name) => ({
    id: name,
    name,
    image: image_urls && Object.hasOwn(image_urls, name) ? image_urls[name] : null,
  }));
}

function albumItem(album: AlbumTrendItem): TrendItem {
  return {
    id: album.spotify_id,
    name: album.name,
    artist: album.artist,
    image: album.image_url,
  };
}

export async function suggestSeries(
  mode: TrendMode,
  query: TrendQuery,
  limit: number,
): Promise<TrendItem[]> {
  return mode === "artists"
    ? artistItems(await fetchTopArtists({ ...query, limit }))
    : (await fetchTopAlbums({ ...query, limit })).map(albumItem);
}

export async function searchSeries(
  mode: TrendMode,
  term: string,
  range: TrendRange,
): Promise<TrendItem[]> {
  return mode === "artists"
    ? artistItems(await searchArtists(term))
    : (await searchAlbums(term, range)).map(albumItem);
}

// Removing a line only changes which columns we render. Keep the same request
// while its points cover the remaining IDs in the same mode, dates and bucket.
export function seriesIdsForRequest(
  ids: string[],
  range: string,
  loaded?: { range: string; ids: string[] },
) {
  return loaded?.range === range && ids.every((id) => loaded.ids.includes(id)) ? loaded.ids : ids;
}

export function seriesURL(mode: TrendMode, query: TrendQuery, ids: string[]) {
  return mode === "albums"
    ? albumTrendsURL({ ...query, albums: ids })
    : artistTrendsURL({ ...query, artists: ids });
}

export function normalizeSeries(data: TrendData | ArtistTrends): TrendData {
  if (!("artists" in data)) return data;
  return {
    bucket: data.bucket,
    ...(data.image_urls && { image_urls: data.image_urls }),
    points: data.points.map((point, index) => ({
      date: data.dates[index],
      counts: Object.fromEntries(data.artists.map((name) => [name, Number(point[name]) || 0])),
    })),
  };
}

/** Only extend a chart within the same query. Zoomed edge buckets can be
 * partial, so a different range must be aggregated by the server. */
export async function loadTrendSeries(
  mode: TrendMode,
  query: TrendQuery,
  ids: string[],
  previous?: { ids: string[]; data: TrendData },
): Promise<TrendData> {
  const url = seriesURL(mode, query, ids);
  if (previous && query.bucket === previous.data.bucket && !peekJSON(url)
    && previous.ids.every((id) => ids.includes(id))) {
    const added = ids.filter((id) => !previous.ids.includes(id));
    if (!added.length) return previous.data;
    const extra = normalizeSeries(await getJSON<TrendData | ArtistTrends>(seriesURL(mode, query, added)));
    const merged = mergeSeries(previous.data, extra);
    if (merged) return merged;
  }
  return normalizeSeries(await getJSON<TrendData | ArtistTrends>(url));
}

function mergeSeries(base: TrendData, extra: TrendData): TrendData | undefined {
  if (base.bucket !== extra.bucket) return undefined;
  // Artist responses trim inactive edges. Join by date, never by array index.
  // Disjoint responses need a combined query to establish the intervening dates.
  const rows = new Map(base.points.map((point) => [point.date, point]));
  if (rows.size && extra.points.length && !extra.points.some(({ date }) => rows.has(date))) return undefined;
  for (const { date, counts } of extra.points) {
    rows.set(date, { date, counts: { ...rows.get(date)?.counts, ...counts } });
  }
  return {
    bucket: base.bucket,
    ...(base.image_urls || extra.image_urls ? { image_urls: { ...base.image_urls, ...extra.image_urls } } : {}),
    points: [...rows.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export function bucketFor(start: string | undefined, end: string | undefined): Bucket | undefined {
  if (!start || !end) return undefined;
  const days = (dateMs(end) - dateMs(start)) / DAY_MS + 1;
  if (days <= 45) return "day";
  if (days <= 300) return "week";
  return "month";
}

// Use the same numerical calendar at all browser time zones and DST boundaries.
function dateMs(iso: string) {
  return Date.parse(iso + "T00:00:00Z");
}

export function zoomTrendRange(
  start: string,
  end: string,
  minimum: string,
  maximum: string,
  factor: number,
  focus = 0.5,
): Required<TrendRange> {
  const first = dateMs(start);
  const last = dateMs(end);
  const min = dateMs(minimum);
  const max = dateMs(maximum);
  const span = Math.max(DAY_MS, last - first);
  const width = Math.min(max - min, Math.max(13 * DAY_MS, span * factor));
  const anchor = first + focus * span;
  const nextStart = Math.max(min, Math.min(anchor - focus * width, max - width));
  return {
    start: new Date(nextStart).toISOString().slice(0, 10),
    end: new Date(nextStart + width).toISOString().slice(0, 10),
  };
}

// The API clips counts to the selected dates, including partial edge buckets.
export function trendStats(points: TrendPoint[], id: string) {
  let total = 0;
  let peak = 0;
  for (const point of points) {
    const count = countAt(point, id);
    total += count;
    peak = Math.max(peak, count);
  }
  return { total, peak };
}

export function countAt(point: TrendPoint, id: string) {
  return Object.hasOwn(point.counts, id) ? point.counts[id] : 0;
}
