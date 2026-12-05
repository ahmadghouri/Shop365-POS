import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { FormAlert } from '@/components/form/FormAlert';

/**
 * Loading and error (with retry) states of a single-record query; `children(data)` renders the rest.
 * A failed background refresh keeps the loaded record (and any open dialog) on screen.
 */
export function QueryState({ query, children }) {
  if (query.isPending) {
    return (
      <div className="grid gap-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (query.isError && query.data === undefined) {
    return (
      <div className="grid gap-3">
        <FormAlert message={query.error?.message ?? 'Could not load the data.'} />
        {query.error?.status !== 404 && (
          <Button variant="outline" size="sm" className="w-fit" onClick={() => query.refetch()}>
            <RefreshCw aria-hidden="true" />
            Try again
          </Button>
        )}
      </div>
    );
  }

  return (
    <>
      {query.isError && (
        <div className="mb-4">
          <FormAlert message={query.error?.message ?? 'Could not refresh the data.'} />
        </div>
      )}
      {children(query.data)}
    </>
  );
}
