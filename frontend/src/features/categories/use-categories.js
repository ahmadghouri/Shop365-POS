import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { categoryService } from '@/services/category.service';
import { productKeys } from '@/features/products/use-products';

const categoryKeys = { all: ['categories'] };

const CATEGORY_STALE_TIME = 5 * 60 * 1000;

/** All categories (active and inactive), sorted by name. Shared by the category and product screens. */
export function useCategories() {
  return useQuery({
    queryKey: categoryKeys.all,
    queryFn: ({ signal }) =>
      categoryService.list({ status: 'all' }, { signal }).then((data) => data.categories),
    staleTime: CATEGORY_STALE_TIME,
  });
}

export function useCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: categoryService.create,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: categoryKeys.all }),
  });
}

/** Products show the category name and the catalog hides inactive categories, so both refetch. */
export function useUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ categoryId, ...changes }) => categoryService.update(categoryId, changes),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: categoryKeys.all }),
        queryClient.invalidateQueries({ queryKey: productKeys.all }),
      ]),
  });
}
