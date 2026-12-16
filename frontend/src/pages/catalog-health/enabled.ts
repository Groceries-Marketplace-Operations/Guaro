import { lazy } from 'react';

// El espejo 5273 conserva el modo temporal. Otras instalaciones pueden habilitar la sección sin activar el login local.
export const localCatalogHealth = (import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEV_LOGIN === 'true')
  && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  && window.location.port === '5273';

export const catalogHealthEnabled = localCatalogHealth || import.meta.env.VITE_ENABLE_CATALOG_HEALTH === 'true';
export const CatalogHealthPage = catalogHealthEnabled ? lazy(() => import('./CatalogHealthPage')) : null;
