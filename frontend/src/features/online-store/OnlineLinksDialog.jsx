import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronsUpDown, Link2, Unlink } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { SubmitButton } from '@/components/form/SubmitButton';
import {
  onlineLinksKeys,
  useProductCatalog,
  useProductLinks,
  useRemoveProductLink,
  useSaveProductLink,
  useSetCatalog,
  useShop365Products,
} from './use-online-links';
import { onlineSizesOf, shop365Options, suggestShop365Item } from './online-links';

const BASE_UNIT_NAMES = { piece: 'pieces', weight: 'grams', volume: 'ml' };

const CATALOG_ERRORS = {
  NO_SALE_SIZES: 'Add a sale unit (for example 1 kg) to this product first (Edit).',
  POS_REF_IN_USE:
    'A size of this product is linked to another Shop365 product. Unlink it below, then it is sent again.',
  PRODUCT_TAKEN: 'The Shop365 product this is linked to already mirrors another POS product.',
  PRODUCT_NOT_FOUND: 'The Shop365 product was deleted. It is made again on the next send.',
};

/** A size the catalog sync linked to the Shop365 product it made or updates. */
const isAutoLinked = (catalog, link) =>
  Boolean(
    catalog?.enabled && link && link.shop365.productId === catalog.shop365ProductId,
  );

function catalogStatus(catalog) {
  if (!catalog.enabled) {
    return 'Off. Switch on to create this product on Shop365, or link its sizes by hand below.';
  }
  if (catalog.syncError) {
    return CATALOG_ERRORS[catalog.syncError] ?? `Shop365 did not accept it (${catalog.syncError}).`;
  }
  if (!catalog.shop365ProductId) {
    return 'Sending to Shop365 within a minute.';
  }
  return 'On Shop365. Its name, sizes and prices follow the POS. Add the photo on Shop365 and switch it on there.';
}

