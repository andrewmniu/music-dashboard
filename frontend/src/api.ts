export interface Track {
  id: string;
  name: string | null;
  album: string | null;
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

export async function fetchHistory(query: HistoryQuery = {}): Promise<HistoryPage> {
  const p = new URLSearchParams();
  p.set("page", String(query.page ?? 1));
  p.set("per_page", String(query.perPage ?? 50));
  if (query.start) p.set("start", query.start);
  if (query.end) p.set("end", query.end);
  if (query.q) p.set("q", query.q);
  const res = await fetch(`/api/history?${p.toString()}`);
  if (!res.ok) throw new Error(`Failed to load history (${res.status})`);
  return res.json();
}

export interface Bounds {
  earliest: string; // YYYY-MM-DD (local)
  latest: string; // YYYY-MM-DD (local)
}

export async function fetchBounds(): Promise<Bounds> {
  const res = await fetch("/api/history/bounds");
  if (!res.ok) throw new Error(`Failed to load bounds (${res.status})`);
  return res.json();
}

export type Bucket = "day" | "week" | "month";

export interface ArtistTrends {
  artists: string[]; // series shown, ranked by total plays in range (desc)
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

export async function fetchArtistTrends(
  query: TrendsQuery = {},
): Promise<ArtistTrends> {
  const p = new URLSearchParams();
  if (query.start) p.set("start", query.start);
  if (query.end) p.set("end", query.end);
  if (query.limit) p.set("limit", String(query.limit));
  if (query.artists?.length) query.artists.forEach((a) => p.append("artists", a));
  if (query.bucket) p.set("bucket", query.bucket);
  const res = await fetch(`/api/artists/trends?${p.toString()}`);
  if (!res.ok) throw new Error(`Failed to load artist trends (${res.status})`);
  return res.json();
}

export async function fetchTopArtists(
  query: { start?: string; end?: string; limit?: number; bucket?: Bucket } = {},
): Promise<string[]> {
  const p = new URLSearchParams();
  if (query.start) p.set("start", query.start);
  if (query.end) p.set("end", query.end);
  if (query.limit) p.set("limit", String(query.limit));
  if (query.bucket) p.set("bucket", query.bucket);
  const res = await fetch(`/api/artists/top?${p.toString()}`);
  if (!res.ok) throw new Error(`Failed to load top artists (${res.status})`);
  return (await res.json()).artists;
}

export async function searchArtists(q: string): Promise<string[]> {
  const res = await fetch(`/api/artists/search?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`Failed to search artists (${res.status})`);
  return (await res.json()).artists;
}

export interface ArtistDetailData {
  name: string;
  total_plays: number;
  first_play: { played_at: string; track: string; album: string };
  last_play: { played_at: string; track: string; album: string };
  prime: { bucket_start: string; plays: number };
  top_tracks: { name: string; plays: number }[];
  top_albums: { name: string; plays: number }[];
}

export async function fetchArtistDetail(name: string): Promise<ArtistDetailData> {
  const res = await fetch(`/api/artist/${encodeURIComponent(name)}`);
  if (!res.ok) throw new Error(`Artist not found (${res.status})`);
  return res.json();
}

/** Map track ids to thumbnail artwork URLs (null when none). */
export async function fetchArtwork(
  ids: string[],
): Promise<Record<string, string | null>> {
  if (ids.length === 0) return {};
  const res = await fetch(`/api/artwork?ids=${ids.join(",")}`);
  if (!res.ok) throw new Error(`Failed to load artwork (${res.status})`);
  return res.json();
}
