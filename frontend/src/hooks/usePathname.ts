import { useCallback, useEffect, useState } from 'react';

/** Minimal History API path routing (used for `/admin`). */
export function usePathname() {
  const [pathname, setPathname] = useState(() =>
    typeof window === 'undefined' ? '/' : window.location.pathname
  );

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname) return;
    window.history.pushState(null, '', to);
    setPathname(to);
  }, []);

  return { pathname, navigate };
}

export const isAdminPath = (p: string) => p === '/admin' || p.startsWith('/admin/');
