import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AppearanceSection } from '@/features/profile/AppearanceSection';
import { AvatarSection } from '@/features/profile/AvatarSection';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { EmailForm, PasswordForm, PersonalInfoForm } from '@/features/profile/ProfileForms';
import { ShortcutKeysSection } from '@/features/profile/ShortcutKeysSection';

function Section({ id, title, description, children }) {
  return (
    <Card id={id} className="scroll-mt-4">
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function ProfilePage() {
  const { user } = useAuth();
  const { hash } = useLocation();
  // The shortcuts window links to #shortcuts.
  useEffect(() => {
    if (hash) {
      document.getElementById(hash.slice(1))?.scrollIntoView();
    }
  }, [hash]);

  return (
    <div className="grid gap-6">
      <PageHeader title="Profile" description="Manage your personal details, security, and theme." />

      <Section title="Profile picture" description="Shown next to your name and on the staff list.">
        <AvatarSection />
      </Section>

      <Section title="Personal information" description="Your display name.">
        <PersonalInfoForm />
      </Section>

      <Section title="Email" description="The address you use to sign in and receive reset links.">
        <EmailForm />
      </Section>

      <Section
        title="Password"
        description="Changing your password signs out all your other devices."
      >
        <PasswordForm />
      </Section>

      <Section title="Appearance" description="Choose a theme. Saved in this browser.">
        <AppearanceSection />
      </Section>

      {can(user, 'sell') && (
        <Section
          id="shortcuts"
          title="Keyboard shortcuts"
          description="Your own keys for the till. Saved on your account, so they work on every computer."
        >
          <ShortcutKeysSection />
        </Section>
      )}
    </div>
  );
}
