/**
 * Single canonical HTML-escaping helper and bounded LRU cache utility.
 * Zero DOM dependencies.
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, ch => HTML_ESCAPE_MAP[ch] ?? ch);
}

export interface LruCache<K, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  has(key: K): boolean;
  delete(key: K): boolean;
  clear(): void;
  size(): number;
}

/**
 * Creates a bounded least-recently-used cache backed by Map insertion order.
 */
export function createLruCache<K, V>(maxEntries = 40): LruCache<K, V> {
  const limit = Math.max(1, Math.floor(maxEntries));
  const store = new Map<K, V>();

  return {
    get(key) {
      if (!store.has(key)) return undefined;
      const value = store.get(key) as V;
      store.delete(key);
      store.set(key, value);
      return value;
    },
    set(key, value) {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= limit) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      store.set(key, value);
    },
    has(key) {
      return store.has(key);
    },
    delete(key) {
      return store.delete(key);
    },
    clear() {
      store.clear();
    },
    size() {
      return store.size;
    }
  };
}