/** Creates the product on Shop365 and keeps it up to date, instead of linking by hand. */
function CatalogSwitch({ product }) {
  const queryClient = useQueryClient();
  const catalogQuery = useProductCatalog(product.id);
  const setCatalog = useSetCatalog();
  const catalog = catalogQuery.data;
  const sentAt = catalog?.sentAt ?? null;

  // A send makes or changes the Shop365 product and links the sizes: show both.
  useEffect(() => {
    if (sentAt) {
      queryClient.invalidateQueries({ queryKey: onlineLinksKeys.product(product.id) });
      queryClient.invalidateQueries({ queryKey: onlineLinksKeys.shop365Products });
    }
  }, [sentAt, product.id, queryClient]);

  if (!catalog) {
    return null;
  }
  return (
    <section className="grid gap-1 rounded-md border p-3" aria-label="Shop365 product">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="catalog-enabled">Create and update on Shop365 automatically</Label>
        <Switch
          id="catalog-enabled"
          checked={catalog.enabled}
          disabled={setCatalog.isPending}
          onCheckedChange={(enabled) =>
            setCatalog.mutate(
              { productIds: [product.id], enabled },
              { onError: (error) => toast.error(error.message) },
            )
          }
        />
      </div>
      <p className={catalog.syncError ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
        {catalogStatus(catalog)}
      </p>
    </section>
  );
}

function SyncState({ link }) {
  if (link.syncError === 'ITEM_NOT_TRACKED') {
    return (
      <p className="text-sm text-destructive">
        Shop365 no longer tracks this item (it was changed or removed there). Link it again.
      </p>
    );
  }
  const sent = link.sentQuantity === link.onlineQuantity;
  return (
    <p className="text-sm text-muted-foreground">
      Online now: <span className="font-medium text-foreground">{link.onlineQuantity}</span>
      {sent ? ' (sent to Shop365)' : ' (sending within a minute)'}
    </p>
  );
}

function Shop365ItemPicker({ id, options, value, onChange }) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.key === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between font-normal"
        >
          <span className="truncate">{chosen ? chosen.label : 'Pick a Shop365 item'}</span>
          <ChevronsUpDown aria-hidden="true" className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command label="Find a Shop365 item">
          <CommandInput placeholder="Search Shop365 items" />
          <CommandList aria-label="Shop365 items">
            {options.map((option) => (
              <CommandItem
                key={option.key}
                value={`${option.label} ${option.key}`}
                onSelect={() => {
                  onChange(option.key);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.linked && <span className="text-xs text-muted-foreground">linked</span>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const linkLabel = (link) => [link.shop365.title, link.shop365.sizeName].filter(Boolean).join(', ');

/**
 * Picks the Shop365 item and sets the online rules of one size. A size the catalog sync
 * linked (`autoLinked`) keeps its Shop365 item: only its rules change.
 */
function LinkEditor({ product, size, link, autoLinked, options, onDone }) {
  const save = useSaveProductLink(product.id);
  const [form, setForm] = useState(() => ({
    itemKey: link
      ? `${link.shop365.productId}:${link.shop365.sizeId ?? ''}`
      : (suggestShop365Item(product, size, options)?.key ?? ''),
    sellOnline: link?.sellOnline ?? true,
    buffer: String(link?.buffer ?? 0),
    fixedQuantity: link?.fixedQuantity === null || !link ? '' : String(link.fixedQuantity),
  }));
  const set = (field) => (value) => setForm((current) => ({ ...current, [field]: value }));
  const fieldId = `online-${size.key}`;

  async function handleSubmit(event) {
    event.preventDefault();
    const item = autoLinked
      ? {
          productId: link.shop365.productId,
          sizeId: link.shop365.sizeId ?? null,
          title: link.shop365.title,
          sizeName: link.shop365.sizeName ?? null,
        }
      : options.find((option) => option.key === form.itemKey);
    if (!item) {
      toast.error('Pick a Shop365 item first.');
      return;
    }
    try {
      await save.mutateAsync({
        unitId: size.unitId,
        shop365ProductId: item.productId,
        shop365SizeId: item.sizeId,
        title: item.title,
        sizeName: item.sizeName,
        sellOnline: form.sellOnline,
        buffer: Number(form.buffer || 0),
        fixedQuantity: form.fixedQuantity === '' ? null : Number(form.fixedQuantity),
      });
      toast.success(`${product.name} (${size.label}) is linked to Shop365.`);
      onDone();
    } catch {
      // FormAlert shows `save.error`.
    }
  }

  return (
    <form className="grid gap-3 rounded-md border p-3" onSubmit={handleSubmit} noValidate>
      <FormAlert message={save.error?.message} />
      {autoLinked ? (
        <p className="text-sm text-muted-foreground">
          Shop365 item: {linkLabel(link)} (linked automatically)
        </p>
      ) : (
        <FormField label="Shop365 item">
          <Shop365ItemPicker
            id={`${fieldId}-item`}
            options={options}
            value={form.itemKey}
            onChange={set('itemKey')}
          />
        </FormField>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          label="Kept for the shop"
          hint={`In ${BASE_UNIT_NAMES[product.unitType]}. Not sold online.`}
        >
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            value={form.buffer}
            onChange={(event) => set('buffer')(event.target.value)}
          />
        </FormField>
        <FormField label="Fixed online quantity" hint="Optional. Never more than the stock.">
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            value={form.fixedQuantity}
            onChange={(event) => set('fixedQuantity')(event.target.value)}
          />
        </FormField>
      </div>
      <div className="flex items-center gap-2">
        <Switch
          id={`${fieldId}-sell`}
          checked={form.sellOnline}
          onCheckedChange={set('sellOnline')}
        />
        <Label htmlFor={`${fieldId}-sell`}>Sell online</Label>
      </div>
      <div className="flex gap-2">
        <SubmitButton pending={save.isPending} pendingLabel="Saving" icon={Link2} className="w-auto">
          Save
        </SubmitButton>
        <Button type="button" variant="ghost" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function SizeRow({ product, size, link, autoLinked, options, editing, onEdit, onDone }) {
  const remove = useRemoveProductLink(product.id);

  async function handleUnlink() {
    try {
      await remove.mutateAsync(link.id);
      toast.success(`${product.name} (${size.label}) is no longer linked.`);
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <li className="grid gap-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid gap-1">
          <p className="font-medium">{size.label}</p>
          {link ? (
            <p className="text-sm">
              Shop365: {linkLabel(link)}{' '}
              {autoLinked && <Badge variant="outline">Linked automatically</Badge>}{' '}
              {!link.sellOnline && <Badge variant="secondary">Not selling online</Badge>}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Not linked</p>
          )}
        </div>
        {!editing && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={onEdit}>
              <Link2 aria-hidden="true" />
              {autoLinked ? 'Online rules' : link ? 'Change' : 'Link'}
            </Button>
            {link && !autoLinked && (
              <ConfirmDialog
                title="Stop selling this online?"
                description="Shop365 stops tracking its stock and sells it as before, without a limit."
                confirmLabel="Unlink"
                destructive
                onConfirm={handleUnlink}
              >
                <Button size="sm" variant="ghost" disabled={remove.isPending}>
                  <Unlink aria-hidden="true" />
                  Unlink
                </Button>
              </ConfirmDialog>
            )}
          </div>
        )}
      </div>
      {link && !editing && <SyncState link={link} />}
      {editing && (
        <LinkEditor
          product={product}
          size={size}
          link={link}
          autoLinked={autoLinked}
          options={options}
          onDone={onDone}
        />
      )}
    </li>
  );
}

/** Links the sale sizes of one product to Shop365 items and sets what sells online. */
export function OnlineLinksDialog({ product, onClose }) {
  const linksQuery = useProductLinks(product.id);
  const shop365Query = useShop365Products();
  const catalog = useProductCatalog(product.id).data;
  const [editing, setEditing] = useState(null);
  const sizes = onlineSizesOf(product);
  const links = linksQuery.data ?? [];
  const options = shop365Options(shop365Query.data ?? []);
  const loadError = linksQuery.error ?? shop365Query.error;
  const loading = linksQuery.isPending || shop365Query.isPending;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="pr-6">
          <DialogTitle>Sell online: {product.name}</DialogTitle>
          <DialogDescription>
            Create the product on Shop365 automatically, or link each size to its Shop365 item.
            Shop365 then sells only what the shop has, less what you keep for the shop.
          </DialogDescription>
        </DialogHeader>
        <CatalogSwitch product={product} />
        {loadError && <FormAlert message={loadError.message} />}
        {loading && !loadError && <p className="text-sm text-muted-foreground">Loading...</p>}
        {!loading && !loadError && sizes.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Add a size such as 500 g or 1 kg to this product first (Edit). Weight and volume
            products sell online by size.
          </p>
        )}
        {!loading && !loadError && sizes.length > 0 && (
          <ul className="divide-y" aria-label="Sizes">
            {sizes.map((size) => (
              <SizeRow
                key={size.key}
                product={product}
                size={size}
                link={links.find((candidate) => candidate.unitId === size.unitId)}
                autoLinked={isAutoLinked(
                  catalog,
                  links.find((candidate) => candidate.unitId === size.unitId),
                )}
                options={options}
                editing={editing === size.key}
                onEdit={() => setEditing(size.key)}
                onDone={() => setEditing(null)}
              />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
