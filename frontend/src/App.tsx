import { useEffect, useState } from "react";
import {
  Button,
  Card,
  DateRangePicker,
  type DateRangePickerValue,
  Flex,
  Text,
  TextInput,
  Title,
} from "@tremor/react";
import { fetchArtwork, fetchHistory, type HistoryPage } from "./api";
import { HistoryList } from "./components/HistoryList";
import { toYMD } from "./lib/format";

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function App() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [range, setRange] = useState<DateRangePickerValue>({});
  const debouncedSearch = useDebounced(search, 300);

  const [data, setData] = useState<HistoryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [artwork, setArtwork] = useState<Record<string, string | null>>({});

  const start = range.from ? toYMD(range.from) : undefined;
  const end = range.to ? toYMD(range.to) : undefined;

  // Reset to page 1 whenever the filters change.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, start, end]);

  // Load a page of history.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchHistory({ page, q: debouncedSearch || undefined, start, end })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [page, debouncedSearch, start, end]);

  // Fill in artwork for any track ids we haven't fetched yet (best-effort).
  useEffect(() => {
    if (!data) return;
    const need = data.items
      .map((p) => p.track.id)
      .filter((id) => !(id in artwork));
    if (need.length === 0) return;
    fetchArtwork(need)
      .then((map) => setArtwork((prev) => ({ ...prev, ...map })))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  return (
    <main className="mx-auto max-w-4xl p-6">
      <Title>Listening history</Title>
      <Text className="mb-4">
        {data ? `${data.total.toLocaleString()} plays` : " "}
      </Text>

      <Flex justifyContent="start" className="mb-4 gap-3">
        <TextInput
          placeholder="Search track, artist, or album…"
          value={search}
          onValueChange={setSearch}
          className="max-w-xs"
        />
        <DateRangePicker
          value={range}
          onValueChange={setRange}
          enableSelect={false}
          className="max-w-xs"
        />
      </Flex>

      <Card>
        {error && <Text className="text-red-500">{error}</Text>}
        {data && data.items.length === 0 && !loading && (
          <Text className="py-8 text-center text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
            No plays match your filters.
          </Text>
        )}
        {data && data.items.length > 0 && (
          <HistoryList plays={data.items} artwork={artwork} />
        )}
        {data && data.pages > 1 && (
          <Flex justifyContent="between" alignItems="center" className="mt-4">
            <Button
              variant="secondary"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Text>
              Page {data.page.toLocaleString()} of {data.pages.toLocaleString()}
            </Text>
            <Button
              variant="secondary"
              disabled={page >= data.pages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </Flex>
        )}
      </Card>
    </main>
  );
}
