import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from './entities/product.entity';
import { Reservation } from './entities/reservation.entity';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { RabbitMqConsumer } from './rabbitmq.consumer';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'mysql',
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 3307,
      username: process.env.DB_USER || 'catalog_user',
      password: process.env.DB_PASSWORD || 'catalog_password',
      database: process.env.DB_NAME || 'catalog_db',
      entities: [Product, Reservation],
      synchronize: true,
    }),
    TypeOrmModule.forFeature([Product, Reservation]),
  ],
  controllers: [CatalogController],
  providers: [CatalogService, RabbitMqConsumer],
})
export class AppModule {}
