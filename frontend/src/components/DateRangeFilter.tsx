import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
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
  if (!range?.from) return "Custom dates";
  if (!range.to) return label.format(range.from);
  return `${label.format(range.from)} – ${label.format(range.to)}`;
}

export function DateRangeFilter({ value, onChange, earliest, latest }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>();
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const panel = popover.current;
    if (!open || !panel) return;
    function fitToViewport() {
      if (!panel) return;
      panel.style.marginLeft = "0";
      const right = panel.getBoundingClientRect().right;
      const overflow = right - document.documentElement.clientWidth + 12;
      if (overflow > 0) panel.style.marginLeft = `${-overflow}px`;
    }
    fitToViewport();
    window.addEventListener("resize", fitToViewport);
    return () => window.removeEventListener("resize", fitToViewport);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(event: PointerEvent) {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative flex max-w-full flex-wrap items-center gap-1" ref={ref}>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Custom date range: ${labelFor(value)}`}
        className="control"
        onClick={() => {
          setDraft(undefined);
          setOpen((current) => !current);
        }}
      >
        {labelFor(value)}
      </button>
      {value?.from && (
        <button
          type="button"
          className="control"
          aria-label="Clear date range"
          onClick={() => {
            setOpen(false);
            setDraft(undefined);
            onChange(undefined);
            trigger.current?.focus();
          }}
        >
          ×
        </button>
      )}

      {open && (
        <div
          id={id}
          ref={popover}
          className="surface absolute left-0 top-full z-30 mt-2 max-w-[calc(100vw-2rem)] rounded-lg border p-2 shadow-lg"
          style={{ backgroundColor: "var(--panel)", borderColor: "var(--line)" }}
        >
          <DayPicker
            mode="range"
            selected={draft}
            initialFocus
            onSelect={(range) => {
              if (range?.from && !range.to) {
                setDraft(range);
                return;
              }
              setDraft(undefined);
              setOpen(false);
              onChange(range);
              trigger.current?.focus();
            }}
            captionLayout="dropdown-buttons"
            fromDate={earliest}
            toDate={latest}
            disabled={{ before: earliest, after: latest }}
            defaultMonth={value?.from && value.from >= earliest ? value.from : latest}
          />
        </div>
      )}
    </div>
  );
}
