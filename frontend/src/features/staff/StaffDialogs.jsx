import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { useCreateStaff, useSetStaffPassword, useUpdateStaff } from './use-staff';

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
