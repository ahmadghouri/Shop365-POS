import { useState } from 'react';
import { toast } from 'sonner';
import { env } from '@/config/env';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { PasswordInput } from '@/components/form/PasswordInput';
import { ROLE_LABELS, ROLES } from '@/features/auth/roles';
import { useFormState } from '@/hooks/use-form-state';
import {
  collectErrors,
  fieldErrorsFromApi,
  validateEmail,
  validateName,
  validateNewPassword,
} from '@/lib/validation';
import {
  useCreateStaff,
  useSetStaffPassword,
  useUpdateStaff,
  useUpdateStaffPermissions,
} from './use-staff';

// Each dialog is mounted only while open, so every opening starts with a fresh form.

const PASSWORD_HINT = 'At least 8 characters, with a letter and a number.';
const NEW_STAFF = { name: '', email: '', role: 'cashier', password: '' };

/** Client validation first, then `submit`; API field errors are mapped back onto the form. */
function useDialogForm(initialValues, { validate, submit }) {
  const form = useFormState(initialValues);

  async function handleSubmit() {
    const clientErrors = collectErrors(validate(form.values));
    if (clientErrors) {
      form.setErrors(clientErrors);
      return;
    }

    try {
      await submit(form.values);
    } catch (error) {
      // A taken email comes back as a conflict without field details.
      form.setErrors(
        error.code === 'EMAIL_TAKEN' ? { email: error.message } : fieldErrorsFromApi(error),
      );
    }
  }

  return { ...form, handleSubmit };
}

