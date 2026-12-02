import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { App } from './App';

describe('Shell MFE (B1, B2, B3 Isolation & Event Badge Tests)', () => {
  const mockManifest = {
    apiBaseUrl: 'http://localhost:3000',
    remotes: {
      catalog_mfe: { url: 'http://localhost:5001/assets/remoteEntry.js', module: './CatalogApp' },
      orders_mfe: { url: 'http://localhost:5002/assets/remoteEntry.js', module: './OrdersApp' },
    },
  };

  it('B-2: increments header cart badge when cart:item-added v:1 event is emitted', () => {
    const DummyCatalog = () => <div>Catalog Loaded</div>;
    const DummyOrders = () => <div>Orders Loaded</div>;

    render(
      <App
        manifestOverride={mockManifest}
        CatalogComponentOverride={DummyCatalog}
        OrdersComponentOverride={DummyOrders}
      />,
    );

    expect(screen.getByTestId('cart-badge')).toHaveTextContent('Cart (0)');

    act(() => {
      window.dispatchEvent(
        new CustomEvent('cart:item-added', {
          detail: { v: 1, productId: 'prod-1', qty: 2 },
        }),
      );
    });

    expect(screen.getByTestId('cart-badge')).toHaveTextContent('Cart (2)');
  });

  it('B-3: isolates a broken Catalog remote inside ErrorBoundary without crashing Shell or Orders MFE', () => {
    const BrokenCatalog = () => {
      throw new Error('Remote chunk failed to fetch');
    };
    const WorkingOrders = () => <div>Orders MFE Still Works</div>;

    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <App
        manifestOverride={mockManifest}
        CatalogComponentOverride={BrokenCatalog}
        OrdersComponentOverride={WorkingOrders}
      />,
    );

    expect(screen.getByTestId('fallback-Catalog MFE')).toHaveTextContent(
      'Catalog MFE is temporarily unavailable',
    );

    fireEvent.click(screen.getByRole('button', { name: /orders & cart/i }));
    expect(screen.getByText('Orders MFE Still Works')).toBeInTheDocument();
  });
});
