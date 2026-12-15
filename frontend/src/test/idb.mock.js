// In-memory stand-in for @/lib/idb: jsdom has no IndexedDB. Values are copied like structured clone.
const stores = new Map();

const storeOf = (name) => {
  if (!stores.has(name)) {
    stores.set(name, new Map());
  }
  return stores.get(name);
};
const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

export const idb = {
  get: async (store, key) => copy(storeOf(store).get(key)),
  getAll: async (store) => [...storeOf(store).values()].map(copy),
  set: async (store, key, value) => {
    storeOf(store).set(key, copy(value));
  },
  delete: async (store, key) => {
    storeOf(store).delete(key);
  },
  update: async (store, key, change) => {
    const next = change(copy(storeOf(store).get(key)));
    storeOf(store).set(key, copy(next));
    return copy(next);
  },
};

export function resetIdb() {
  stores.clear();
}
