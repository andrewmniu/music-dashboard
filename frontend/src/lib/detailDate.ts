import { parseYMD } from "./format";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });

export function detailDate(value: string | null | undefined, unit: "day" | "month" = "day") {
  if (!value) return "—";
  const date = parseYMD(value.slice(0, 10));
  return Number.isNaN(date.getTime()) ? "—" : (unit === "month" ? monthFmt : dateFmt).format(date);
}
