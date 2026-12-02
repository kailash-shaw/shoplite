import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Order } from './entities/order.entity';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { InventoryClient } from './inventory.client';
import { RabbitMqPublisher } from './rabbitmq.publisher';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'mysql',
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 3308,
      username: process.env.DB_USER || 'orders_user',
      password: process.env.DB_PASSWORD || 'orders_password',
      database: process.env.DB_NAME || 'orders_db',
      entities: [Order],
      synchronize: true,
    }),
    TypeOrmModule.forFeature([Order]),
  ],
  controllers: [OrdersController],
  providers: [OrdersService, InventoryClient, RabbitMqPublisher],
})
export class AppModule {}
