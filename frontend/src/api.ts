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

/** Map track ids to thumbnail artwork URLs (null when none). */
export async function fetchArtwork(
  ids: string[],
): Promise<Record<string, string | null>> {
  if (ids.length === 0) return {};
  const res = await fetch(`/api/artwork?ids=${ids.join(",")}`);
  if (!res.ok) throw new Error(`Failed to load artwork (${res.status})`);
  return res.json();
}
