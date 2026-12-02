import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { CatalogService } from './catalog.service';
import { CreateReservationDto } from './dto/create-reservation.dto';
import { RabbitMqConsumer } from './rabbitmq.consumer';

@Controller()
export class CatalogController {
  constructor(
    private readonly catalogService: CatalogService,
    private readonly rabbitConsumer: RabbitMqConsumer,
  ) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'catalog-inventory', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  async ready(@Res() res: Response) {
    const dbOk = await this.catalogService.checkDatabaseHealth();
    const statusCode = dbOk ? 200 : 503;
    return res.status(statusCode).json({
      status: dbOk ? 'ok' : 'not_ready',
      dependencies: {
        mysql: dbOk ? 'up' : 'down',
        rabbitmq: this.rabbitConsumer.isConnected() ? 'up' : 'disconnected',
      },
    });
  }

  @Get('products')
  async getProducts() {
    return this.catalogService.findAll();
  }

  @Get('products/:id')
  async getProduct(@Param('id') id: string) {
    return this.catalogService.findOne(id);
  }

  @Post('reservations')
  @HttpCode(HttpStatus.CREATED)
  async createReservation(
    @Body() dto: CreateReservationDto,
    @Headers('x-correlation-id') correlationId?: string,
  ) {
    return this.catalogService.createReservation(dto, correlationId || 'unknown');
  }

  @Delete('reservations/:orderId')
  async deleteReservation(
    @Param('orderId') orderId: string,
    @Headers('x-correlation-id') correlationId?: string,
  ) {
    return this.catalogService.releaseReservation(orderId, correlationId || 'unknown');
  }
}
