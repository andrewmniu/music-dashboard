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

export async function fetchHistory(page = 1, perPage = 50): Promise<HistoryPage> {
  const res = await fetch(`/api/history?page=${page}&per_page=${perPage}`);
  if (!res.ok) throw new Error(`Failed to load history (${res.status})`);
  return res.json();
}
