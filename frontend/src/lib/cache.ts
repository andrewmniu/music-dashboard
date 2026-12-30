const FRESH_MS = 5 * 60 * 1_000;
const MAX_ENTRIES = 128;

type Entry = { value: unknown; loadedAt: number };
const results = new Map<string, Entry>();
const pending = new Map<string, Promise<unknown>>();

function normalizeKey(key: string): string {
  const index = key.indexOf("?");
  if (index < 0) return key;
  const params = new URLSearchParams(key.slice(index + 1));
  params.sort();
  const query = params.toString();
  return query ? `${key.slice(0, index)}?${query}` : key.slice(0, index);
}

function lookup(key: string): Entry | undefined {
  const entry = results.get(key);
  if (entry) {
    results.delete(key);
    results.set(key, entry);
  }
  return entry;
}

/** Read matching data immediately, including stale data during revalidation. */
export function peek<T>(key: string): T | undefined {
  return lookup(normalizeKey(key))?.value as T | undefined;
}

export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const normalized = normalizeKey(key);
  const entry = lookup(normalized);
  if (entry && Date.now() - entry.loadedAt < FRESH_MS) {
    return Promise.resolve(entry.value as T);
  }
  const active = pending.get(normalized);
  if (active) return active as Promise<T>;

  const request = Promise.resolve()
    .then(load)
    .then((value) => {
      results.delete(normalized);
      results.set(normalized, { value, loadedAt: Date.now() });
      if (results.size > MAX_ENTRIES) {
        const oldest = results.keys().next().value;
        if (oldest !== undefined) results.delete(oldest);
      }
      return value;
    })
    .finally(() => pending.delete(normalized));
  pending.set(normalized, request);
  return request;
}
