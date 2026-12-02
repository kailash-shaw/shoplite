import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import * as amqp from 'amqplib';
import { CatalogService } from './catalog.service';

@Injectable()
export class RabbitMqConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqConsumer.name);
  private connection: amqp.ChannelModel | null = null;
  private channel: amqp.Channel | null = null;
  private readonly exchange = 'shoplite.events';

  constructor(private readonly catalogService: CatalogService) {}

  async onModuleInit(): Promise<void> {
    const url = process.env.RABBITMQ_URL;
    if (!url || process.env.NODE_ENV === 'test') {
      return;
    }
    await this.connectWithRetry(url);
  }

  private async connectWithRetry(url: string, retries = 10): Promise<void> {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const conn = await amqp.connect(url);
        const ch = await conn.createChannel();
        await ch.assertExchange(this.exchange, 'topic', { durable: true });

        const q = await ch.assertQueue('catalog.order-events', { durable: true });
        await ch.bindQueue(q.queue, this.exchange, 'order.confirmed');
        await ch.bindQueue(q.queue, this.exchange, 'order.failed');

        await ch.consume(q.queue, async (msg) => {
          if (!msg) return;
          const correlationId = (msg.properties.headers?.['x-correlation-id'] as string) || 'unknown';
          try {
            const payload = JSON.parse(msg.content.toString());
            const routingKey = msg.fields.routingKey;
            this.logger.log(
              JSON.stringify({
                service: 'catalog-inventory',
                correlationId,
                event: routingKey,
                orderId: payload.orderId,
              }),
            );

            if (routingKey === 'order.confirmed' && payload.orderId) {
              await this.catalogService.confirmReservation(payload.orderId, correlationId);
            } else if (routingKey === 'order.failed' && payload.orderId) {
              await this.catalogService.releaseReservation(payload.orderId, correlationId);
            }
            ch.ack(msg);
          } catch (err) {
            this.logger.error(
              JSON.stringify({
                service: 'catalog-inventory',
                correlationId,
                error: err instanceof Error ? err.message : 'Failed processing message',
              }),
            );
            ch.nack(msg, false, false);
          }
        });

        this.connection = conn;
        this.channel = ch;
        this.logger.log('Connected to RabbitMQ and listening for order events');
        return;
      } catch {
        this.logger.warn(`RabbitMQ connection attempt ${attempt}/${retries} failed`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  isConnected(): boolean {
    return this.connection !== null && this.channel !== null;
  }

  async onModuleDestroy(): Promise<void> {
    await this.channel?.close().catch(() => {});
    await this.connection?.close().catch(() => {});
  }
}