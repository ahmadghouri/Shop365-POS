import { useEffect, useEffectEvent, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useDebouncedValue } from '@/hooks/use-debounced-value';

const SEARCH_DEBOUNCE_MS = 300;

function readPage(value) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

/**
 * List state kept in the URL (`?page=2&search=milk&status=all`), so it survives reloads and links.
 * `defaults` lists the filter keys with their default values (strings); `search` is always
 * included. A default value is left out of the URL. Changing a filter goes back to page 1.
 *
 * `searchInput` / `setSearchInput` drive a search box; the URL `search` follows after a pause.
 * Returns `{ page, filters, searchInput, setSearchInput, setPage, setFilters }`.
 */
export function useListParams(defaults = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const allDefaults = { search: '', ...defaults };

  const page = readPage(searchParams.get('page'));
  const filters = Object.fromEntries(
    Object.entries(allDefaults).map(([key, fallback]) => [key, searchParams.get(key) ?? fallback]),
  );

  function update(changes) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      const text = value === null || value === undefined ? '' : String(value);
      if (text === '' || text === allDefaults[key] || (key === 'page' && text === '1')) {
        next.delete(key);
      } else {
        next.set(key, text);
      }
    }
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }

  function setPage(nextPage) {
    update({ page: nextPage });
  }

  function setFilters(changes) {
    update({ ...changes, page: 1 });
  }

  const [searchInput, setSearchInput] = useState(filters.search);
  const debouncedSearch = useDebouncedValue(searchInput.trim(), SEARCH_DEBOUNCE_MS);

  // The box follows the URL when something else changes it (a link, a reset), not our own update.
  const [syncedSearch, setSyncedSearch] = useState(filters.search);
  if (syncedSearch !== filters.search) {
    setSyncedSearch(filters.search);
    if (filters.search !== debouncedSearch) {
      setSearchInput(filters.search);
    }
  }

  const applySearch = useEffectEvent((search) => {
    if (search !== filters.search) {
      setFilters({ search });
    }
  });
  useEffect(() => {
    applySearch(debouncedSearch);
  }, [debouncedSearch]);

  return { page, filters, searchInput, setSearchInput, setPage, setFilters };
}
