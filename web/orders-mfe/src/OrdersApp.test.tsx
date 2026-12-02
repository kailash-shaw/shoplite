import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrdersApp } from './OrdersApp';

describe('OrdersMFE (B2, B3, B6 Contract & Double-Click Guard Tests)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('updates cart when cart:item-added v:1 event is dispatched and prevents double-click duplicate POSTs', async () => {
    let resolvePost!: (val: any) => void;
    const postPromise = new Promise((res) => {
      resolvePost = res;
    });

    const fetchMock = vi.fn((url: string, opts?: RequestInit) => {
      if (opts?.method === 'POST') {
        return postPromise;
      }
      return Promise.resolve({
        ok: true,
        json: async () => [],
      } as Response);
    });
    global.fetch = fetchMock as any;

    render(<OrdersApp apiBaseUrl="http://localhost:3000" />);

    act(() => {
      window.dispatchEvent(
        new CustomEvent('cart:item-added', {
          detail: { v: 1, productId: 'prod-1', name: 'Keyboard', price: 129, qty: 1 },
        }),
      );
    });

    expect(screen.getByText(/Keyboard/)).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /place order/i });

    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    expect(submitBtn).toBeDisabled();
    expect(submitBtn).toHaveTextContent('Placing Order...');

    const postCalls = fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST');
    expect(postCalls).toHaveLength(1);
    const headers = postCalls[0][1]?.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBeTruthy();

    await act(async () => {
      resolvePost({
        ok: true,
        json: async () => ({ id: 'ord-999', status: 'CONFIRMED', items: [{ productId: 'prod-1', qty: 1 }] }),
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('order-result')).toHaveTextContent('Order ord-999: CONFIRMED');
    });
  });

  it('displays FAILED status and failureReason when order fails', async () => {
    global.fetch = vi.fn((_url: string, opts?: RequestInit) => {
      if (opts?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: 'ord-fail-1',
            status: 'FAILED',
            failureReason: 'Payment authorization declined',
          }),
        } as Response);
      }
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }) as any;

    render(
      <OrdersApp
        apiBaseUrl="http://localhost:3000"
        initialCart={[{ productId: 'prod-1', name: 'Keyboard', price: 129, qty: 1 }]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /place order/i }));

    await waitFor(() => {
      expect(screen.getByTestId('order-result')).toHaveTextContent('FAILED');
      expect(screen.getByTestId('order-result')).toHaveTextContent(
        'Payment authorization declined',
      );
    });
  });
});
