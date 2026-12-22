import { toast } from 'sonner';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Barcode,
  Boxes,
  ChartColumn,
  Ellipsis,
  History,
  PackagePlus,
  Pencil,
  Plus,
  Shuffle,
  Store,
  Tag,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can, MANAGEMENT_ROLES } from '@/features/auth/roles';
import { useCategories } from '@/features/categories/use-categories';
import { AdjustStockDialog } from '@/features/inventory/AdjustStockDialog';
import { ConvertStockDialog } from '@/features/inventory/ConvertStockDialog';
import { canHandleOnlineOrders } from '@/features/online-orders/use-online-orders';
import { OnlineLinksDialog } from '@/features/online-store/OnlineLinksDialog';
import { useSetCatalog } from '@/features/online-store/use-online-links';
import { formatRate } from '@/features/pos/pos-format';
import { BarcodeLabelsDialog } from '@/features/products/BarcodeLabelsDialog';
import { DeleteProductDialog } from '@/features/products/DeleteProductDialog';
import { PacksDialog } from '@/features/products/PacksDialog';
import { ProductFormDialog } from '@/features/products/ProductFormDialog';
import { StockLevel } from '@/features/products/StockLevel';
import { useProducts } from '@/features/products/use-products';
import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';

const FILTER_DEFAULTS = { categoryId: '', status: 'active', lowStock: '' };
const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'all', label: 'All statuses' },
];
const LOW_STOCK_OPTIONS = [
  { value: '', label: 'Any stock' },
  { value: 'warehouse', label: 'Low in warehouse' },
  { value: 'shop', label: 'Low in shop' },
];

// The dialogs a row can open.
const DIALOGS = {
  edit: ProductFormDialog,
  adjust: AdjustStockDialog,
  convert: ConvertStockDialog,
  labels: BarcodeLabelsDialog,
  packs: PacksDialog,
  online: OnlineLinksDialog,
  delete: DeleteProductDialog,
};

