import { useEffect, useState } from "react";
import { Button, Card, Flex, Text, Title } from "@tremor/react";
import { fetchHistory, type HistoryPage } from "./api";
import { HistoryTable } from "./components/HistoryTable";

export default function App() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<HistoryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetchHistory(page, 50)
      .then(setData)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [page]);

  return (
    <main className="mx-auto max-w-5xl p-6">
      <Title>Listening history</Title>
      <Text className="mb-4">
        {data ? `${data.total.toLocaleString()} plays` : " "}
      </Text>

      <Card>
        {error && <Text className="text-red-500">{error}</Text>}
        {data && <HistoryTable plays={data.items} />}
        {data && (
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
