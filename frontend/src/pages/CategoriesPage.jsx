import { useState } from 'react';
import { CircleCheck, CircleMinus, Ellipsis, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/data-table/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { CategoryFormDialog } from '@/features/categories/CategoryFormDialog';
import { useCategories, useUpdateCategory } from '@/features/categories/use-categories';
import { formatDate } from '@/lib/format';

function CategoryActions({ category }) {
  const updateCategory = useUpdateCategory();
  const [dialog, setDialog] = useState(null);
  const closeDialog = () => setDialog(null);
  const statusAction = category.isActive
    ? {
        label: 'Deactivate',
        icon: CircleMinus,
        description: `Products in ${category.name} stay, but the till hides them until the category is active again.`,
      }
    : {
        label: 'Activate',
        icon: CircleCheck,
        description: `Active products in ${category.name} show at the till again.`,
      };

  async function toggleStatus() {
    try {
      await updateCategory.mutateAsync({ categoryId: category.id, isActive: !category.isActive });
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            disabled={updateCategory.isPending}
            aria-label={`Actions for ${category.name}`}
          >
            {updateCategory.isPending ? <Spinner label="Updating" /> : <Ellipsis aria-hidden="true" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog('edit')}>
            <Pencil aria-hidden="true" />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem
            variant={category.isActive ? 'destructive' : 'default'}
            onSelect={() => setDialog('status')}
          >
            <statusAction.icon aria-hidden="true" />
            {statusAction.label}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {dialog === 'edit' && <CategoryFormDialog category={category} onClose={closeDialog} />}
      <ConfirmDialog
        open={dialog === 'status'}
        onOpenChange={closeDialog}
        title={`${statusAction.label} category?`}
        description={statusAction.description}
        confirmLabel={statusAction.label}
        destructive={category.isActive}
        onConfirm={toggleStatus}
      />
    </>
  );
}

const columns = [
  { id: 'name', header: 'Name', cell: (category) => <span className="font-medium">{category.name}</span> },
  { id: 'department', header: 'Department', cell: (category) => category.department },
  {
    id: 'status',
    header: 'Status',
    cell: (category) => <StatusBadge status={category.isActive ? 'active' : 'inactive'} />,
  },
  {
    id: 'created',
    header: 'Added',
    className: 'hidden text-muted-foreground sm:table-cell',
    cell: (category) => formatDate(category.createdAt),
  },
];
const actionsColumn = {
  id: 'actions',
  header: <span className="sr-only">Actions</span>,
  className: 'text-right',
  cell: (category) => <CategoryActions category={category} />,
};

export function CategoriesPage() {
  const { user } = useAuth();
  const canEdit = can(user, 'catalog');
  const categoriesQuery = useCategories();
  const [adding, setAdding] = useState(false);

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Categories"
        description="Group products for the product list and the till."
        actions={
          canEdit && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Add category
            </Button>
          )
        }
      />

      <DataTable
        caption="Categories"
        columns={canEdit ? [...columns, actionsColumn] : columns}
        rows={categoriesQuery.data}
        query={categoriesQuery}
        emptyMessage="No categories yet. Add one to start adding products."
      />

      {adding && <CategoryFormDialog onClose={() => setAdding(false)} />}
    </div>
  );
}
