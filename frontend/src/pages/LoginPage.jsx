import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { LogIn } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { PasswordInput } from '@/components/form/PasswordInput';
import { SubmitButton } from '@/components/form/SubmitButton';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { useAuth } from '@/features/auth/auth-context';
import { useFormState } from '@/hooks/use-form-state';
import { collectErrors, fieldErrorsFromApi, validateEmail } from '@/lib/validation';

export function LoginPage() {
  const { login } = useAuth();
  const location = useLocation();
  const { values, errors, setErrors, handleChange } = useFormState({ email: '', password: '' });
  const [formError, setFormError] = useState(null);
  const [pending, setPending] = useState(false);

  const notice = location.state?.notice;

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError(null);

    const clientErrors = collectErrors({
      email: validateEmail(values.email),
      password: values.password ? null : 'Password is required',
    });
    if (clientErrors) {
      setErrors(clientErrors);
      return;
    }

    setPending(true);
    try {
      // PublicOnlyRoute sends the signed-in user back to the page they asked for.
      await login({ email: values.email.trim(), password: values.password });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
      setFormError(error.message);
      setPending(false);
    }
  }

  return (
    <AuthLayout
      title="Sign in"
      description="Enter your email and password to continue."
      footer="Accounts are created by your shop admin."
    >
      <form className="grid gap-4" onSubmit={handleSubmit} noValidate>
        <FormAlert variant="success" message={notice} />
        <FormAlert message={formError} />

        <FormField label="Email" error={errors.email}>
          <Input
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={values.email}
            onChange={handleChange}
            autoFocus
          />
        </FormField>

        <FormField
          label="Password"
          error={errors.password}
          labelAction={
            <Link
              to="/forgot-password"
              className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Forgot password?
            </Link>
          }
        >
          <PasswordInput
            name="password"
            autoComplete="current-password"
            value={values.password}
            onChange={handleChange}
          />
        </FormField>

        <SubmitButton pending={pending} icon={LogIn} pendingLabel="Signing in...">
          Sign in
        </SubmitButton>
      </form>
    </AuthLayout>
  );
}
