import { Suspense, lazy, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@grafana-design/design-tokens/tokens.css';
import '@grafana-design/fonts/fonts.css';
import { PageProvider, pageReady } from '@grafana/pages';
import { GlossaryLayer } from './Glossary';
import { Recover } from './Recover';

const App = lazy(() => import('./App').then(m => ({ default: m.App })));

// Inside Suspense, so it runs once the app itself has mounted.
function Ready() {
  useEffect(pageReady, []);
  return null;
}
function Root() {
  return <><GlossaryLayer /><Suspense fallback={null}><Recover><App /></Recover><Ready /></Suspense></>;
}
createRoot(document.getElementById('root')!).render(
  <PageProvider>
    <Root />
  </PageProvider>
);
