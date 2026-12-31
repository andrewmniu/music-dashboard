import { useCallback, useLayoutEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { useLocation } from "react-router-dom";

const PREFIX = "music-dashboard:tab:";
const memory = new Map<string, string>();

function read<T>(key: string): T | undefined {
  let json = memory.get(key);
  try {
    json ??= sessionStorage.getItem(PREFIX + key) ?? undefined;
  } catch {
    // Tab memory remains available when the browser disables storage.
  }
  if (!json) return undefined;
  try {
    return JSON.parse(json, (_key, value: unknown) => {
      if (typeof value === "object" && value !== null &&
        "$dashboardDate" in value && typeof value.$dashboardDate === "string") {
        return new Date(value.$dashboardDate);
      }
      return value;
    }) as T;
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown) {
  const json = JSON.stringify(value, function (
    this: Record<string, unknown>, name: string, item: unknown,
  ) {
    const original = this[name];
    return original instanceof Date ? { $dashboardDate: original.toISOString() } : item;
  });
  memory.set(key, json);
  try {
    sessionStorage.setItem(PREFIX + key, json);
  } catch {
    // Preserve the current tab experience even when storage is unavailable.
  }
}

interface Stored<T> { value: T }
interface View<T> extends Stored<T> { key: string }

export function useViewState<T>(
  scope: string,
  initial: T | (() => T),
  { restoreLast = true } = {},
): [T, Dispatch<SetStateAction<T>>] {
  const location = useLocation();
  const lastKey = `view:last:${scope}`;
  const key = `view:entry:${JSON.stringify([location.key, location.pathname, scope])}`;
  const initialize = (): View<T> => {
    const stored = read<Stored<T>>(key) ?? (restoreLast ? read<Stored<T>>(lastKey) : undefined);
    return { key, value: stored ? stored.value : typeof initial === "function" ? (initial as () => T)() : initial };
  };
  const [stored, setStored] = useState(initialize);
  let current = stored;
  if (stored.key !== key) {
    current = initialize();
    setStored(current);
  }

  useLayoutEffect(() => {
    const snapshot = { value: current.value };
    write(key, snapshot);
    write(lastKey, snapshot);
  }, [current, key, lastKey]);

  const update = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    setStored((previous) => {
      if (previous.key !== key) return previous;
      const value = typeof next === "function" ? (next as (value: T) => T)(previous.value) : next;
      return Object.is(value, previous.value) ? previous : { key, value };
    });
  }, [key]);

  return [current.value, update];
}

type ScrollSnapshot = { y: number; rows: Record<string, number> };
const ROW_SELECTOR = "[data-scroll-key]";

export function ScrollRestoration() {
  const location = useLocation();
  const key = `scroll:${JSON.stringify([location.key, location.pathname])}`;

  useLayoutEffect(() => {
    const oldMode = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => { window.history.scrollRestoration = oldMode; };
  }, []);

  useLayoutEffect(() => {
    const target = read<ScrollSnapshot>(key);
    const snapshot = target ?? { y: 0, rows: {} };
    let restoring = Boolean(target);
    let frame = 0;
    let timeout = 0;

    const record = (event: Event) => {
      if (restoring) return;
      if (event.target instanceof HTMLElement && event.target.dataset.scrollKey) {
        snapshot.rows[event.target.dataset.scrollKey] = event.target.scrollLeft;
      } else if (event.target === document) {
        snapshot.y = window.scrollY;
      }
    };
    const save = () => write(key, snapshot);
    const observer = new ResizeObserver(queueRestore);
    const mutations = new MutationObserver(queueRestore);
    const stop = () => {
      restoring = false;
      observer.disconnect();
      mutations.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };

    function restore(allowClamp = false) {
      frame = 0;
      if (!target || !restoring) return;
      const matches = new Map<string, HTMLElement>();
      document.querySelectorAll<HTMLElement>(ROW_SELECTOR).forEach((row) => {
        const id = row.dataset.scrollKey;
        if (id) matches.set(id, row);
      });
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      const rowsReady = Object.entries(target.rows).every(([id, offset]) => {
        const row = matches.get(id);
        if (row) observer.observe(row);
        return offset === 0 || (row && row.scrollWidth - row.clientWidth >= offset - 1);
      });
      if (!allowClamp && (maxY < target.y - 1 || !rowsReady)) return;
      window.scrollTo({ top: target.y, behavior: "instant" });
      for (const [id, offset] of Object.entries(target.rows)) {
        matches.get(id)?.scrollTo({ left: offset, behavior: "instant" });
      }
      stop();
    }

    function queueRestore() {
      if (restoring && !frame) frame = requestAnimationFrame(() => restore());
    }

    const cancelForKey = (event: KeyboardEvent) => {
      if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) {
        stop();
      }
    };

    if (restoring) {
      observer.observe(document.body);
      mutations.observe(document.body, { childList: true, subtree: true });
      queueRestore();
      timeout = window.setTimeout(() => restore(true), 10_000);
    } else {
      window.scrollTo({ top: 0, behavior: "instant" });
    }

    document.addEventListener("scroll", record, { capture: true, passive: true });
    window.addEventListener("pagehide", save);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchmove", stop, { passive: true });
    window.addEventListener("keydown", cancelForKey);
    return () => {
      stop();
      save();
      document.removeEventListener("scroll", record, true);
      window.removeEventListener("pagehide", save);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
      window.removeEventListener("keydown", cancelForKey);
    };
  }, [key]);

  return null;
}
