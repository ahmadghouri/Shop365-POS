import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Input } from '@/components/ui/input';
import { FormDialog } from '@/components/FormDialog';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { FormField } from '@/components/form/FormField';
import { useCategories } from '@/features/categories/use-categories';
import { createRequestId } from '@/lib/request-id';
import { LOCATION_LABELS } from './inventory-labels';
import { useCreateStockCount } from './use-inventory';

const LOCATION_OPTIONS = Object.entries(LOCATION_LABELS).map(([value, label]) => ({ value, label }));

/** Starts a count of one location (optionally one category) and opens it. Mounted only while open. */
export function NewCountDialog({ onClose }) {
  const navigate = useNavigate();
  const categoriesQuery = useCategories();
  const createCount = useCreateStockCount();
  // One id per opening, so a retried request does not start a second count.
  const [clientRequestId] = useState(createRequestId);
  const [location, setLocation] = useState('shop');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');

  const categoryOptions = [
    { value: '', label: 'All categories' },
    ...(categoriesQuery.data ?? [])
      .filter((category) => category.isActive)
      .map((category) => ({ value: category.id, label: category.name })),
  ];

  async function handleSubmit() {
    const { count } = await createCount.mutateAsync({
      clientRequestId,
      location,
      ...(categoryId ? { categoryId } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    navigate(`/inventory/counts/${count.id}`);
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="New stock count"
      description="Lists every active product of the location with its stock now."
      submitLabel="Start count"
      pendingLabel="Starting..."
      pending={createCount.isPending}
      error={createCount.error}
      onSubmit={() => handleSubmit().catch(() => {})}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Location">
          <FilterSelect
            label="Location"
            value={location}
            options={LOCATION_OPTIONS}
            onChange={setLocation}
            className="w-full"
          />
        </FormField>
        <FormField label="Category">
          <FilterSelect
            label="Category"
            value={categoryId}
            options={categoryOptions}
            onChange={setCategoryId}
            className="w-full"
          />
        </FormField>
      </div>
      <FormField label="Note (optional)">
        <Input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </FormField>
    </FormDialog>
  );
}
