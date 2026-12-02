import { Controller, Get, Post, Delete, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { GatewayService } from './gateway.service';

@Controller()
export class GatewayController {
  constructor(private readonly gatewayService: GatewayService) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'api-gateway', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  async ready(@Res() res: Response) {
    const result = await this.gatewayService.checkHealth();
    const statusCode = result.status === 'ok' ? 200 : 503;
    return res.status(statusCode).json(result);
  }

  @Get(['api/products', 'products'])
  async proxyProducts(@Req() req: Request, @Res() res: Response) {
    const result = await this.gatewayService.forwardRequest(
      'catalog',
      req.method,
      '/products',
      req.body,
      req.headers,
    );
    return res.status(result.status).json(result.data);
  }

  @Get(['api/products/:id', 'products/:id'])
  async proxyProduct(@Req() req: Request, @Res() res: Response) {
    const result = await this.gatewayService.forwardRequest(
      'catalog',
      req.method,
      `/products/${req.params.id}`,
      req.body,
      req.headers,
    );
    return res.status(result.status).json(result.data);
  }

  @Post(['api/reservations', 'reservations'])
  async proxyCreateReservation(@Req() req: Request, @Res() res: Response) {
    const result = await this.gatewayService.forwardRequest(
      'catalog',
      req.method,
      '/reservations',
      req.body,
      req.headers,
    );
    return res.status(result.status).json(result.data);
  }

  @Delete(['api/reservations/:orderId', 'reservations/:orderId'])
  async proxyReleaseReservation(@Req() req: Request, @Res() res: Response) {
    const result = await this.gatewayService.forwardRequest(
      'catalog',
      req.method,
      `/reservations/${req.params.orderId}`,
      req.body,
      req.headers,
    );
    return res.status(result.status).json(result.data);
  }

  @Post(['api/orders', 'orders'])
  async proxyCreateOrder(@Req() req: Request, @Res() res: Response) {
    const result = await this.gatewayService.forwardRequest(
      'orders',
      req.method,
      '/orders',
      req.body,
      req.headers,
    );
    return res.status(result.status).json(result.data);
  }

  @Get(['api/orders', 'orders'])
  async proxyListOrders(@Req() req: Request, @Res() res: Response) {
    const result = await this.gatewayService.forwardRequest(
      'orders',
      req.method,
      '/orders',
      req.body,
      req.headers,
    );
    return res.status(result.status).json(result.data);
  }

  @Get(['api/orders/:id', 'orders/:id'])
  async proxyGetOrder(@Req() req: Request, @Res() res: Response) {
    const result = await this.gatewayService.forwardRequest(
      'orders',
      req.method,
      `/orders/${req.params.id}`,
      req.body,
      req.headers,
    );
    return res.status(result.status).json(result.data);
  }
}
