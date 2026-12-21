/** Best-effort storage. A blocked database or full disk must never prevent a race. */
let opening: Promise<IDBDatabase> | undefined;
function database() {
  return opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('hajin-generated', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('assets');
    request.onerror = request.onblocked = () => reject(new Error('Cache unavailable'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

export async function cached<T>(key: string, version: string, generate: () => Promise<T>): Promise<T> {
  const read = async () => {
    const db = await database();
    return new Promise<T | undefined>((resolve, reject) => {
      const req = db.transaction('assets').objectStore('assets').get(key);
      req.onsuccess = () => resolve(req.result?.version === version ? req.result.value : undefined);
      req.onerror = () => reject(req.error);
    });
  };
  const hit = await Promise.race([
    read().catch(() => undefined),
    new Promise<undefined>(resolve => setTimeout(resolve, 1200)),
  ]);
  if (hit !== undefined) return hit;
  const value = await generate();
  // One slot per asset, replacing obsolete versions. Don't wait for disk writes.
  void database().then(db => {
    db.transaction('assets', 'readwrite').objectStore('assets').put({ version, value }, key);
  }).catch(() => {});
  return value;
}
