'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
/** Route and language changes start at the top, instantly (smooth CSS must not leave pages mid-scroll). */
export function ScrollToTop() {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}
