import { BadRequestException } from '@nestjs/common';
import { OrdersService } from '../src/orders.service';
import { Order, OrderStatus } from '../src/entities/order.entity';
import { InventoryClient } from '../src/inventory.client';
import { CircuitBreaker, CircuitBreakerOpenError, CircuitState } from '../src/circuit-breaker';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('OrdersService & InventoryClient Resilience Tests', () => {
  let ordersStore: Map<string, Order>;
  let mockOrderRepo: any;
  let mockInventoryClient: jest.Mocked<InventoryClient>;
  let mockPublisher: any;
  let ordersService: OrdersService;

  beforeEach(() => {
    jest.clearAllMocks();
    ordersStore = new Map<string, Order>();

    mockOrderRepo = {
      findOne: jest.fn(async ({ where }: any) => {
        if (where.id) return ordersStore.get(where.id) || null;
        if (where.idempotencyKey) {
          for (const o of ordersStore.values()) {
            if (o.idempotencyKey === where.idempotencyKey) return o;
          }
        }
        return null;
      }),
      find: jest.fn(async () => Array.from(ordersStore.values())),
      create: jest.fn((data: any) => ({ ...data })),
      save: jest.fn(async (order: Order) => {
        ordersStore.set(order.id, { ...order });
        return order;
      }),
    };

    mockInventoryClient = {
      reserveStock: jest.fn(),
      releaseStock: jest.fn(),
      getCircuitState: jest.fn().mockReturnValue('CLOSED'),
    } as any;

    mockPublisher = {
      publishOrderEvent: jest.fn().mockResolvedValue(undefined),
      isConnected: jest.fn().mockReturnValue(true),
    };

    const mockDataSource: any = { query: async () => [1] };
    ordersService = new OrdersService(
      mockOrderRepo,
      mockDataSource,
      mockInventoryClient,
      mockPublisher,
    );
  });

  afterEach(() => {
    delete process.env.PAYMENT_FAIL_RATE;
  });

  it('A-1: confirms order and publishes OrderConfirmed on successful reservation & payment', async () => {
    process.env.PAYMENT_FAIL_RATE = '0';
    mockInventoryClient.reserveStock.mockResolvedValueOnce(undefined);

    const order = await ordersService.createOrder(
      { items: [{ productId: 'prod-1', qty: 1 }] },
      'idem-happy-1',
      'corr-happy-1',
    );

    expect(order.status).toBe(OrderStatus.CONFIRMED);
    expect(order.failureReason).toBeNull();
    expect(mockInventoryClient.reserveStock).toHaveBeenCalledTimes(1);
    expect(mockPublisher.publishOrderEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'OrderConfirmed',
        orderId: order.id,
      }),
      'corr-happy-1',
    );
  });

  it('A-2: releases stock reservation and marks order FAILED when payment fails', async () => {
    process.env.PAYMENT_FAIL_RATE = '1';
    mockInventoryClient.reserveStock.mockResolvedValueOnce(undefined);
    mockInventoryClient.releaseStock.mockResolvedValueOnce(undefined);

    const order = await ordersService.createOrder(
      { items: [{ productId: 'prod-1', qty: 2 }] },
      'idem-pay-fail',
      'corr-pay-fail',
    );

    expect(order.status).toBe(OrderStatus.FAILED);
    expect(order.failureReason).toContain('Payment authorization declined');
    expect(mockInventoryClient.releaseStock).toHaveBeenCalledWith(order.id, 'corr-pay-fail');
    expect(mockPublisher.publishOrderEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'OrderFailed',
        orderId: order.id,
      }),
      'corr-pay-fail',
    );
  });

  it('A-3: returns exact same order without double-reserving on duplicate Idempotency-Key', async () => {
    process.env.PAYMENT_FAIL_RATE = '0';
    mockInventoryClient.reserveStock.mockResolvedValue(undefined);

    const first = await ordersService.createOrder(
      { items: [{ productId: 'prod-1', qty: 1 }] },
      'idem-dup-key',
      'corr-1',
    );
    const second = await ordersService.createOrder(
      { items: [{ productId: 'prod-1', qty: 1 }] },
      'idem-dup-key',
      'corr-2',
    );

    expect(first.id).toBe(second.id);
    expect(mockInventoryClient.reserveStock).toHaveBeenCalledTimes(1);
  });

  it('rejects missing Idempotency-Key header with BadRequestException', async () => {
    await expect(
      ordersService.createOrder({ items: [{ productId: 'prod-1', qty: 1 }] }, ''),
    ).rejects.toThrow(BadRequestException);
  });

  it('A-5: marks order FAILED with clear reason when Inventory is down / circuit breaker opens', async () => {
    mockInventoryClient.reserveStock.mockRejectedValueOnce(
      new CircuitBreakerOpenError('Inventory service unavailable (circuit breaker OPEN) — failing fast'),
    );

    const order = await ordersService.createOrder(
      { items: [{ productId: 'prod-1', qty: 1 }] },
      'idem-down-1',
      'corr-down-1',
    );

    expect(order.status).toBe(OrderStatus.FAILED);
    expect(order.failureReason).toContain('circuit breaker OPEN');
    expect(mockInventoryClient.releaseStock).not.toHaveBeenCalled();
  });

  it('CircuitBreaker transitions from CLOSED -> OPEN after threshold failures and fails fast', async () => {
    const breaker = new CircuitBreaker(2, 10000);
    expect(breaker.getState()).toBe(CircuitState.CLOSED);

    await expect(
      breaker.execute(async () => {
        throw new Error('Timeout');
      }),
    ).rejects.toThrow('Timeout');

    await expect(
      breaker.execute(async () => {
        throw new Error('Timeout');
      }),
    ).rejects.toThrow('Timeout');

    expect(breaker.getState()).toBe(CircuitState.OPEN);

    const fn = jest.fn();
    await expect(breaker.execute(fn)).rejects.toThrow(CircuitBreakerOpenError);
    expect(fn).not.toHaveBeenCalled();
  });

  it('InventoryClient retries transient timeouts with same orderId and passes X-Correlation-Id', async () => {
    process.env.INVENTORY_MAX_RETRIES = '1';
    process.env.INVENTORY_TIMEOUT_MS = '200';
    const client = new InventoryClient();

    mockedAxios.post
      .mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout of 200ms exceeded' })
      .mockResolvedValueOnce({ status: 201, data: { orderId: 'ord-retry-1' } });

    await client.reserveStock(
      { orderId: 'ord-retry-1', items: [{ productId: 'prod-1', qty: 1 }] },
      'corr-retry-xyz',
    );

    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    expect(mockedAxios.post).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/reservations'),
      { orderId: 'ord-retry-1', items: [{ productId: 'prod-1', qty: 1 }] },
      expect.objectContaining({
        timeout: 200,
        headers: expect.objectContaining({ 'X-Correlation-Id': 'corr-retry-xyz' }),
      }),
    );
  });
});
