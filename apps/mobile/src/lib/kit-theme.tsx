import type { ReactNode } from 'react';

import { KitProvider } from '@/lib/kit';
import { useStore } from '@/lib/store';

/** Brand tokens: rose accent, near-black dark surfaces, soft grey light surfaces. */
export function AppTheme({ children }: { children: ReactNode }) {
  const scheme = useStore((s) => s.prefs.theme);
  return (
    <KitProvider
      scheme={scheme}
      accent="#E11D48"
      radius={16}
      colors={{
        light: { background: '#F5F5F7', card: '#FFFFFF', border: '#E7E7EC', muted: '#EDEDF1' },
        dark: { background: '#09090B', card: '#141417', popover: '#1B1B1F', border: '#26262C', muted: '#1F1F24' },
      }}
    >
      {children}
    </KitProvider>
  );
}
