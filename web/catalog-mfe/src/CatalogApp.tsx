import React, { useEffect, useState, useCallback } from 'react';
import { emitCartItemAdded } from './events';

export interface Product {
  id: string;
  name: string;
  price: number;
  stock: number;
}

export interface CatalogAppProps {
  apiBaseUrl?: string;
}

export const CatalogApp: React.FC<CatalogAppProps> = ({
  apiBaseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000',
}) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  const fetchProducts = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`${apiBaseUrl}/api/products`);
      if (!res.ok) {
        throw new Error(`Failed to load products (${res.status})`);
      }
      const data: Product[] = await res.json();
      setProducts(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch catalog');
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    fetchProducts();
    const handleOrderCompleted = () => {
      fetchProducts();
    };
    window.addEventListener('order:completed', handleOrderCompleted);
    return () => window.removeEventListener('order:completed', handleOrderCompleted);
  }, [fetchProducts]);

  const handleAddToCart = (product: Product) => {
    if (product.stock <= 0) return;
    emitCartItemAdded({
      productId: product.id,
      name: product.name,
      price: product.price,
      qty: 1,
    });
    setAddedFeedback(`Added "${product.name}" to cart`);
    setTimeout(() => setAddedFeedback(null), 2000);
  };

  return (
    <div style={{ padding: '24px', maxWidth: '960px', margin: '0 auto' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '20px',
        }}
      >
        <div>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: '#0284c7',
              background: '#e0f2fe',
              padding: '3px 8px',
              borderRadius: '4px',
            }}
          >
            Catalog Team MFE (:5001)
          </span>
          <h2 style={{ margin: '8px 0 4px', color: '#0f172a' }}>Product Catalog</h2>
          <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
            Live inventory levels from Catalog &amp; Inventory Service
          </p>
        </div>
        <button
          onClick={fetchProducts}
          style={{
            padding: '8px 14px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            cursor: 'pointer',
            fontWeight: 500,
          }}
        >
          Refresh Stock
        </button>
      </div>

      {addedFeedback && (
        <div
          role="status"
          style={{
            padding: '10px 14px',
            background: '#ecfdf5',
            border: '1px solid #6ee7b7',
            color: '#065f46',
            borderRadius: '6px',
            marginBottom: '16px',
            fontSize: '14px',
          }}
        >
          {addedFeedback}
        </div>
      )}

      {loading && <p style={{ color: '#475569' }}>Loading catalog...</p>}

      {error && (
        <div
          role="alert"
          style={{
            padding: '12px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            borderRadius: '6px',
          }}
        >
          Error: {error}
        </div>
      )}

      {!loading && !error && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: '16px',
          }}
        >
          {products.map((product) => {
            const outOfStock = product.stock <= 0;
            return (
              <div
                key={product.id}
                data-testid={`product-card-${product.id}`}
                style={{
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '8px',
                    }}
                  >
                    <span style={{ fontSize: '12px', color: '#94a3b8' }}>{product.id}</span>
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: '999px',
                        background: outOfStock
                          ? '#fee2e2'
                          : product.stock === 1
                          ? '#fef3c7'
                          : '#dcfce7',
                        color: outOfStock
                          ? '#991b1b'
                          : product.stock === 1
                          ? '#92400e'
                          : '#166534',
                      }}
                    >
                      {outOfStock ? 'Out of stock' : `${product.stock} in stock`}
                    </span>
                  </div>
                  <h3 style={{ margin: '0 0 8px', fontSize: '16px', color: '#1e293b' }}>
                    {product.name}
                  </h3>
                  <p style={{ margin: '0 0 16px', fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>
                    ${Number(product.price).toFixed(2)}
                  </p>
                </div>

                <button
                  disabled={outOfStock}
                  onClick={() => handleAddToCart(product)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '6px',
                    border: 'none',
                    background: outOfStock ? '#cbd5e1' : '#0284c7',
                    color: '#ffffff',
                    fontWeight: 600,
                    cursor: outOfStock ? 'not-allowed' : 'pointer',
                  }}
                >
                  {outOfStock ? 'Sold Out' : 'Add to Cart'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default CatalogApp;
