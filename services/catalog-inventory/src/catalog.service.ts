import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Product } from './entities/product.entity';
import { Reservation, ReservationStatus } from './entities/reservation.entity';
import { CreateReservationDto } from './dto/create-reservation.dto';

export const SEED_PRODUCTS: Array<{ id: string; name: string; price: number; stock: number }> = [
  { id: 'prod-1', name: 'Mechanical Keyboard (75%)', price: 129.0, stock: 12 },
  { id: 'prod-2', name: '4K USB-C Studio Monitor', price: 399.0, stock: 5 },
  { id: 'prod-3', name: 'Limited Edition Titanium Keycap', price: 89.0, stock: 1 }, // Concurrency test item
  { id: 'prod-4', name: 'Ergonomic Wireless Mouse', price: 79.0, stock: 20 },
  { id: 'prod-5', name: 'Noise-Cancelling Desk Mat', price: 45.0, stock: 15 },
];

@Injectable()
export class CatalogService implements OnModuleInit {
  private readonly logger = new Logger(CatalogService.name);

  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    @InjectRepository(Reservation)
    private readonly reservationRepo: Repository<Reservation>,
    private readonly dataSource: DataSource,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    await this.seedProducts();
  }

  async seedProducts(): Promise<void> {
    const count = await this.productRepo.count();
    if (count === 0) {
      for (const item of SEED_PRODUCTS) {
        await this.productRepo.save(this.productRepo.create(item));
      }
      this.logger.log('Seeded 5 initial products into catalog_db');
    }
  }

  async findAll(): Promise<Product[]> {
    const products = await this.productRepo.find({ order: { id: 'ASC' } });
    return products.map((p) => ({ ...p, price: Number(p.price) }));
  }

  async findOne(id: string): Promise<Product> {
    const product = await this.productRepo.findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException(`Product ${id} not found`);
    }
    return { ...product, price: Number(product.price) };
  }

  /**
   * Atomically reserves stock for all items in the order or none.
   * Uses pessimistic write locks (`SELECT ... FOR UPDATE`) sorted by productId
   * to prevent deadlocks and guarantee stock never goes negative.
   */
  async createReservation(
    dto: CreateReservationDto,
    correlationId = 'unknown',
  ): Promise<Reservation> {
    const aggregated = new Map<string, number>();
    for (const item of dto.items) {
      if (item.qty <= 0) {
        throw new BadRequestException('Quantity must be at least 1');
      }
      aggregated.set(item.productId, (aggregated.get(item.productId) || 0) + item.qty);
    }

    const sortedProductIds = Array.from(aggregated.keys()).sort();

    return await this.dataSource.transaction(async (manager) => {
      const existing = await manager
        .createQueryBuilder(Reservation, 'res')
        .setLock('pessimistic_write')
        .where('res.orderId = :orderId', { orderId: dto.orderId })
        .getOne();

      if (existing) {
        if (existing.status === ReservationStatus.RELEASED) {
          throw new ConflictException(`Reservation for order ${dto.orderId} was already released`);
        }
        this.logger.log(
          JSON.stringify({
            service: 'catalog-inventory',
            correlationId,
            action: 'reservation_idempotent_hit',
            orderId: dto.orderId,
          }),
        );
        return existing;
      }

      const lockedProducts = new Map<string, Product>();
      for (const productId of sortedProductIds) {
        const product = await manager
          .createQueryBuilder(Product, 'p')
          .setLock('pessimistic_write')
          .where('p.id = :id', { id: productId })
          .getOne();

        if (!product) {
          throw new NotFoundException(`Product ${productId} not found`);
        }
        lockedProducts.set(productId, product);
      }

      for (const productId of sortedProductIds) {
        const requiredQty = aggregated.get(productId)!;
        const product = lockedProducts.get(productId)!;
        if (product.stock < requiredQty) {
          this.logger.warn(
            JSON.stringify({
              service: 'catalog-inventory',
              correlationId,
              action: 'reservation_insufficient_stock',
              orderId: dto.orderId,
              productId,
              requested: requiredQty,
              available: product.stock,
            }),
          );
          throw new ConflictException(
            `Insufficient stock for product ${product.name} (${productId}): requested ${requiredQty}, available ${product.stock}`,
          );
        }
      }

      const normalizedItems = sortedProductIds.map((productId) => ({
        productId,
        qty: aggregated.get(productId)!,
      }));

      for (const item of normalizedItems) {
        const product = lockedProducts.get(item.productId)!;
        product.stock -= item.qty;
        await manager.save(Product, product);
      }

      const reservation = manager.create(Reservation, {
        orderId: dto.orderId,
        items: normalizedItems,
        status: ReservationStatus.ACTIVE,
      });

      const saved = await manager.save(Reservation, reservation);
      this.logger.log(
        JSON.stringify({
          service: 'catalog-inventory',
          correlationId,
          action: 'reservation_created',
          orderId: dto.orderId,
          items: normalizedItems,
        }),
      );
      return saved;
    });
  }

  /**
   * Compensating action: releases reserved stock back to products.
   */
  async releaseReservation(
    orderId: string,
    correlationId = 'unknown',
  ): Promise<{ orderId: string; status: ReservationStatus }> {
    return await this.dataSource.transaction(async (manager) => {
      const reservation = await manager
        .createQueryBuilder(Reservation, 'res')
        .setLock('pessimistic_write')
        .where('res.orderId = :orderId', { orderId })
        .getOne();

      if (!reservation) {
        return { orderId, status: ReservationStatus.RELEASED };
      }

      if (reservation.status === ReservationStatus.RELEASED) {
        return { orderId, status: ReservationStatus.RELEASED };
      }

      if (reservation.status === ReservationStatus.CONFIRMED) {
        throw new ConflictException(`Cannot release already confirmed reservation for order ${orderId}`);
      }

      const sortedItems = [...reservation.items].sort((a, b) =>
        a.productId.localeCompare(b.productId),
      );

      for (const item of sortedItems) {
        const product = await manager
          .createQueryBuilder(Product, 'p')
          .setLock('pessimistic_write')
          .where('p.id = :id', { id: item.productId })
          .getOne();

        if (product) {
          product.stock += item.qty;
          await manager.save(Product, product);
        }
      }

      reservation.status = ReservationStatus.RELEASED;
      await manager.save(Reservation, reservation);

      this.logger.log(
        JSON.stringify({
          service: 'catalog-inventory',
          correlationId,
          action: 'reservation_released',
          orderId,
        }),
      );

      return { orderId, status: ReservationStatus.RELEASED };
    });
  }

  async confirmReservation(orderId: string, correlationId = 'unknown'): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const reservation = await manager
        .createQueryBuilder(Reservation, 'res')
        .setLock('pessimistic_write')
        .where('res.orderId = :orderId', { orderId })
        .getOne();

      if (reservation && reservation.status === ReservationStatus.ACTIVE) {
        reservation.status = ReservationStatus.CONFIRMED;
        await manager.save(Reservation, reservation);
        this.logger.log(
          JSON.stringify({
            service: 'catalog-inventory',
            correlationId,
            action: 'reservation_confirmed',
            orderId,
          }),
        );
      }
    });
  }

  async checkDatabaseHealth(): Promise<boolean> {
    try {
      await this.dataSource.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
