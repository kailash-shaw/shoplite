import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import * as amqp from 'amqplib';

export interface OrderDomainEvent {
  eventType: 'OrderConfirmed' | 'OrderFailed';
  orderId: string;
  items: Array<{ productId: string; qty: number }>;
  reason?: string | null;
  timestamp: string;
}

@Injectable()
export class RabbitMqPublisher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqPublisher.name);
  private connection: amqp.ChannelModel | null = null;
  private channel: amqp.Channel | null = null;
  private readonly exchange = 'shoplite.events';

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
        this.connection = conn;
        this.channel = ch;
        this.logger.log('Orders publisher connected to RabbitMQ');
        return;
      } catch {
        this.logger.warn(`RabbitMQ publisher connection attempt ${attempt}/${retries} failed`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  async publishOrderEvent(event: OrderDomainEvent, correlationId: string): Promise<void> {
    const routingKey = event.eventType === 'OrderConfirmed' ? 'order.confirmed' : 'order.failed';
    this.logger.log(
      JSON.stringify({
        service: 'orders',
        correlationId,
        action: 'publish_domain_event',
        eventType: event.eventType,
        orderId: event.orderId,
      }),
    );

    if (!this.channel) {
      return;
    }

    this.channel.publish(
      this.exchange,
      routingKey,
      Buffer.from(JSON.stringify(event)),
      {
        persistent: true,
        contentType: 'application/json',
        headers: {
          'x-correlation-id': correlationId,
        },
      },
    );
  }

  isConnected(): boolean {
    return this.connection !== null && this.channel !== null;
  }

  async onModuleDestroy(): Promise<void> {
    await this.channel?.close().catch(() => {});
    await this.connection?.close().catch(() => {});
  }
}