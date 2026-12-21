import { useEffect, useRef } from 'react';
import { PrintArea } from '@/components/PrintArea';

/** Puts `children` in the print area and opens the print dialog once. A new `key` prints again. */
export function PrintOnce({ children }) {
  // StrictMode runs effects twice in development; the ref keeps it to one print dialog.
  const printed = useRef(false);

  useEffect(() => {
    if (!printed.current) {
      printed.current = true;
      window.print();
    }
  }, []);

  return <PrintArea>{children}</PrintArea>;
}
