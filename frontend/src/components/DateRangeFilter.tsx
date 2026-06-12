import { useEffect, useRef, useState } from "react";
import { DayPicker, type DateRange } from "react-day-picker";
import "react-day-picker/dist/style.css";

interface Props {
  value: DateRange | undefined;
  onChange: (range: DateRange | undefined) => void;
  earliest: Date;
  latest: Date;
}

const label = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function labelFor(range: DateRange | undefined): string {
  if (!range?.from) return "Select range";
  if (!range.to) return label.format(range.from);
  return `${label.format(range.from)} – ${label.format(range.to)}`;
}

export function DateRangeFilter({ value, onChange, earliest, latest }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-tremor-default border border-tremor-border bg-tremor-background px-3 py-2 text-tremor-default text-tremor-content-emphasis shadow-tremor-input hover:bg-tremor-background-muted dark:border-dark-tremor-border dark:bg-dark-tremor-background dark:text-dark-tremor-content-emphasis dark:hover:bg-dark-tremor-background-muted"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-5 w-5 text-tremor-content-subtle dark:text-dark-tremor-content-subtle"
        >
          <path
            fillRule="evenodd"
            d="M5.75 2a.75.75 0 0 1 .75.75V4h7V2.75a.75.75 0 0 1 1.5 0V4h.25A2.75 2.75 0 0 1 18 6.75v8.5A2.75 2.75 0 0 1 15.25 18H4.75A2.75 2.75 0 0 1 2 15.25v-8.5A2.75 2.75 0 0 1 4.75 4H5V2.75A.75.75 0 0 1 5.75 2Zm-1 5.5c-.69 0-1.25.56-1.25 1.25v6.5c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25v-6.5c0-.69-.56-1.25-1.25-1.25H4.75Z"
            clipRule="evenodd"
          />
        </svg>
        <span>{labelFor(value)}</span>
        {value?.from && (
          <span
            role="button"
            aria-label="Clear date range"
            onClick={(e) => {
              e.stopPropagation();
              onChange(undefined);
            }}
            className="ml-1 text-tremor-content-subtle hover:text-tremor-content-emphasis dark:text-dark-tremor-content-subtle dark:hover:text-dark-tremor-content-emphasis"
          >
            ✕
          </span>
        )}
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-2 rounded-tremor-default border border-tremor-border bg-tremor-background p-2 shadow-tremor-dropdown dark:border-dark-tremor-border dark:bg-dark-tremor-background">
          <DayPicker
            mode="range"
            selected={value}
            onSelect={onChange}
            captionLayout="dropdown-buttons"
            fromDate={earliest}
            toDate={latest}
            disabled={{ before: earliest, after: latest }}
            defaultMonth={value?.from ?? latest}
          />
        </div>
      )}
    </div>
  );
}
