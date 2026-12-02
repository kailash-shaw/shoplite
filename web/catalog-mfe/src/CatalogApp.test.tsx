import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CatalogApp } from './CatalogApp';
import { CART_ITEM_ADDED_EVENT, CartItemAddedDetailV1 } from './events';

describe('CatalogMFE (B2 & B4 Contract Tests)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('lists products from Catalog service and emits typed v:1 CustomEvent on Add to Cart', async () => {
    const mockProducts = [
      { id: 'prod-1', name: 'Mechanical Keyboard', price: 129, stock: 5 },
      { id: 'prod-3', name: 'Titanium Keycap', price: 89, stock: 1 },
    ];

    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => mockProducts,
    } as Response);

    const receivedEvents: CartItemAddedDetailV1[] = [];
    window.addEventListener(CART_ITEM_ADDED_EVENT, ((e: CustomEvent<CartItemAddedDetailV1>) => {
      receivedEvents.push(e.detail);
    }) as EventListener);

    render(<CatalogApp apiBaseUrl="http://localhost:3000" />);

    await waitFor(() => {
      expect(screen.getByText('Mechanical Keyboard')).toBeInTheDocument();
      expect(screen.getByText('1 in stock')).toBeInTheDocument();
    });

    const addButtons = screen.getAllByRole('button', { name: /add to cart/i });
    fireEvent.click(addButtons[1]);

    expect(receivedEvents).toHaveLength(1);
    expect(receivedEvents[0]).toEqual({
      v: 1,
      productId: 'prod-3',
      name: 'Titanium Keycap',
      price: 89,
      qty: 1,
    });
  });
});
