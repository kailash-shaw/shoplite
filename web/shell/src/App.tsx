import React, { useEffect, useState, Suspense, useMemo } from 'react';
import { RemoteErrorBoundary } from './ErrorBoundary';
import { fetchMfeManifest, loadDynamicRemote, MfeManifest } from './remoteLoader';

export interface ShellAppProps {
  manifestOverride?: MfeManifest;
  CatalogComponentOverride?: React.ComponentType<any>;
  OrdersComponentOverride?: React.ComponentType<any>;
}

export const App: React.FC<ShellAppProps> = ({
  manifestOverride,
  CatalogComponentOverride,
  OrdersComponentOverride,
}) => {
  const [route, setRoute] = useState<'/products' | '/orders'>(() =>
    window.location.pathname === '/orders' ? '/orders' : '/products',
  );
  const [cartCount, setCartCount] = useState<number>(0);
  const [manifest, setManifest] = useState<MfeManifest | null>(manifestOverride || null);
  const [manifestError, setManifestError] = useState<string | null>(null);

  useEffect(() => {
    if (manifestOverride) return;
    fetchMfeManifest()
      .then(setManifest)
      .catch((err) => setManifestError(err.message));
  }, [manifestOverride]);

  useEffect(() => {
    const onItemAdded = (e: Event) => {
      const detail = (e as CustomEvent<{ v: number; qty: number }>).detail;
      if (detail && detail.v === 1 && typeof detail.qty === 'number') {
        setCartCount((c) => c + detail.qty);
      }
    };
    const onCartCleared = () => setCartCount(0);

    window.addEventListener('cart:item-added', onItemAdded);
    window.addEventListener('cart:cleared', onCartCleared);
    return () => {
      window.removeEventListener('cart:item-added', onItemAdded);
      window.removeEventListener('cart:cleared', onCartCleared);
    };
  }, []);

  const navigate = (target: '/products' | '/orders') => {
    window.history.pushState({}, '', target);
    setRoute(target);
  };

  const CatalogRemote = useMemo(() => {
    if (CatalogComponentOverride) return CatalogComponentOverride;
    if (!manifest) return null;
    return loadDynamicRemote(
      manifest.remotes.catalog_mfe.url,
      manifest.remotes.catalog_mfe.module,
    );
  }, [manifest, CatalogComponentOverride]);

  const OrdersRemote = useMemo(() => {
    if (OrdersComponentOverride) return OrdersComponentOverride;
    if (!manifest) return null;
    return loadDynamicRemote(
      manifest.remotes.orders_mfe.url,
      manifest.remotes.orders_mfe.module,
    );
  }, [manifest, OrdersComponentOverride]);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header
        style={{
          background: '#0f172a',
          color: '#ffffff',
          padding: '14px 24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
          <strong style={{ fontSize: '18px', letterSpacing: '-0.02em' }}>ShopLite</strong>
          <nav style={{ display: 'flex', gap: '12px' }}>
            <button
              onClick={() => navigate('/products')}
              style={{
                background: route === '/products' ? '#1e293b' : 'transparent',
                color: '#ffffff',
                border: '1px solid #334155',
                padding: '6px 14px',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: 500,
              }}
            >
              Products
            </button>
            <button
              onClick={() => navigate('/orders')}
              style={{
                background: route === '/orders' ? '#1e293b' : 'transparent',
                color: '#ffffff',
                border: '1px solid #334155',
                padding: '6px 14px',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: 500,
              }}
            >
              Orders &amp; Cart
            </button>
          </nav>
        </div>

        <button
          onClick={() => navigate('/orders')}
          data-testid="cart-badge"
          style={{
            background: '#0284c7',
            color: '#ffffff',
            border: 'none',
            padding: '8px 14px',
            borderRadius: '999px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Cart ({cartCount})
        </button>
      </header>

      <main style={{ flex: 1 }}>
        {manifestError && (
          <div role="alert" style={{ padding: '20px', color: '#991b1b' }}>
            Manifest Error: {manifestError}
          </div>
        )}

        <div style={{ display: route === '/products' ? 'block' : 'none' }}>
          <RemoteErrorBoundary remoteName="Catalog MFE">
            <Suspense fallback={<div style={{ padding: '24px' }}>Loading Catalog MFE...</div>}>
              {CatalogRemote && <CatalogRemote apiBaseUrl={manifest?.apiBaseUrl} />}
            </Suspense>
          </RemoteErrorBoundary>
        </div>

        <div style={{ display: route === '/orders' ? 'block' : 'none' }}>
          <RemoteErrorBoundary remoteName="Orders MFE">
            <Suspense fallback={<div style={{ padding: '24px' }}>Loading Orders MFE...</div>}>
              {OrdersRemote && <OrdersRemote apiBaseUrl={manifest?.apiBaseUrl} />}
            </Suspense>
          </RemoteErrorBoundary>
        </div>
      </main>
    </div>
  );
};

export default App;
