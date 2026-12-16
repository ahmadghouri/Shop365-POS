import { useState } from 'react';
import { PackageX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WriteOffFormDialog } from './WriteOffFormDialog';

/** Till header button: report dead, damaged or expired stock for approval. */
export function WriteOffButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        <PackageX aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">Damage / expired</span>
      </Button>
      {open && <WriteOffFormDialog onClose={() => setOpen(false)} />}
    </>
  );
}
