import {
  albumTrendsURL,
  artistTrendsURL,
  type ArtistList,
  type ArtistTrends,
  fetchTopAlbums,
  fetchTopArtists,
  searchAlbums,
  searchArtists,
  type AlbumTrendItem,
  type Bucket,
} from "../api";
import { toYMD } from "./format";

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

export function completeTrendPoints(
  data: TrendData,
  range: TrendRange,
  bounds: { earliest: string; latest: string },
  today: Date,
) {
  const todayYmd = toYMD(today);
  const begin = range.start && range.start > bounds.earliest ? range.start : bounds.earliest;
  const end = range.end && range.end < bounds.latest ? range.end : bounds.latest;

  // Only consider returned dates. A gap outside the chart's first or last
  // bucket may represent missing coverage, so don't synthesize a denominator.
  return data.points.filter(({ date }) => {
    if (date < begin) return false;
    const next = new Date(dateMs(date));
    if (data.bucket === "month") {
      next.setUTCMonth(next.getUTCMonth() + 1);
    } else {
      next.setUTCDate(next.getUTCDate() + (data.bucket === "week" ? 7 : 1));
    }
    const lastDay = new Date(next.getTime() - DAY_MS).toISOString().slice(0, 10);
    return lastDay <= end && lastDay < todayYmd;
  });
}

export function countAt(point: TrendPoint, id: string) {
  return Object.hasOwn(point.counts, id) ? point.counts[id] : 0;
}
