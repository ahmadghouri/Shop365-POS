import { useNavigate } from 'react-router';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FormAlert } from '@/components/form/FormAlert';
import { cn } from '@/lib/utils';

const SKELETON_ROWS = 5;

function defaultRowId(row) {
  return row.id;
}

function Pagination({ pagination, onPageChange }) {
  const { page, totalPages, total } = pagination;

  return (
    <nav className="flex items-center justify-between gap-2" aria-label="Pagination">
      <p className="text-sm text-muted-foreground">
        Page {page} of {totalPages} ({total} total)
      </p>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft aria-hidden="true" />
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}

/**
 * Table with loading, error (with retry), empty and paginated states.
 * `columns`: `[{ id, header, cell: (row) => node, className }]`.
 * `query`: an optional TanStack query result (isPending, isError, error, refetch, isFetching).
 * `pagination`: the API `{ page, totalPages, total }`; shown when there is more than one page.
 * `getRowHref`: optional; a click anywhere on a row opens `getRowHref(row)`. Keep a link in the
 * row for keyboard users.
 */
export function DataTable({
  columns,
  rows = [],
  getRowId = defaultRowId,
  getRowHref,
  query,
  pagination,
  onPageChange,
  emptyMessage = 'Nothing to show yet.',
  caption,
}) {
  const navigate = useNavigate();
  const isLoading = Boolean(query?.isPending);
  const isError = Boolean(query?.isError);

  function openRow(event, row) {
    // Links, buttons and fields keep their own click; portal clicks (menus, dialogs) bubble here too.
    if (event.currentTarget.contains(event.target) && !event.target.closest('a, button, input')) {
      navigate(getRowHref(row));
    }
  }

  if (isError && rows.length === 0) {
    return (
      <div className="grid gap-3">
        <FormAlert message={query.error?.message ?? 'Could not load the data.'} />
        <Button variant="outline" size="sm" className="w-fit" onClick={() => query.refetch()}>
          <RefreshCw aria-hidden="true" />
          Try again
        </Button>
      </div>
    );
  }

  return (
    // grid-cols-1 lets a wide table scroll inside its border instead of widening the page.
    <div className="grid grid-cols-1 gap-4">
      {isError && <FormAlert message={query.error?.message ?? 'Could not refresh the data.'} />}
      <div className="rounded-md border">
        <Table
          aria-busy={isLoading || Boolean(query?.isFetching)}
          className={cn(query?.isPlaceholderData && 'opacity-60')}
        >
          {caption && <TableCaption className="sr-only">{caption}</TableCaption>}
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.id} className={cn(column.className, 'text-foreground')}>
                  {column.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              Array.from({ length: SKELETON_ROWS }, (_, index) => (
                <TableRow key={index}>
                  {columns.map((column) => (
                    <TableCell key={column.id} className={column.className}>
                      <Skeleton className="h-5 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            {!isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center whitespace-normal text-muted-foreground"
                >
                  {emptyMessage}
                </TableCell>
              </TableRow>
            )}
            {!isLoading &&
              rows.map((row) => (
                <TableRow
                  key={getRowId(row)}
                  className={cn(getRowHref && 'cursor-pointer')}
                  onClick={getRowHref && ((event) => openRow(event, row))}
                >
                  {columns.map((column) => (
                    <TableCell key={column.id} className={column.className}>
                      {column.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </div>
      {pagination && pagination.totalPages > 1 && (
        <Pagination pagination={pagination} onPageChange={onPageChange} />
      )}
    </div>
  );
}
