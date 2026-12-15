import { toast } from 'sonner';
import { FormDialog } from '@/components/FormDialog';
import { Button } from '@/components/ui/button';
import { useDeleteProduct, useUpdateProduct } from './use-products';

/**
 * Deletes a product for good. The server refuses one with stock, sales, orders or stock history
 * (PRODUCT_IN_USE); an active one can then be deactivated from here instead. Mounted while open.
 */
export function DeleteProductDialog({ product, onClose }) {
  const deleteProduct = useDeleteProduct();
  const updateProduct = useUpdateProduct();
  const inUse = deleteProduct.error?.code === 'PRODUCT_IN_USE';
  const pending = deleteProduct.isPending || updateProduct.isPending;

  let error = updateProduct.error ?? deleteProduct.error;
  if (inUse && !updateProduct.error) {
    error = product.isActive
      ? `${product.name} has stock, sales, orders or stock history, so it cannot be deleted. Deactivate it instead: the records keep it, but the till and the product list no longer show it.`
      : `${product.name} has stock, sales, orders or stock history, so it cannot be deleted. It is already inactive, so the till does not show it.`;
  }

  function handleDelete() {
    deleteProduct.mutate(product.id, {
      onSuccess: () => {
        toast.success(`${product.name} was deleted.`);
        onClose();
      },
    });
  }

  function deactivate() {
    updateProduct.mutate(
      { productId: product.id, isActive: false },
      {
        onSuccess: () => {
          toast.success(`${product.name} was deactivated.`);
          onClose();
        },
      },
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Delete ${product.name}?`}
      description="The product is removed for good. Only a product that was never stocked, sold, ordered or counted can be deleted."
      submitLabel="Delete product"
      pendingLabel="Deleting..."
      submitVariant="destructive"
      pending={pending}
      error={error}
      onSubmit={handleDelete}
    >
      {inUse && product.isActive && (
        <Button type="button" variant="outline" disabled={pending} onClick={deactivate}>
          Deactivate instead
        </Button>
      )}
    </FormDialog>
  );
}
