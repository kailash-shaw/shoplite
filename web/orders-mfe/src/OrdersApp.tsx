import React, { useEffect, useState, useRef } from 'react';

export interface CartItem {
  productId: string;
  name: string;
  price: number;
  qty: number;
}

export interface OrderRecord {
  id: string;
  status: 'PENDING' | 'CONFIRMED' | 'FAILED';
  failureReason?: string | null;
  items: Array<{ productId: string; qty: number }>;
  correlationId?: string;
}

export interface OrdersAppProps {
  apiBaseUrl?: string;
  initialCart?: CartItem[];
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const OrdersApp: React.FC<OrdersAppProps> = ({
  apiBaseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000',
  initialCart = [],
}) => {
  const [cart, setCart] = useState<CartItem[]>(initialCart);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [lastOrder, setLastOrder] = useState<OrderRecord | null>(null);
  const [ordersHistory, setOrdersHistory] = useState<OrderRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  const submitInFlightRef = useRef<boolean>(false);
  const activeIdempotencyKeyRef = useRef<string | null>(null);

  const fetchOrders = async () => {
    try {
      const res = await fetch(`${apiBaseUrl}/api/orders`);
      if (res.ok) {
        const data = await res.json();
        setOrdersHistory(data);
      }
    } catch {
      // Ignore background history fetch failures
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [apiBaseUrl]);

  useEffect(() => {
    const handleItemAdded = (event: Event) => {
      const customEvent = event as CustomEvent<{
        v: number;
        productId: string;
        name?: string;
        price?: number;
        qty: number;
      }>;
      const detail = customEvent.detail;
      if (!detail || detail.v !== 1 || !detail.productId) return;

      activeIdempotencyKeyRef.current = null;

      setCart((prev) => {
        const existingIndex = prev.findIndex((item) => item.productId === detail.productId);
        if (existingIndex >= 0) {
          const updated = [...prev];
          updated[existingIndex] = {
            ...updated[existingIndex],
            qty: updated[existingIndex].qty + detail.qty,
          };
          return updated;
        }
        return [
          ...prev,
          {
            productId: detail.productId,
            name: detail.name || detail.productId,
            price: detail.price ?? 0,
            qty: detail.qty,
          },
        ];
      });
    };

    window.addEventListener('cart:item-added', handleItemAdded);
    return () => window.removeEventListener('cart:item-added', handleItemAdded);
  }, []);

  const clearCart = () => {
    setCart([]);
    activeIdempotencyKeyRef.current = null;
    window.dispatchEvent(new CustomEvent('cart:cleared', { detail: { v: 1 } }));
  };

  const handlePlaceOrder = async () => {
    if (cart.length === 0 || submitInFlightRef.current || submitting) {
      return;
    }

    submitInFlightRef.current = true;
    setSubmitting(true);
    setError(null);

    if (!activeIdempotencyKeyRef.current) {
      activeIdempotencyKeyRef.current = generateIdempotencyKey();
    }
    const idempotencyKey = activeIdempotencyKeyRef.current;

    try {
      const res = await fetch(`${apiBaseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          items: cart.map((c) => ({ productId: c.productId, qty: c.qty })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || `Order failed (${res.status})`);
      }

      setLastOrder(data);
      if (data.status === 'CONFIRMED') {
        clearCart();
      } else {
        activeIdempotencyKeyRef.current = null;
      }

      window.dispatchEvent(new CustomEvent('order:completed', { detail: { v: 1, order: data } }));
      await fetchOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit order');
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const totalAmount = cart.reduce((sum, item) => sum + item.price * item.qty, 0);

  return (
    <div style={{ padding: '24px', maxWidth: '960px', margin: '0 auto' }}>
      <div style={{ marginBottom: '20px' }}>
        <span
          style={{
            fontSize: '11px',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: '#7c3aed',
            background: '#ede9fe',
            padding: '3px 8px',
            borderRadius: '4px',
          }}
        >
          Orders Team MFE (:5002)
        </span>
        <h2 style={{ margin: '8px 0 4px', color: '#0f172a' }}>Cart &amp; Checkout</h2>
        <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
          Idempotent checkout with automatic stock reservation &amp; failure compensation
        </p>
      </div>

      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '10px',
          padding: '20px',
          marginBottom: '24px',
        }}
      >
        <h3 style={{ marginTop: 0, fontSize: '16px', color: '#1e293b' }}>Current Cart</h3>

        {cart.length === 0 ? (
          <p style={{ color: '#64748b', fontSize: '14px' }}>
            Your cart is empty. Add items from the Catalog.
          </p>
        ) : (
          <>
            <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 16px' }}>
              {cart.map((item) => (
                <li
                  key={item.productId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '10px 0',
                    borderBottom: '1px solid #f1f5f9',
                  }}
                >
                  <span>
                    <strong>{item.name}</strong> ({item.productId}) &times; {item.qty}
                  </span>
                  <span>${(item.price * item.qty).toFixed(2)}</span>
                </li>
              ))}
            </ul>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: '16px',
              }}
            >
              <strong style={{ fontSize: '18px' }}>Total: ${totalAmount.toFixed(2)}</strong>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={clearCart}
                  disabled={submitting}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  Clear Cart
                </button>
                <button
                  type="button"
                  onClick={handlePlaceOrder}
                  disabled={submitting}
                  style={{
                    padding: '10px 20px',
                    borderRadius: '6px',
                    border: 'none',
                    background: submitting ? '#94a3b8' : '#7c3aed',
                    color: '#ffffff',
                    fontWeight: 600,
                    cursor: submitting ? 'not-allowed' : 'pointer',
                  }}
                >
                  {submitting ? 'Placing Order...' : 'Place Order'}
                </button>
              </div>
            </div>
          </>
        )}

        {error && (
          <div
            role="alert"
            style={{
              marginTop: '16px',
              padding: '12px',
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#991b1b',
              borderRadius: '6px',
            }}
          >
            {error}
          </div>
        )}

        {lastOrder && (
          <div
            data-testid="order-result"
            style={{
              marginTop: '16px',
              padding: '14px',
              borderRadius: '8px',
              background: lastOrder.status === 'CONFIRMED' ? '#ecfdf5' : '#fef2f2',
              border: `1px solid ${lastOrder.status === 'CONFIRMED' ? '#6ee7b7' : '#fecaca'}`,
              color: lastOrder.status === 'CONFIRMED' ? '#065f46' : '#991b1b',
            }}
          >
            <div>
              <strong>Order {lastOrder.id}:</strong> {lastOrder.status}
            </div>
            {lastOrder.failureReason && (
              <div style={{ marginTop: '4px', fontSize: '14px' }}>
                Reason: {lastOrder.failureReason}
              </div>
            )}
          </div>
        )}
      </div>

      {ordersHistory.length > 0 && (
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '20px',
          }}
        >
          <h3 style={{ marginTop: 0, fontSize: '16px', color: '#1e293b' }}>Recent Orders</h3>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0', color: '#64748b' }}>
                <th style={{ padding: '8px' }}>Order ID</th>
                <th style={{ padding: '8px' }}>Status</th>
                <th style={{ padding: '8px' }}>Details</th>
              </tr>
            </thead>
            <tbody>
              {ordersHistory.map((ord) => (
                <tr key={ord.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '8px', fontFamily: 'monospace' }}>{ord.id}</td>
                  <td style={{ padding: '8px', fontWeight: 600 }}>{ord.status}</td>
                  <td style={{ padding: '8px', color: '#64748b' }}>
                    {ord.failureReason || 'Completed'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default OrdersApp;
