import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { InventoryClient } from './inventory.client';
import { RabbitMqPublisher } from './rabbitmq.publisher';

@Controller()
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly inventoryClient: InventoryClient,
    private readonly publisher: RabbitMqPublisher,
  ) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'orders', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  async ready(@Res() res: Response) {
    const dbOk = await this.ordersService.checkDatabaseHealth();
    const statusCode = dbOk ? 200 : 503;
    return res.status(statusCode).json({
      status: dbOk ? 'ok' : 'not_ready',
      dependencies: {
        mysql: dbOk ? 'up' : 'down',
        rabbitmq: this.publisher.isConnected() ? 'up' : 'disconnected',
        inventoryCircuit: this.inventoryClient.getCircuitState(),
      },
    });
  }

  @Get('orders')
  async listOrders() {
    return this.ordersService.findAll();
  }

  @Get('orders/:id')
  async getOrder(@Param('id') id: string) {
    return this.ordersService.findOne(id);
  }

  @Post('orders')
  @HttpCode(HttpStatus.CREATED)
  async createOrder(
    @Body() dto: CreateOrderDto,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-correlation-id') correlationId?: string,
  ) {
    return this.ordersService.createOrder(
      dto,
      idempotencyKey || '',
      correlationId || 'unknown',
    );
  }
}
