import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useAuth } from '@/features/auth/auth-context';

/** "Sign out" button that asks "Sign out?" first, then signs the user out on this device. */
export function SignOutButton() {
  const { logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    setSigningOut(true);
    try {
      await logout();
    } catch {
      // logout() always clears local state, even when the request fails.
    }
  }

  return (
    <ConfirmDialog
      title="Sign out?"
      description="You will need to sign in again to use your account on this device."
      confirmLabel="Sign out"
      onConfirm={handleLogout}
    >
      <Button variant="outline" size="sm" disabled={signingOut}>
        {signingOut ? <Spinner label="Signing out" /> : <LogOut aria-hidden="true" />}
        Sign out
      </Button>
    </ConfirmDialog>
  );
}
