import type { DateRange } from "react-day-picker";
import { parseYMD } from "./format.ts";

export type DatePage = "artists" | "albums" | "favorites" | "history";

export const RANGE_PRESETS = [
  { id: "3m", label: "3 months", days: 90 },
  { id: "6m", label: "6 months", days: 183 },
  { id: "1y", label: "1 year", days: 365 },
  { id: "2y", label: "2 years", days: 730 },
  { id: "5y", label: "5 years", days: 1825 },
  { id: "all", label: "All time", days: null },
] as const;

export type RangePreset = (typeof RANGE_PRESETS)[number]["id"];

const pacificCalendar = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The Pacific calendar date represented as local midnight for the date picker. */
export function pacificToday(now = new Date()): Date {
  const parts = pacificCalendar.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value;
  return parseYMD(`${part("year")}-${part("month")}-${part("day")}`);
}

export function rangeForPreset(preset: RangePreset, today = pacificToday()): DateRange | undefined {
  const days = RANGE_PRESETS.find(({ id }) => id === preset)?.days;
  if (days == null) return undefined;
  const from = new Date(today);
  from.setDate(from.getDate() - days);
  return { from, to: today };
}

export function savedPreset(page: DatePage): RangePreset | undefined {
  try {
    const value = localStorage.getItem(`music-dashboard:default-range:${page}`);
    return RANGE_PRESETS.find(({ id }) => id === value)?.id;
  } catch {
    return undefined;
  }
}

/** Returns false when the browser does not allow local preferences. */
export function setSavedPreset(page: DatePage, preset: RangePreset | undefined): boolean {
  try {
    const key = `music-dashboard:default-range:${page}`;
    if (preset === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, preset);
    return true;
  } catch {
    return false;
  }
}

export function defaultRange(page: DatePage, today = pacificToday()): DateRange | undefined {
  if (page === "history") return undefined;
  if (page === "artists" || page === "albums") return rangeForPreset("6m", today);
  return rangeForPreset(savedPreset(page) ?? "6m", today);
}
