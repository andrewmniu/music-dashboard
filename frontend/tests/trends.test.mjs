import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
after(() => server.close());
const { bucketFor, completeTrendPoints, normalizeSeries, seriesURL } =
  await server.ssrLoadModule("/src/lib/trendData.ts");

test("trend buckets use inclusive day counts at both cutoffs", () => {
  const start = "2026-01-01";
  assert.equal(bucketFor(start, "2026-02-14"), "day");
  assert.equal(bucketFor(start, "2026-02-15"), "week");
  assert.equal(bucketFor(start, "2026-10-27"), "week");
  assert.equal(bucketFor(start, "2026-10-28"), "month");
});

test("rotation excludes partial and ongoing weeks, without inserting missing weeks", () => {
  const dates = ["2026-03-02", "2026-03-09", "2026-03-23", "2026-03-30"];
  const data = { bucket: "week", points: dates.map(date => ({ date, counts: { a: 0 } })) };
  const range = { start: "2026-03-03", end: "2026-04-05" };
  const bounds = { earliest: "2026-01-01", latest: "2026-04-05" };
  const result = completeTrendPoints(data, range, bounds, new Date(2026, 3, 3));
  assert.deepEqual(result.map(p => p.date), ["2026-03-09", "2026-03-23"]);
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
