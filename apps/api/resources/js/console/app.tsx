import { createInertiaApp } from '@inertiajs/react';
import { createRoot } from 'react-dom/client';

createInertiaApp({
  title: (t) => (t ? `${t} · TurantPhoto Console` : 'TurantPhoto Console'),
  // Code-split per page: the chart library only loads on the Overview page.
  resolve: (name) => import.meta.glob('./pages/**/*.tsx')[`./pages/${name}.tsx`]() as never,
  setup: ({ el, App, props }) => createRoot(el).render(<App {...props} />),
  progress: { color: '#E11D48', showSpinner: false },
});
