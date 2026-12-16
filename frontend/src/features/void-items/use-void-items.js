import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { voidItemService } from '@/services/void-item.service';

export const voidItemKeys = {
  all: ['void-items'],
  list: (params) => ['void-items', 'list', params],
};

/** One page of voids on the chosen days, with each cashier's totals. */
export function useVoidItems(params) {
  return useQuery({
    queryKey: voidItemKeys.list(params),
    queryFn: ({ signal }) => voidItemService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}
