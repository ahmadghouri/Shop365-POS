import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** A "← label" link above a page's content, back to the page it was opened from. */
export function BackLink({ to, children }) {
  return (
    <Button variant="ghost" className="justify-self-start" asChild>
      <Link to={to}>
        <ArrowLeft aria-hidden="true" />
        {children}
      </Link>
    </Button>
  );
}
