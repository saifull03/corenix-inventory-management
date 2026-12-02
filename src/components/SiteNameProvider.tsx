'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';

// The server layout seeds this with the current company name from the
// database; the provider also refreshes from /api/site-settings on mount so
// a rename in Admin → Site Settings shows up without waiting for caches.
const SiteNameContext = createContext<string>('CORENIX');

export function useSiteName(): string {
  return useContext(SiteNameContext);
}

export default function SiteNameProvider({
  initialName,
  children,
}: {
  initialName: string;
  children: React.ReactNode;
}) {
  const [name, setName] = useState(initialName || 'CORENIX');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/site-settings')
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && d?.name) setName(d.name);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return <SiteNameContext.Provider value={name}>{children}</SiteNameContext.Provider>;
}
