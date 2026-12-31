import assert from "node:assert/strict";
import { test } from "node:test";
import { cached, peek } from "../src/lib/cache.ts";
import {
  defaultRange,
  pacificToday,
  rangeForPreset,
  setSavedPreset,
} from "../src/lib/dates.ts";
import { toYMD } from "../src/lib/format.ts";

test("cache merges matching requests while preserving query boundaries", async () => {
  let calls = 0;
  let finish;
  const load = () => new Promise((resolve) => {
    calls += 1;
    finish = resolve;
  });
  const a = cached("/api/history?page=7&start=2026-01-01", load);
  const b = cached("/api/history?start=2026-01-01&page=7", load);
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(a, b);
  assert.equal(peek("/api/history?page=8&start=2026-01-01"), undefined);
  finish("page 7");
  assert.equal(await a, "page 7");
  assert.equal(await cached("/api/history?start=2026-01-01&page=7", load), "page 7");
  assert.equal(calls, 1);
});

test("stale matching data stays available across a failed refresh and can retry", async (t) => {
  const url = "/api/album/cache-test";
  let now = 0;
  t.mock.method(Date, "now", () => now);
  assert.equal(await cached(url, async () => "old"), "old");
  now = 5 * 60 * 1_000;
  const failed = cached(url, async () => { throw new Error("network error"); });
  assert.equal(peek(url), "old");
  await assert.rejects(failed, /network error/);
  assert.equal(peek(url), "old");
  assert.equal(await cached(url, async () => "new"), "new");
  assert.equal(peek(url), "new");
});

test("an old query resolving last cannot replace another query's data", async () => {
  let finish;
  const old = cached("/api/favorites/albums?page=4", () => new Promise((resolve) => {
    finish = resolve;
  }));
  assert.equal(await cached("/api/favorites/albums?page=3", async () => "page 3"), "page 3");
  finish("page 4");
  await old;
  assert.equal(peek("/api/favorites/albums?page=3"), "page 3");
});

test("result cache evicts the least recently used entry", async () => {
  await cached("/api/track/eviction-test", async () => 0);
  for (let i = 0; i < 128; i += 1) {
    await cached(`/api/track/eviction-test-${i}`, async () => i);
  }
  assert.equal(peek("/api/track/eviction-test"), undefined);
  assert.equal(peek("/api/track/eviction-test-127"), 127);
});

test("Pacific range endpoints use calendar dates and preserve the six-month convention", () => {
  const last = pacificToday(new Date("2026-12-30T07:59:59Z"));
  const next = pacificToday(new Date("2026-12-30T08:00:00Z"));
  assert.equal(toYMD(last), "2026-12-29");
  assert.equal(toYMD(next), "2026-12-30");
  const range = rangeForPreset("6m", next);
  assert.equal(toYMD(range.from), "2026-06-30");
  assert.equal(toYMD(range.to), "2026-12-30");
});

test("saved relative defaults apply per page, with History initially all time", (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  });
  assert.equal(defaultRange("history"), undefined);
  for (const page of ["artists", "albums"]) {
    values.set(`music-dashboard:default-range:${page}`, "1y");
    assert.deepEqual(defaultRange(page), rangeForPreset("6m"));
  }
  values.clear();
  assert.equal(setSavedPreset("history", "3m"), true);
  assert.deepEqual([...values.values()], ["3m"]);
  assert.deepEqual(defaultRange("history"), rangeForPreset("3m"));
  assert.deepEqual(defaultRange("favorites"), rangeForPreset("6m"));
  assert.equal(setSavedPreset("history", undefined), true);
  assert.equal(defaultRange("history"), undefined);
});
