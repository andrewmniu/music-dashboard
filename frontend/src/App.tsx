import { useEffect, useMemo, useState } from "react";
import { Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  Button,
  Card,
  Flex,
  Tab,
  TabGroup,
  TabList,
  Text,
  Title,
} from "@tremor/react";
import type { DateRange } from "react-day-picker";
import {
  fetchArtwork,
  fetchBounds,
  fetchHistory,
  type HistoryPage,
} from "./api";
import { HistoryList } from "./components/HistoryList";
import { ArtistTrends } from "./components/ArtistTrends";
import { ArtistDetail } from "./components/ArtistDetail";
import { TrackDetail } from "./components/TrackDetail";
import { AlbumDetail } from "./components/AlbumDetail";
import { Favorites } from "./components/Favorites";
import { DateRangeFilter } from "./components/DateRangeFilter";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { countLabel, formatCount, parseYMD, toYMD } from "./lib/format";

function PageJump({
  page,
  pages,
  disabled,
  onJump,
}: {
  page: number;
  pages: number;
  disabled: boolean;
  onJump: (p: number) => void;
}) {
  const [val, setVal] = useState(String(page));
  useEffect(() => setVal(String(page)), [page]);

  function commit() {
    const n = Math.min(pages, Math.max(1, parseInt(val, 10) || 1));
    onJump(n);
    setVal(String(n));
  }

  return (
    <div className="flex items-center gap-2 text-tremor-default text-tremor-content dark:text-dark-tremor-content">
      <span>Page</span>
      <input
        type="number"
        min={1}
        max={pages}
        value={val}
        disabled={disabled}
        onChange={(e) => setVal(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className="w-16 rounded-tremor-small border border-tremor-border bg-tremor-background px-2 py-1 text-center tabular-nums text-tremor-content-strong dark:border-dark-tremor-border dark:bg-dark-tremor-background dark:text-dark-tremor-content-strong"
      />
      <span>of {formatCount(pages)}</span>
    </div>
  );
}

function ArtistDetailRoute() {
  const { name } = useParams<{ name: string }>();
  return <ArtistDetail name={decodeURIComponent(name ?? "")} />;
}

function TrackDetailRoute() {
  const { id } = useParams<{ id: string }>();
  return <TrackDetail spotifyId={id ?? ""} />;
}

function AlbumDetailRoute() {
  const { id } = useParams<{ id: string }>();
  return <AlbumDetail spotifyId={id ?? ""} />;
}

function MainLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const tab = location.pathname === "/artists" ? "artists"
            : location.pathname === "/favorites" ? "favorites"
            : "history";

  const [page, setPage] = useState(1);
  const [range, setRange] = useState<DateRange | undefined>();
  const [bounds, setBounds] = useState<{ earliest: Date; latest: Date } | null>(null);
  const [data, setData] = useState<HistoryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [artwork, setArtwork] = useState<Record<string, string | null>>({});

  const today = useMemo(() => new Date(), []);
  const start = range?.from ? toYMD(range.from) : undefined;
  const end = range?.to ? toYMD(range.to) : undefined;

  useEffect(() => {
    fetchBounds()
      .then((b) =>
        setBounds({ earliest: parseYMD(b.earliest), latest: parseYMD(b.latest) }),
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    setPage(1);
  }, [start, end]);

  useEffect(() => {
    if (tab !== "history") return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchHistory({ page, start, end })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [tab, page, start, end]);

  useEffect(() => {
    if (!data) return;
    const need = data.items.map((p) => p.track.id).filter((id) => !(id in artwork));
    if (need.length === 0) return;
    fetchArtwork(need)
      .then((map) => setArtwork((prev) => ({ ...prev, ...map })))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  return (
    <main className="mx-auto max-w-4xl p-6">
      <Title>Listening dashboard</Title>
      <Text className="mb-4">
        {tab === "history" && data ? countLabel(data.total, "play") : " "}
      </Text>

      <TabGroup
        index={tab === "history" ? 0 : tab === "artists" ? 1 : 2}
        onIndexChange={(i) => navigate(i === 0 ? "/history" : i === 1 ? "/artists" : "/favorites")}
      >
        <TabList className="mb-4">
          <Tab>History</Tab>
          <Tab>Artists</Tab>
          <Tab>Favorites</Tab>
        </TabList>
      </TabGroup>

      {(tab === "history" || tab === "favorites") && (
        <Flex justifyContent="start" className="mb-4">
          {bounds && (
            <DateRangeFilter
              value={range}
              onChange={setRange}
              earliest={bounds.earliest}
              latest={today}
            />
          )}
        </Flex>
      )}

      {tab === "artists" && (
        <Card>
          <ArtistTrends />
        </Card>
      )}

      {tab === "favorites" && <Favorites range={range} />}

      {tab === "history" && (
        <Card>
          {error && <Text className="text-red-500">{error}</Text>}
          {data && data.items.length === 0 && !loading && (
            <Text className="py-8 text-center text-tremor-content-subtle dark:text-dark-tremor-content-subtle">
              No plays in this range.
            </Text>
          )}
          {data && data.items.length > 0 && (
            <HistoryList plays={data.items} artwork={artwork} />
          )}
          {data && data.pages > 1 && (
            <Flex justifyContent="between" alignItems="center" className="mt-4 gap-2">
              <div className="flex gap-2">
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage(1)}
                >
                  « First
                </Button>
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  ‹ Prev
                </Button>
              </div>
              <PageJump
                page={page}
                pages={data.pages}
                disabled={loading}
                onJump={setPage}
              />
              <div className="flex gap-2">
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={page >= data.pages || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next ›
                </Button>
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={page >= data.pages || loading}
                  onClick={() => setPage(data.pages)}
                >
                  Last »
                </Button>
              </div>
            </Flex>
          )}
        </Card>
      )}
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/artist/:name"
        element={<ErrorBoundary><ArtistDetailRoute /></ErrorBoundary>}
      />
      <Route
        path="/track/:id"
        element={<ErrorBoundary><TrackDetailRoute /></ErrorBoundary>}
      />
      <Route
        path="/album/:id"
        element={<ErrorBoundary><AlbumDetailRoute /></ErrorBoundary>}
      />
      {/* Favorites renders counts too, so the catch-all needs the boundary. */}
      <Route path="*" element={<ErrorBoundary><MainLayout /></ErrorBoundary>} />
    </Routes>
  );
}
