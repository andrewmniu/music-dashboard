import { cached, peek as peekJSON } from "./lib/cache";
export { peekJSON };

/** Shared read-through cache. Non-2xx responses never become successful entries. */
export function getJSON<T>(url: string): Promise<T> {
  return cached<T>(url, async () => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load data (${response.status})`);
    return response.json();
  });
}

export interface Track {
  id: string;         // track spotify_id
  name: string | null;
  album: string | null;
  album_id: string | null;  // album spotify_id
  artist: string | null;
}

export interface Play {
  played_at: string; // ISO 8601, UTC
  track: Track;
}

export interface HistoryPage {
  page: number;
  pages: number;
  total: number;
  items: Play[];
}

export interface HistoryQuery {
  page?: number;
  perPage?: number;
  start?: string; // YYYY-MM-DD (local)
  end?: string; // YYYY-MM-DD (local)
  q?: string;
}

export function historyURL(query: HistoryQuery = {}) {
  const p = new URLSearchParams();
  p.set("page", String(query.page ?? 1));
  p.set("per_page", String(query.perPage ?? 50));
  if (query.start) p.set("start", query.start);
  if (query.end) p.set("end", query.end);
  if (query.q) p.set("q", query.q);
  return `/api/history?${p.toString()}`;
}

export function fetchHistory(query: HistoryQuery = {}): Promise<HistoryPage> {
  return getJSON(historyURL(query));
}

export interface Bounds {
  earliest: string; // YYYY-MM-DD (local)
  latest: string; // YYYY-MM-DD (local)
}

export async function fetchBounds(): Promise<Bounds> {
  return getJSON("/api/history/bounds");
}

export type Bucket = "day" | "week" | "month";

export interface ArtistList {
  artists: string[];
  image_urls?: Record<string, string | null>;
}

export interface ArtistTrends extends ArtistList {
  bucket: Bucket;
  dates: string[]; // continuous bucket-start dates (YYYY-MM-DD)
  points: Array<Record<string, string | number>>; // { date, [artist]: plays }
}

export interface TrendsQuery {
  start?: string; // YYYY-MM-DD (local)
  end?: string; // YYYY-MM-DD (local)
  limit?: number;
  artists?: string[]; // explicit artists to plot (overrides top-N)
  bucket?: Bucket; // force granularity (else auto from span)
}

export function fetchArtistTrends(query: TrendsQuery = {}): Promise<ArtistTrends> {
  return getJSON(artistTrendsURL(query));
}

export function artistTrendsURL(
  query: TrendsQuery = {},
) {
  const p = new URLSearchParams();
  if (query.start) p.set("start", query.start);
  if (query.end) p.set("end", query.end);
  if (query.limit) p.set("limit", String(query.limit));
  if (query.artists?.length) query.artists.forEach((a) => p.append("artists", a));
  if (query.bucket) p.set("bucket", query.bucket);
  return `/api/artists/trends?${p.toString()}`;
}

export async function fetchTopArtists(
  query: { start?: string; end?: string; limit?: number; bucket?: Bucket } = {},
): Promise<ArtistList> {
  const p = new URLSearchParams();
  if (query.start) p.set("start", query.start);
  if (query.end) p.set("end", query.end);
  if (query.limit) p.set("limit", String(query.limit));
  if (query.bucket) p.set("bucket", query.bucket);
  return getJSON(`/api/artists/top?${p.toString()}`);
}

export async function searchArtists(q: string): Promise<ArtistList> {
  return getJSON(`/api/artists/search?q=${encodeURIComponent(q)}`);
}

export interface NameCount {
  album_image_url?: string | null;
  spotify_id: string;
  name: string;
  plays: number;
}

export interface AlbumCount {
  image_url?: string | null;
  spotify_id: string;
  name: string;
  listens: number;  // coverage-based album-listen count
  plays: number;    // raw individual track plays
}

export interface ArtistDetailData {
  image_url?: string | null;
  name: string;
  album_listens: number;  // coverage-based listens across this artist's albums
  total_plays: number;    // individual track plays
  first_play: { played_at: string; track: string; album: string };
  last_play: { played_at: string; track: string; album: string };
  prime: { bucket_start: string; plays: number };
  top_tracks: NameCount[];
  top_albums: AlbumCount[];  // ordered by listens desc, then plays desc
}

export async function fetchArtistDetail(name: string): Promise<ArtistDetailData> {
  return getJSON(`/api/artist/${encodeURIComponent(name)}`);
}

export interface SeriesPoint {
  date: string;
  plays: number;
}

export interface TrackDetailData {
  spotify_id: string;
  name: string;
  artist: string;
  album: string;
  album_spotify_id: string;
  album_image_url: string | null;
  album_listens: number;        // full album listens that included this track
  album_total_listens: number;  // full listens of the parent album, for context
  total_plays: number;          // individual track plays
  first_play: string;  // YYYY-MM-DD
  last_play: string;
  prime: { bucket_start: string; plays: number };
  bucket: string;
  series: SeriesPoint[];
}

export async function fetchTrackDetail(spotifyId: string): Promise<TrackDetailData> {
  return getJSON(`/api/track/${encodeURIComponent(spotifyId)}`);
}

export interface AlbumTrack {
  spotify_id: string;
  name: string;
  plays: number;
}

export interface ListenPoint {
  date: string;
  listens: number;
}

export interface AlbumDetailData {
  spotify_id: string;
  name: string;
  artist: string;
  image_url: string | null;
  release_date: string | null;
  total_tracks: number;
  total_plays: number;
  album_listens: number;  // coverage-based listen count
  first_play: { played_at: string; track: string };
  last_play: { played_at: string; track: string };
  prime: { bucket_start: string; plays: number };
  bucket: string;
  series: SeriesPoint[];
  tracks: AlbumTrack[];
  // Listen-based counterparts; null/empty when the album has no detected
  // listens, in which case the UI falls back to the play stats.
  first_listen: string | null;   // YYYY-MM-DD
  last_listen: string | null;
  listen_prime: { bucket_start: string; listens: number; plays: number } | null;
  listen_series: ListenPoint[];  // aligned to `series` buckets, 0-filled
}

export async function fetchAlbumDetail(spotifyId: string): Promise<AlbumDetailData> {
  return getJSON(`/api/album/${encodeURIComponent(spotifyId)}`);
}

export interface FavoriteArtist { name: string; plays: number; image_url?: string | null; }
export interface FavoriteTrack {
  spotify_id: string; name: string; artist: string;
  album_image_url: string | null; plays: number;
}
export interface FavoriteAlbum {
  spotify_id: string; name: string; artist: string;
  image_url: string | null; listens: number; track_plays: number;
}
export interface FavoritesData {
  top_artists: FavoriteArtist[];
  top_tracks: FavoriteTrack[];
  top_albums: FavoriteAlbum[];
}

export async function fetchFavorites(query: {
  start?: string; end?: string; limit?: number;
} = {}): Promise<FavoritesData> {
  const p = new URLSearchParams();
  if (query.start) p.set("start", query.start);
  if (query.end)   p.set("end",   query.end);
  if (query.limit) p.set("limit", String(query.limit));
  return getJSON(`/api/favorites?${p.toString()}`);
}

/** Map track ids to thumbnail artwork URLs (null when none). */
export async function fetchArtwork(
  ids: string[],
): Promise<Record<string, string | null>> {
  if (ids.length === 0) return {};
  return getJSON(`/api/artwork?ids=${ids.join(",")}`);
}

export interface AlbumTrendItem {
  spotify_id: string;
  name: string;
  artist: string;
  image_url: string | null;
}

export interface AlbumTrends {
  albums: AlbumTrendItem[];
  bucket: Bucket;
  dates: string[];
  points: Array<{ date: string; counts: Record<string, number> }>;
}

type AlbumTrendsQuery = Omit<TrendsQuery, "artists"> & { albums?: string[] };

function albumQuery(query: AlbumTrendsQuery) {
  const params = new URLSearchParams();
  if (query.start) params.set("start", query.start);
  if (query.end) params.set("end", query.end);
  if (query.limit) params.set("limit", String(query.limit));
  query.albums?.forEach((id) => params.append("albums", id));
  if (query.bucket) params.set("bucket", query.bucket);
  return params;
}

export function albumTrendsURL(query: AlbumTrendsQuery = {}) {
  return `/api/albums/trends?${albumQuery(query)}`;
}

export async function fetchTopAlbums(query: Omit<AlbumTrendsQuery, "albums"> = {}) {
  const result = await getJSON<{ albums: AlbumTrendItem[] }>(`/api/albums/top?${albumQuery(query)}`);
  return result.albums;
}

export async function searchAlbums(q: string, range: Pick<AlbumTrendsQuery, "start" | "end"> = {}) {
  const params = albumQuery(range);
  params.set("q", q);
  const result = await getJSON<{ albums: AlbumTrendItem[] }>(`/api/albums/search?${params}`);
  return result.albums;
}
