import { useState } from "react";
import type { DateRange } from "react-day-picker";
import {
  defaultRange,
  pacificToday,
  RANGE_PRESETS,
  rangeForPreset,
  savedPreset,
  setSavedPreset,
  type DatePage,
} from "../lib/dates";
import { toYMD } from "../lib/format";
import { DateRangeFilter } from "./DateRangeFilter";

interface Props {
  page?: DatePage;
  value: DateRange | undefined;
  onChange: (value: DateRange | undefined) => void;
  earliest?: Date;
  latest?: Date;
}

function matchingPreset(value: DateRange | undefined, end: Date) {
  if (!value?.from && !value?.to) return "all";
  if (!value.from || !value.to || toYMD(value.to) !== toYMD(end)) return undefined;
  const start = toYMD(value.from);
  return RANGE_PRESETS.find(({ id }) => {
    const from = rangeForPreset(id, end)?.from;
    return from && toYMD(from) === start;
  })?.id;
}

export function RangeControls({ page, value, onChange, earliest, latest }: Props) {
  const [notice, setNotice] = useState("");
  const [preferred, setPreferred] = useState(() => page && savedPreset(page));
  const today = latest ?? pacificToday();
  const preset = matchingPreset(value, today);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <select
        className="control shrink-0"
        aria-label="Date range preset"
        value={preset ?? "custom"}
        onChange={(event) => {
          const next = RANGE_PRESETS.find(({ id }) => id === event.target.value);
          if (next) {
            setNotice("");
            onChange(rangeForPreset(next.id, today));
          }
        }}
      >
        <option value="custom" disabled>Custom range</option>
        {RANGE_PRESETS.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}
      </select>
      <DateRangeFilter
        value={value}
        onChange={(next) => {
          setNotice("");
          onChange(next);
        }}
        earliest={earliest ?? new Date(1970, 0, 1)}
        latest={today}
      />
      {page && (
        <>
          <button
            className="control disabled:opacity-45"
            type="button"
            disabled={!preset || preset === preferred}
            onClick={() => {
              if (preset && setSavedPreset(page, preset)) {
                setPreferred(preset);
                setNotice("Default saved.");
              } else {
                setNotice("This browser could not save the default.");
              }
            }}
          >
            Make default
          </button>
          {preferred && (
            <button
              className="control"
              type="button"
              onClick={() => {
                if (setSavedPreset(page, undefined)) {
                  setPreferred(undefined);
                  setNotice("Default reset.");
                  onChange(defaultRange(page));
                } else {
                  setNotice("This browser could not reset the default.");
                }
              }}
            >
              Reset default
            </button>
          )}
        </>
      )}
      {notice && <span role="status" className="text-xs" style={{ color: "var(--muted)" }}>{notice}</span>}
    </div>
  );
}
