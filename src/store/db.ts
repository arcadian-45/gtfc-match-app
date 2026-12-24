// IndexedDB 저장. 키-값 한 곳(kv)에 명단, 현재 경기일, 경기일별 데이터를 둔다.
const DB_NAME = 'gtfc-match-app';
const STORE = 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

export function dbGetAll(): Promise<Record<string, unknown>> {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const out: Record<string, unknown> = {};
        const t = db.transaction(STORE, 'readonly');
        const cur = t.objectStore(STORE).openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (c) {
            out[String(c.key)] = c.value;
            c.continue();
          }
        };
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
      }),
  );
}

/** 여러 키를 한 번에 쓴다. 값이 undefined면 지운다. */
export function dbWrite(entries: Record<string, unknown>): Promise<void> {
  return open().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        // 'strict': 디스크에 실제로 기록된 것을 확인한 뒤에야 저장을 마친다.
        // 추위로 태블릿이 갑자기 꺼져도 방금 입력한 것이 남게 하려는 것이다(기본값은 운영체제에 넘기기만 하고 끝낸다).
        const t = db.transaction(STORE, 'readwrite', { durability: 'strict' });
        const s = t.objectStore(STORE);
        for (const [k, v] of Object.entries(entries)) {
          if (v === undefined) s.delete(k);
          else s.put(v, k);
        }
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}