function ProductActions({ product, onOpen }) {
  const { user } = useAuth();

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${product.name}`}>
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {can(user, 'catalog') && (
          <DropdownMenuItem onSelect={() => onOpen('edit')}>
            <Pencil aria-hidden="true" />
            Edit
          </DropdownMenuItem>
        )}
        {can(user, 'stock') && (
          <DropdownMenuItem onSelect={() => onOpen('adjust')}>
            <PackagePlus aria-hidden="true" />
            Adjust stock
          </DropdownMenuItem>
        )}
        {can(user, 'stock') && (
          <DropdownMenuItem onSelect={() => onOpen('convert')}>
            <Shuffle aria-hidden="true" />
            Convert stock
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => onOpen('labels')}>
          <Barcode aria-hidden="true" />
          Print labels
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to={`/inventory/movements?productId=${product.id}`}>
            <History aria-hidden="true" />
            Stock history
          </Link>
        </DropdownMenuItem>
        {can(user, 'reports') && (
          <DropdownMenuItem asChild>
            <Link to={`/inventory/stock/${product.id}`}>
              <ChartColumn aria-hidden="true" />
              Product report
            </Link>
          </DropdownMenuItem>
        )}
        {product.units.length > 0 && (
          <DropdownMenuItem onSelect={() => onOpen('packs')}>
            <Boxes aria-hidden="true" />
            Packs
          </DropdownMenuItem>
        )}
        {canHandleOnlineOrders(user) && (
          <DropdownMenuItem onSelect={() => onOpen('online')}>
            <Store aria-hidden="true" />
            Sell online
          </DropdownMenuItem>
        )}
        {can(user, 'catalog') && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => onOpen('delete')}>
              <Trash2 aria-hidden="true" />
              Delete
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Products with prices and stock at both locations; add, edit, adjust stock, print labels, delete. */
export function ProductsPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const categoriesQuery = useCategories();
  const { page, filters, searchInput, setSearchInput, setPage, setFilters } =
    useListParams(FILTER_DEFAULTS);
  const productsQuery = useProducts({ page, ...filters });
  // `{ type, product }` while a dialog is open; `edit` without a product adds one.
  const [dialog, setDialog] = useState(null);
  const Dialog = dialog && DIALOGS[dialog.type];
  // Products picked for printing labels together, by id. Kept across pages and filters.
  const [selected, setSelected] = useState({});
  const selectedProducts = Object.values(selected);
  const setCatalog = useSetCatalog();

  function sendToShop365(products) {
    setCatalog.mutate(
      { productIds: products.map((product) => product.id), enabled: true },
      {
        onSuccess: () =>
          toast.success(
            `${products.length === 1 ? '1 product goes' : `${products.length} products go`} to Shop365 within a minute, hidden until a photo is added there.`,
          ),
        onError: (error) => toast.error(error.message),
      },
    );
  }
  const pageProducts = productsQuery.data?.products ?? [];
  const allOnPageSelected =
    pageProducts.length > 0 && pageProducts.every((product) => selected[product.id]);

  function toggleSelected(products, checked) {
    setSelected((current) => {
      const next = { ...current };
      for (const product of products) {
        if (checked) next[product.id] = product;
        else delete next[product.id];
      }
      return next;
    });
  }

  const categoryOptions = [
    { value: '', label: 'All categories' },
    ...(categoriesQuery.data ?? []).map((category) => ({
      value: category.id,
      label: category.name,
    })),
  ];

  const columns = [
    {
      id: 'select',
      header: (
        <Checkbox
          aria-label="Select all products on this page"
          checked={allOnPageSelected}
          disabled={pageProducts.length === 0}
          onCheckedChange={(checked) => toggleSelected(pageProducts, checked === true)}
        />
      ),
      className: 'w-8',
      cell: (product) => (
        <Checkbox
          aria-label={`Select ${product.name}`}
          checked={Boolean(selected[product.id])}
          onCheckedChange={(checked) => toggleSelected([product], checked === true)}
        />
      ),
    },
    {
      id: 'name',
      header: 'Product',
      className: 'min-w-40 whitespace-normal',
      cell: (product) => (
        <div className="grid gap-1">
          <span className="font-medium">
            {product.name}
            {product.shopOnly && (
              <Badge variant="secondary" className="ml-2">
                Shop only
              </Badge>
            )}
          </span>
          <span className="text-xs text-muted-foreground">
            {[product.sku, product.units.map((unit) => unit.label).join(', ')]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
      ),
    },
    {
      id: 'category',
      header: 'Category',
      className: 'hidden md:table-cell',
      cell: (product) => product.category.name,
    },
    {
      id: 'price',
      header: 'Price',
      className: 'text-right tabular-nums',
      cell: (product) => formatRate(product.salePrice, product.unitType, settings?.currencyLabel),
    },
    {
      id: 'warehouse',
      header: 'Warehouse',
      className: 'pl-6',
      cell: (product) =>
        product.shopOnly ? (
          '-'
        ) : (
          <StockLevel level={product.stock.warehouse} product={product} totalOnly />
        ),
    },
    {
      id: 'shop',
      header: 'Shop',
      cell: (product) => <StockLevel level={product.stock.shop} product={product} totalOnly />,
    },
    {
      id: 'status',
      header: 'Status',
      className: 'hidden sm:table-cell',
      cell: (product) => <StatusBadge status={product.isActive ? 'active' : 'inactive'} />,
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (product) => (
        <ProductActions product={product} onOpen={(type) => setDialog({ type, product })} />
      ),
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Products"
        description="Prices, sale units, barcodes and stock in the warehouse and the shop."
        actions={
          can(user, 'catalog') && (
            <>
              <Button variant="outline" asChild>
                <Link to="/products/price-change">
                  <Tag aria-hidden="true" />
                  Price change
                </Link>
              </Button>
              <Button onClick={() => setDialog({ type: 'edit' })}>
                <Plus aria-hidden="true" />
                Add product
              </Button>
            </>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          className="min-w-60 flex-1"
          placeholder="Search by name, SKU or barcode"
          aria-label="Search products"
          maxLength={100}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <FilterSelect
          label="Filter by category"
          value={filters.categoryId}
          options={categoryOptions}
          onChange={(categoryId) => setFilters({ categoryId })}
        />
        <FilterSelect
          label="Filter by status"
          value={filters.status}
          options={STATUS_OPTIONS}
          onChange={(status) => setFilters({ status })}
          className="w-36"
        />
        <FilterSelect
          label="Filter by stock"
          value={filters.lowStock}
          options={LOW_STOCK_OPTIONS}
          onChange={(lowStock) => setFilters({ lowStock })}
        />
        {selectedProducts.length > 0 && (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => setDialog({ type: 'labels', products: selectedProducts })}
            >
              <Barcode aria-hidden="true" />
              Print labels ({selectedProducts.length})
            </Button>
            {canHandleOnlineOrders(user) && (
              <Button
                variant="outline"
                disabled={setCatalog.isPending}
                onClick={() => sendToShop365(selectedProducts)}
              >
                <Store aria-hidden="true" />
                Sell on Shop365 ({selectedProducts.length})
              </Button>
            )}
            <Button variant="ghost" onClick={() => setSelected({})}>
              Clear selection
            </Button>
          </div>
        )}
      </div>

      <DataTable
        caption="Products"
        columns={columns}
        rows={productsQuery.data?.products}
        query={productsQuery}
        pagination={productsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No products match your filters."
      />

      {Dialog && (
        <Dialog
          product={dialog.product}
          products={dialog.products}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
