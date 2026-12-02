import { ConflictException, NotFoundException } from '@nestjs/common';
import { CatalogService } from '../src/catalog.service';
import { Product } from '../src/entities/product.entity';
import { Reservation, ReservationStatus } from '../src/entities/reservation.entity';

class MockTransactionalDatabase {
  public products = new Map<string, Product>();
  public reservations = new Map<string, Reservation>();
  private lockQueue: Promise<void> = Promise.resolve();

  async transaction<T>(cb: (manager: any) => Promise<T>): Promise<T> {
    let releaseLock!: () => void;
    const prevLock = this.lockQueue;
    this.lockQueue = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    await prevLock;

    const productSnapshot = new Map(
      Array.from(this.products.entries()).map(([k, v]) => [k, { ...v }]),
    );
    const reservationSnapshot = new Map(
      Array.from(this.reservations.entries()).map(([k, v]) => [
        k,
        { ...v, items: [...v.items] },
      ]),
    );

    const manager = {
      createQueryBuilder: (entity: any) => {
        let whereParams: any = {};
        const qb: any = {
          setLock: () => qb,
          where: (_sql: string, params: any) => {
            whereParams = params;
            return qb;
          },
          getOne: async () => {
            await Promise.resolve();
            if (entity === Product) {
              return this.products.get(whereParams.id) || null;
            }
            if (entity === Reservation) {
              return this.reservations.get(whereParams.orderId) || null;
            }
            return null;
          },
        };
        return qb;
      },
      create: (_entity: any, data: any) => ({ ...data }),
      save: async (entity: any, record: any) => {
        if (entity === Product) {
          this.products.set(record.id, { ...record });
          return record;
        }
        if (entity === Reservation) {
          this.reservations.set(record.orderId, { ...record });
          return record;
        }
        return record;
      },
    };

    try {
      const result = await cb(manager);
      releaseLock();
      return result;
    } catch (err) {
      this.products = productSnapshot;
      this.reservations = reservationSnapshot;
      releaseLock();
      throw err;
    }
  }
}

describe('CatalogService (Atomic Reservations, Concurrency & Compensation)', () => {
  let db: MockTransactionalDatabase;
  let service: CatalogService;

  beforeEach(() => {
    db = new MockTransactionalDatabase();
    db.products.set('prod-1', {
      id: 'prod-1',
      name: 'Keyboard',
      price: 129,
      stock: 10,
      updatedAt: new Date(),
    });
    db.products.set('prod-3', {
      id: 'prod-3',
      name: 'Limited Keycap',
      price: 89,
      stock: 1,
      updatedAt: new Date(),
    });

    const mockProductRepo: any = {
      find: async () => Array.from(db.products.values()),
      findOne: async ({ where }: any) => db.products.get(where.id) || null,
    };
    const mockReservationRepo: any = {};
    const mockDataSource: any = {
      transaction: (cb: any) => db.transaction(cb),
      query: async () => [1],
    };

    service = new CatalogService(mockProductRepo, mockReservationRepo, mockDataSource);
  });

  it('A-4: prevents overselling when two concurrent reservations race for stock=1', async () => {
    const [res1, res2] = await Promise.allSettled([
      service.createReservation(
        { orderId: 'order-race-1', items: [{ productId: 'prod-3', qty: 1 }] },
        'corr-1',
      ),
      service.createReservation(
        { orderId: 'order-race-2', items: [{ productId: 'prod-3', qty: 1 }] },
        'corr-2',
      ),
    ]);

    const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
    const rejected = [res1, res2].filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
    expect(db.products.get('prod-3')?.stock).toBe(0);
  });

  it('reserves all items atomically or rolls back all if any single item lacks stock', async () => {
    await expect(
      service.createReservation({
        orderId: 'order-atomic-fail',
        items: [
          { productId: 'prod-1', qty: 2 },
          { productId: 'prod-3', qty: 2 },
        ],
      }),
    ).rejects.toThrow(ConflictException);

    expect(db.products.get('prod-1')?.stock).toBe(10);
    expect(db.products.get('prod-3')?.stock).toBe(1);
    expect(db.reservations.has('order-atomic-fail')).toBe(false);
  });

  it('is idempotent when POST /reservations is retried with the same orderId', async () => {
    const first = await service.createReservation({
      orderId: 'order-idem-1',
      items: [{ productId: 'prod-1', qty: 3 }],
    });
    const second = await service.createReservation({
      orderId: 'order-idem-1',
      items: [{ productId: 'prod-1', qty: 3 }],
    });

    expect(first.orderId).toBe(second.orderId);
    expect(db.products.get('prod-1')?.stock).toBe(7);
  });

  it('A-2: releases stock idempotently when DELETE /reservations/:orderId is called', async () => {
    await service.createReservation({
      orderId: 'order-comp-1',
      items: [{ productId: 'prod-1', qty: 4 }],
    });
    expect(db.products.get('prod-1')?.stock).toBe(6);

    const release1 = await service.releaseReservation('order-comp-1');
    expect(release1.status).toBe(ReservationStatus.RELEASED);
    expect(db.products.get('prod-1')?.stock).toBe(10);

    const release2 = await service.releaseReservation('order-comp-1');
    expect(release2.status).toBe(ReservationStatus.RELEASED);
    expect(db.products.get('prod-1')?.stock).toBe(10);
  });

  it('throws NotFoundException for non-existent product', async () => {
    await expect(
      service.createReservation({
        orderId: 'order-missing',
        items: [{ productId: 'prod-999', qty: 1 }],
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
