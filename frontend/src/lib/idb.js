const DB_NAME = 'grocery-pos';
const DB_VERSION = 1;
// keyval: saved copies (catalog, settings), the session user and the device; queue: offline bills.
const STORES = ['keyval', 'queue'];

let database = null;

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => STORES.forEach((name) => request.result.createObjectStore(name));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    database = null;
    throw error;
  });
  return database;
}

/** Runs `action(store)` in one transaction; resolves with what the getter it returns reads after the commit. */
function transact(storeName, mode, action) {
  return openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const read = action(transaction.objectStore(storeName));
        transaction.oncomplete = () => resolve(read());
        // A failed request or a throwing handler aborts the whole transaction.
        transaction.onabort = () => reject(transaction.error);
      }),
  );
}

const resultOf = (request) => () => request.result;

/** Promise wrapper over this browser's IndexedDB, with the stores `keyval` and `queue`. */
export const idb = {
  get: (store, key) => transact(store, 'readonly', (objects) => resultOf(objects.get(key))),
  getAll: (store) => transact(store, 'readonly', (objects) => resultOf(objects.getAll())),
  set: (store, key, value) =>
    transact(store, 'readwrite', (objects) => resultOf(objects.put(value, key))),
  delete: (store, key) => transact(store, 'readwrite', (objects) => resultOf(objects.delete(key))),
  /** Replaces the value with `change(value)` in one transaction, so two tabs cannot interleave. */
  update: (store, key, change) =>
    transact(store, 'readwrite', (objects) => {
      let next;
      objects.get(key).onsuccess = (event) => {
        next = change(event.target.result);
        objects.put(next, key);
      };
      return () => next;
    }),
};
