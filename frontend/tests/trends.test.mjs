import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
after(() => server.close());
const { bucketFor, trendStats, normalizeSeries, seriesURL, seriesIdsForRequest, loadTrendSeries } =
  await server.ssrLoadModule("/src/lib/trendData.ts");

test("removing chart lines reuses a loaded request only for the same range and known IDs", () => {
  const ids = ["a", "b", "c"];
  const loaded = { range: "six months", ids };
  assert.equal(seriesIdsForRequest(["a", "c"], loaded.range, loaded), ids);
  assert.equal(seriesIdsForRequest(["c"], loaded.range, loaded), ids);
  assert.deepEqual(seriesIdsForRequest(["c"], "one year", loaded), ["c"]);
  assert.deepEqual(seriesIdsForRequest(["c", "d"], loaded.range, loaded), ["c", "d"]);
  assert.deepEqual(seriesIdsForRequest(["c"], loaded.range), ["c"]);
});

test("adding an artist fetches just the new line and joins different date spans by bucket", async (t) => {
  const query = { start: "2026-05-01", end: "2026-05-10", bucket: "day" };
  const base = {
    bucket: "day", image_urls: { A: "a.jpg" },
    points: [
      { date: "2026-05-02", counts: { A: 4 } },
      { date: "2026-05-03", counts: { A: 1 } },
    ],
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    return Response.json({
      artists: ["B"], bucket: "day", image_urls: { B: "b.jpg" },
      dates: ["2026-05-01", "2026-05-02"], points: [{ B: 5 }, { B: 2 }],
    });
  });
  const data = await loadTrendSeries("artists", query, ["A", "B"], { ids: ["A"], data: base });
  assert.deepEqual(calls, [seriesURL("artists", query, ["B"])]);
  assert.deepEqual(data.points, [
    { date: "2026-05-01", counts: { B: 5 } },
    { date: "2026-05-02", counts: { A: 4, B: 2 } },
    { date: "2026-05-03", counts: { A: 1 } },
  ]);
  assert.deepEqual(data.image_urls, { A: "a.jpg", B: "b.jpg" });
  assert.deepEqual(base.points[0].counts, { A: 4 });
});

test("disjoint series use the combined response rather than inventing missing periods", async (t) => {
  const query = { start: "2026-01-01", end: "2026-03-31", bucket: "month" };
  const base = { bucket: "month", points: [{ date: "2026-01-01", counts: { a: 1 } }] };
  const extra = { bucket: "month", points: [{ date: "2026-03-01", counts: { b: 3 } }] };
  const full = { bucket: "month", points: [
    ...base.points, { date: "2026-02-01", counts: { a: 0, b: 0 } }, ...extra.points,
  ] };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    return Response.json(calls.length === 1 ? extra : full);
  });
  const data = await loadTrendSeries("albums", query, ["a", "b"], { ids: ["a"], data: base });
  assert.deepEqual(calls, [seriesURL("albums", query, ["b"]), seriesURL("albums", query, ["a", "b"])]);
  assert.deepEqual(data, full);
});

test("trend buckets use inclusive day counts at both cutoffs", () => {
  const start = "2026-01-01";
  assert.equal(bucketFor(start, "2026-02-14"), "day");
  assert.equal(bucketFor(start, "2026-02-15"), "week");
  assert.equal(bucketFor(start, "2026-10-27"), "week");
  assert.equal(bucketFor(start, "2026-10-28"), "month");
});

test("card totals and peaks include partial first and last periods and missing series count as zero", () => {
  const points = [
    { date: "2026-03-02", counts: { a: 5 } },
    { date: "2026-03-09", counts: { a: 2, b: 3 } },
    { date: "2026-03-23", counts: { b: 1 } },
    { date: "2026-03-30", counts: { a: 7 } },
  ];
  assert.deepEqual(trendStats(points, "a"), { total: 14, peak: 7 });
  assert.deepEqual(trendStats(points, "b"), { total: 4, peak: 3 });
  assert.deepEqual(trendStats(points, "constructor"), { total: 0, peak: 0 });
  assert.deepEqual(trendStats([], "a"), { total: 0, peak: 0 });
});

test("chart cache keys separate mode, dates, bucket and identities", () => {
  const query = { start: "2026-01-01", end: "2026-01-31", bucket: "day" };
  const url = seriesURL("albums", query, ["a", "b"]);
  for (const other of [
    seriesURL("albums", query, ["a"]),
    seriesURL("albums", { ...query, bucket: "week" }, ["a", "b"]),
    seriesURL("albums", { ...query, end: "2026-01-30" }, ["a", "b"]),
    seriesURL("artists", query, ["a", "b"]),
  ]) assert.notEqual(other, url);
  const album = { bucket: "day", points: [{ date: query.start, counts: { a: 2, b: 1 } }] };
  assert.equal(normalizeSeries(album), album);
  assert.deepEqual(normalizeSeries({
    bucket: "day", artists: ["a", "b"], dates: [query.start], points: [{ a: 2, b: 1 }],
  }), album);
});

test("artist suggestions and search match images by name, not rank or object prototype", async (t) => {
  const { suggestSeries, searchSeries } = await server.ssrLoadModule("/src/lib/trendData.ts");
  const image = "https://example.invalid/portrait.jpg";
  const payload = {
    artists: ["Unpictured", "A & B", "constructor"],
    image_urls: { "A & B": image },
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    return Response.json(payload);
  });
  const expected = [
    { id: "Unpictured", name: "Unpictured", image: null },
    { id: "A & B", name: "A & B", image },
    { id: "constructor", name: "constructor", image: null },
  ];
  assert.deepEqual(await suggestSeries("artists", { bucket: "week" }, 5), expected);
  assert.deepEqual(await searchSeries("artists", "A & B", {}), expected);
  assert.deepEqual(calls, ["/api/artists/top?limit=5&bucket=week", "/api/artists/search?q=A%20%26%20B"]);
  const data = normalizeSeries({
    ...payload, bucket: "week", dates: ["2026-02-09"], points: [{ "A & B": 7 }],
  });
  assert.deepEqual(data.image_urls, payload.image_urls);
  assert.equal(data.points[0].counts["A & B"], 7);
});
