import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Renders `children` into a `.print-area` element at the end of <body>. It is hidden on screen
 * and is the only thing printed (see index.css), so a page calls `window.print()` while it is mounted.
 * `className` lets receipts and labels set their own print size.
 */
export function PrintArea({ className, children }) {
  const [container] = useState(() => {
    const element = document.createElement('div');
    element.className = 'print-area';
    return element;
  });

  useEffect(() => {
    document.body.append(container);
    return () => container.remove();
  }, [container]);

  return createPortal(<div className={className}>{children}</div>, container);
}