export function AddStaffDialog({ onClose }) {
  const createStaff = useCreateStaff();
  const form = useDialogForm(NEW_STAFF, {
    validate: (values) => ({
      name: validateName(values.name),
      email: validateEmail(values.email),
      password: validateNewPassword(values.password),
    }),
    submit: async (values) => {
      const name = values.name.trim();
      await createStaff.mutateAsync({ ...values, name, email: values.email.trim() });
      toast.success(`${name} can now sign in.`);
      onClose();
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="Add staff"
      description="Create a sign-in for a staff member, then share the password with them."
      submitLabel="Create account"
      pendingLabel="Creating..."
      pending={createStaff.isPending}
      error={createStaff.error}
      onSubmit={form.handleSubmit}
    >
      <FormField label="Name" error={form.errors.name}>
        <Input name="name" autoComplete="off" value={form.values.name} onChange={form.handleChange} />
      </FormField>
      <FormField label="Email" error={form.errors.email}>
        <Input
          name="email"
          type="email"
          autoComplete="off"
          value={form.values.email}
          onChange={form.handleChange}
        />
      </FormField>
      <Select
        value={form.values.role}
        onValueChange={(role) => form.setValues((current) => ({ ...current, role }))}
      >
        <FormField label="Role">
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
        </FormField>
        <SelectContent>
          {ROLES.map((role) => (
            <SelectItem key={role} value={role}>
              {ROLE_LABELS[role]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FormField label="Password" error={form.errors.password} hint={PASSWORD_HINT}>
        <PasswordInput
          name="password"
          autoComplete="new-password"
          value={form.values.password}
          onChange={form.handleChange}
        />
      </FormField>
    </FormDialog>
  );
}

export function EditStaffDialog({ member, onClose }) {
  const updateStaff = useUpdateStaff();
  const form = useDialogForm(
    { name: member.name },
    {
      validate: (values) => ({ name: validateName(values.name) }),
      submit: async (values) => {
        await updateStaff.mutateAsync({ userId: member.id, name: values.name.trim() });
        onClose();
      },
    },
  );

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="Edit staff"
      description={`Change the name shown for ${member.email}.`}
      pendingLabel="Saving..."
      pending={updateStaff.isPending}
      error={updateStaff.error}
      onSubmit={form.handleSubmit}
    >
      <FormField label="Name" error={form.errors.name}>
        <Input name="name" autoComplete="off" value={form.values.name} onChange={form.handleChange} />
      </FormField>
    </FormDialog>
  );
}

export function SetPasswordDialog({ member, onClose }) {
  const setPassword = useSetStaffPassword();
  const form = useDialogForm(
    { password: '' },
    {
      validate: (values) => ({ password: validateNewPassword(values.password) }),
      submit: async (values) => {
        await setPassword.mutateAsync({ userId: member.id, password: values.password });
        toast.success(`Password changed. ${member.name} was signed out on every device.`);
        onClose();
      },
    },
  );

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="Set password"
      description={`${member.name} is signed out on every device and must sign in with the new password.`}
      submitLabel="Set password"
      pendingLabel="Saving..."
      pending={setPassword.isPending}
      error={setPassword.error}
      onSubmit={form.handleSubmit}
    >
      <FormField label="New password" error={form.errors.password} hint={PASSWORD_HINT}>
        <PasswordInput
          name="password"
          autoComplete="new-password"
          value={form.values.password}
          onChange={form.handleChange}
        />
      </FormField>
    </FormDialog>
  );
}

// One switch per backend permission key, in the backend's order.
const PERMISSIONS = [
  ['catalog', 'Catalog', 'Add and edit products and categories.'],
  ['stock', 'Stock', 'Adjust, count and convert stock, and remove expired batches.'],
  ['transfers', 'Transfers', 'Move stock between the warehouse and the shop.'],
  ['suppliers', 'Suppliers', 'Add and edit suppliers.'],
  ['supplierPayments', 'Supplier payments', 'Record payments to suppliers.'],
  [
    'voidSupplierPayments',
    'Void supplier payments',
    'Cancel a payment made to a supplier. Off until the owner turns it on.',
  ],
  ['purchaseOrders', 'Purchase orders', 'Create, edit, order and cancel purchase orders.'],
  ['receivePurchaseOrders', 'Receive stock', 'Receive purchase orders into stock.'],
  ['voidsAndReturns', 'Voids and returns', 'Void sales and take returns.'],
  ['sell', 'Sell', 'Use the till.'],
  [
    'tillCost',
    'Cost at the till',
    "See an item's cost in Price check while holding F7. Off until the owner turns it on.",
  ],
  ['customers', 'Customers and khata', 'Edit customers and credit limits, void khata payments.'],
  [
    'reports',
    'Reports',
    'See shop-wide sales, profit, stock value and supplier balances, and cost prices (average and last cost, margins, count and conversion values).',
  ],
  [
    'accounts',
    'Accounts and expenses',
    'Add money accounts, record money in, moves between accounts and expenses.',
  ],
  [
    'onlineOrders',
    'Online orders',
    'Handle Shop365 orders, link products and set what sells online. Off until the owner turns it on.',
  ],
];

// The online orders switch is hidden while the Shop365 store is off; its value is still sent.
const VISIBLE_PERMISSIONS = PERMISSIONS.filter(
  ([key]) => key !== 'onlineOrders' || env.onlineStoreEnabled,
);

export function PermissionsDialog({ member, onClose }) {
  const updatePermissions = useUpdateStaffPermissions();
  const [permissions, setPermissions] = useState(() =>
    Object.fromEntries(PERMISSIONS.map(([key]) => [key, Boolean(member.permissions?.[key])])),
  );

  async function handleSubmit() {
    try {
      await updatePermissions.mutateAsync({ userId: member.id, permissions });
      toast.success(`Permissions saved for ${member.name}.`);
      onClose();
    } catch {
      // The dialog shows `updatePermissions.error`.
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Permissions for ${member.name}`}
      description={
        member.role === 'cashier'
          ? 'Turn on what this cashier may do besides selling. Each switch also opens its pages, and voids and returns or reports show every sale.'
          : 'Turn off what this manager should not do. Void supplier payments and Cost at the till stay off until you turn them on.'
      }
      pendingLabel="Saving..."
      pending={updatePermissions.isPending}
      error={updatePermissions.error}
      onSubmit={handleSubmit}
    >
      <ul className="grid gap-4">
        {VISIBLE_PERMISSIONS.map(([key, label, description]) => (
          <li key={key} className="flex items-start justify-between gap-4">
            <div className="grid gap-1">
              <Label htmlFor={`permission-${key}`}>{label}</Label>
              <p id={`permission-${key}-hint`} className="text-sm text-muted-foreground">
                {description}
              </p>
            </div>
            <Switch
              id={`permission-${key}`}
              aria-describedby={`permission-${key}-hint`}
              checked={permissions[key]}
              onCheckedChange={(checked) =>
                setPermissions((current) => ({ ...current, [key]: checked }))
              }
            />
          </li>
        ))}
      </ul>
    </FormDialog>
  );
}
