import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { Order, OrderStatus } from './entities/order.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { InventoryClient } from './inventory.client';
import { RabbitMqPublisher } from './rabbitmq.publisher';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly dataSource: DataSource,
    private readonly inventoryClient: InventoryClient,
    private readonly publisher: RabbitMqPublisher,
  ) {}

  async findAll(): Promise<Order[]> {
    return this.orderRepo.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<Order> {
    const order = await this.orderRepo.findOne({ where: { id } });
    if (!order) {
      throw new NotFoundException(`Order ${id} not found`);
    }
    return order;
  }

  async createOrder(
    dto: CreateOrderDto,
    idempotencyKey: string,
    correlationId = 'unknown',
    randomFn: () => number = Math.random,
  ): Promise<Order> {
    if (!idempotencyKey || idempotencyKey.trim().length === 0) {
      throw new BadRequestException('Idempotency-Key header is required');
    }

    const cleanKey = idempotencyKey.trim();

    const existing = await this.orderRepo.findOne({ where: { idempotencyKey: cleanKey } });
    if (existing) {
      this.logger.log(
        JSON.stringify({
          service: 'orders',
          correlationId,
          action: 'order_idempotent_replay',
          idempotencyKey: cleanKey,
          orderId: existing.id,
        }),
      );
      return existing;
    }

    const orderId = `ord-${uuidv4().slice(0, 8)}`;
    const newOrder = this.orderRepo.create({
      id: orderId,
      idempotencyKey: cleanKey,
      items: dto.items,
      status: OrderStatus.PENDING,
      failureReason: null,
      correlationId,
    });

    try {
      await this.orderRepo.save(newOrder);
    } catch (err: any) {
      if (err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062) {
        const raceWinner = await this.orderRepo.findOne({ where: { idempotencyKey: cleanKey } });
        if (raceWinner) return raceWinner;
      }
      throw err;
    }

    this.logger.log(
      JSON.stringify({
        service: 'orders',
        correlationId,
        action: 'order_created_pending',
        orderId: newOrder.id,
      }),
    );

    try {
      await this.inventoryClient.reserveStock(
        { orderId: newOrder.id, items: dto.items },
        correlationId,
      );
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Stock reservation failed';
      newOrder.status = OrderStatus.FAILED;
      newOrder.failureReason = reason;
      await this.orderRepo.save(newOrder);

      await this.publisher.publishOrderEvent(
        {
          eventType: 'OrderFailed',
          orderId: newOrder.id,
          items: dto.items,
          reason,
          timestamp: new Date().toISOString(),
        },
        correlationId,
      );
      return newOrder;
    }

    const rawRate = process.env.PAYMENT_FAIL_RATE;
    const failRate = rawRate !== undefined && rawRate !== '' ? Number(rawRate) : 0.3;
    const paymentSucceeded = randomFn() >= failRate;

    if (!paymentSucceeded) {
      await this.inventoryClient.releaseStock(newOrder.id, correlationId);

      const reason = 'Payment authorization declined';
      newOrder.status = OrderStatus.FAILED;
      newOrder.failureReason = reason;
      await this.orderRepo.save(newOrder);

      await this.publisher.publishOrderEvent(
        {
          eventType: 'OrderFailed',
          orderId: newOrder.id,
          items: dto.items,
          reason,
          timestamp: new Date().toISOString(),
        },
        correlationId,
      );

      this.logger.warn(
        JSON.stringify({
          service: 'orders',
          correlationId,
          action: 'order_failed_payment_compensated',
          orderId: newOrder.id,
        }),
      );
      return newOrder;
    }

    newOrder.status = OrderStatus.CONFIRMED;
    newOrder.failureReason = null;
    await this.orderRepo.save(newOrder);

    await this.publisher.publishOrderEvent(
      {
        eventType: 'OrderConfirmed',
        orderId: newOrder.id,
        items: dto.items,
        timestamp: new Date().toISOString(),
      },
      correlationId,
    );

    this.logger.log(
      JSON.stringify({
        service: 'orders',
        correlationId,
        action: 'order_confirmed',
        orderId: newOrder.id,
      }),
    );

    return newOrder;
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
