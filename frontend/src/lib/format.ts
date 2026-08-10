// played_at is stored in UTC; absolute times render in the current local zone.
const absFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatAbsolute(iso: string): string {
  return absFmt.format(new Date(iso));
}

/**
 * Relative time: minutes up to an hour, hours up to a day, then absolute
 * date + time.
 */
export function formatPlayedAt(iso: string, now: number = Date.now()): string {
  const diffMin = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return formatAbsolute(iso);
}

/**
 * Group-separated count for display. Tolerates a missing value — an API/UI
 * version skew can leave a count field undefined, and that should degrade to
 * a dash rather than throw out of the render.
 */
export function formatCount(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? n.toLocaleString() : "—";
}

/**
 * "1 track play" / "52 track plays" — thousands-separated, singular-aware, and
 * missing-tolerant on the same terms as formatCount ("— track plays").
 */
export function countLabel(n: number | null | undefined, noun: string): string {
  return `${formatCount(n)} ${noun}${n === 1 ? "" : "s"}`;
}

/** Local YYYY-MM-DD (no timezone shift), for date-filter query params. */
export function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Parse YYYY-MM-DD as a local date (avoids the UTC shift of new Date(str)). */
export function parseYMD(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
