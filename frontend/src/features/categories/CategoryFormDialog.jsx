import { Input } from '@/components/ui/input';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { useFormState } from '@/hooks/use-form-state';
import { fieldErrorsFromApi } from '@/lib/validation';
import { useCreateCategory, useUpdateCategory } from './use-categories';

const MAX_NAME_LENGTH = 60;
const MAX_DEPARTMENT_LENGTH = 40;
const DEFAULT_DEPARTMENT = 'Grocery';

/** Create (no `category`) or edit a category. Mounted only while open. */
export function CategoryFormDialog({ category, onClose }) {
  const createCategory = useCreateCategory();
  const updateCategory = useUpdateCategory();
  const mutation = category ? updateCategory : createCategory;
  const form = useFormState({
    name: category?.name ?? '',
    department: category?.department ?? DEFAULT_DEPARTMENT,
  });

  async function handleSubmit() {
    const name = form.values.name.trim();
    if (!name) {
      form.setErrors({ name: 'Name is required' });
      return;
    }

    const values = { name, department: form.values.department.trim() };
    try {
      await (category
        ? updateCategory.mutateAsync({ categoryId: category.id, ...values })
        : createCategory.mutateAsync(values));
      onClose();
    } catch (error) {
      form.setErrors(
        error.code === 'CATEGORY_NAME_TAKEN' ? { name: error.message } : fieldErrorsFromApi(error),
      );
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={category ? 'Edit category' : 'Add category'}
      submitLabel={category ? 'Save' : 'Add category'}
      pendingLabel="Saving..."
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={handleSubmit}
    >
      <FormField label="Name" error={form.errors.name}>
        <Input
          name="name"
          autoComplete="off"
          maxLength={MAX_NAME_LENGTH}
          value={form.values.name}
          onChange={form.handleChange}
        />
      </FormField>
      <FormField
        label="Department"
        hint="The X-Report adds up sales by department. Empty means Grocery."
        error={form.errors.department}
      >
        <Input
          name="department"
          autoComplete="off"
          maxLength={MAX_DEPARTMENT_LENGTH}
          value={form.values.department}
          onChange={form.handleChange}
        />
      </FormField>
    </FormDialog>
  );
}
