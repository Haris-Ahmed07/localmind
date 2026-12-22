import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { shareIdFromPath } from './share/shareApi.js';
import './index.css';

// The component gallery is for development only. Vite removes this branch from production builds.
const Gallery = import.meta.env.DEV ? lazy(() => import('./dev/UiGallery.js').then((m) => ({ default: m.UiGallery }))) : null;
const SharedChatPage = lazy(() => import('./share/SharedChatPage.js').then((m) => ({ default: m.SharedChatPage })));
const isGalleryHash = (): boolean => window.location.hash.startsWith('#/dev/ui');

function Root() {
  // A share link (/s/<id>) opens a read-only page. It skips the app, so it needs no API key and shows no admin data.
  const shareId = shareIdFromPath(window.location.pathname);
  const [gallery, setGallery] = useState(isGalleryHash);
  useEffect(() => {
    const onChange = (): void => setGallery(isGalleryHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  if (Gallery && gallery) {
    return (
      <Suspense fallback={null}>
        <Gallery />
      </Suspense>
    );
  }
  if (shareId) {
    return (
      <Suspense fallback={null}>
        <SharedChatPage id={shareId} />
      </Suspense>
    );
  }
  return <App />;
}

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');
createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
