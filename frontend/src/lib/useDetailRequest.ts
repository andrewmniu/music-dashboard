import { useEffect, useState } from "react";
import { peek } from "./cache";

/** Detail views are keyed by resource ID so changing it remounts the view. */
export function useDetailRequest<T>(cacheKey: string, id: string, load: (id: string) => Promise<T>) {
  const [data, setData] = useState<T | null>(() => peek<T>(cacheKey) ?? null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void load(id)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (active) setPending(false);
      });
    return () => { active = false; };
  }, [id, load, attempt]);

  function retry() {
    setError(null);
    setPending(true);
    setAttempt((previous) => previous + 1);
  }

  return { data, pending, error, retry };
}
