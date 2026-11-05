// Promise wrapper over IndexedDB (tech spec §11), with an in-memory stand-in where the browser has none.
// Values come back as stored: callers check their `v` before trusting them.

const STORES = {
  saves: {},
  replays: { autoIncrement: true }, // auto ids only grow, so key order is save order (D-87)
  maps: {},
  challenges: {},
} satisfies Record<string, IDBObjectStoreParameters>;

export type StoreName = keyof typeof STORES;
export type Entry<T> = { key: IDBValidKey; value: T };
/** Shown once when nothing will outlive the tab. GameScreen listens for `hw:toast`. */
export const NO_STORAGE = "Progress won't be saved in this browser mode";

let db: Promise<IDBDatabase | null> | undefined;
const mem = new Map<StoreName, Map<IDBValidKey, unknown>>();
const seq = new Map<StoreName, number>();

function fallBack(why: unknown): null {
  console.warn('IndexedDB unavailable, keeping data in memory only:', why);
  globalThis.dispatchEvent?.(new CustomEvent('hw:toast', { detail: NO_STORAGE }));
  return null;
}

/** The open database, or null once we've fallen back to memory. Opens on first use. */
function openDb(): Promise<IDBDatabase | null> {
  return (db ??= new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open('headway', 1); // throws ReferenceError where indexedDB doesn't exist
    } catch (e) {
      return resolve(fallBack(e));
    }
    req.onupgradeneeded = () => {
      for (const [name, opts] of Object.entries(STORES))
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, opts);
    };
    req.onsuccess = () => {
      const d = req.result;
      // A newer tab wants to upgrade, or the browser dropped the database: let go, and reopen on the next call.
      d.onversionchange = () => {
        d.close();
        db = undefined;
      };
      d.onclose = () => void (db = undefined);
      resolve(d);
    };
    req.onerror = () => resolve(fallBack(req.error));
    // onblocked needs nothing: the older tab closes on its versionchange and this open then goes through.
  }));
}

function memStore(store: StoreName) {
  let m = mem.get(store);
  if (!m) mem.set(store, (m = new Map()));
  return m;
}

/** Runs one request in its own transaction and resolves once that transaction has committed. */
function run<T>(
  d: IDBDatabase,
  store: StoreName,
  mode: IDBTransactionMode,
  op: (s: IDBObjectStore) => IDBRequest<T>,
) {
  return new Promise<T>((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const req = op(tx.objectStore(store));
    tx.commit(); // now, not when control returns to the page: a save made as the page unloads still lands
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export async function get<T = unknown>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const d = await openDb();
  return d
    ? run<T | undefined>(d, store, 'readonly', (s) => s.get(key))
    : structuredClone(memStore(store).get(key) as T);
}

/** Stores `value` (a copy, as IndexedDB keeps one) and returns its key. `replays` makes one up when none is given. */
export async function put(store: StoreName, value: unknown, key?: IDBValidKey): Promise<IDBValidKey> {
  const d = await openDb();
  if (d) return run(d, store, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key)));
  const n = seq.get(store) ?? 0;
  if (key === undefined && !('autoIncrement' in STORES[store]))
    throw new DOMException(`${store} needs a key`, 'DataError');
  const k = key ?? n + 1;
  if (typeof k === 'number') seq.set(store, Math.max(n, Math.floor(k)));
  memStore(store).set(k, structuredClone(value));
  return k;
}

export async function del(store: StoreName, key: IDBValidKey): Promise<void> {
  const d = await openDb();
  if (d) await run(d, store, 'readwrite', (s) => s.delete(key));
  else memStore(store).delete(key);
}

export async function clear(store: StoreName): Promise<void> {
  const d = await openDb();
  if (d) await run(d, store, 'readwrite', (s) => s.clear());
  else memStore(store).clear();
}

/** Entries in key order (newest first for `replays` with `reverse`), at most `limit` of them. */
export async function list<T = unknown>(
  store: StoreName,
  { limit = Infinity, reverse = false }: { limit?: number; reverse?: boolean } = {},
): Promise<Entry<T>[]> {
  const d = await openDb();
  const out: Entry<T>[] = [];
  if (!d) {
    // IndexedDB's key order for the keys we use: numbers before strings, each ascending.
    const m = memStore(store);
    const keys = [...m.keys()].sort((a, b) =>
      typeof a !== typeof b ? (typeof a === 'number' ? -1 : 1) : a < b ? -1 : a > b ? 1 : 0,
    );
    if (reverse) keys.reverse();
    for (const key of keys.slice(0, limit)) out.push({ key, value: structuredClone(m.get(key) as T) });
    return out;
  }
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, 'readonly');
    const req = tx.objectStore(store).openCursor(null, reverse ? 'prev' : 'next');
    req.onsuccess = () => {
      const c = req.result;
      if (!c || out.length >= limit) return;
      out.push({ key: c.primaryKey, value: c.value as T });
      c.continue();
    };
    tx.oncomplete = () => resolve(out);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
