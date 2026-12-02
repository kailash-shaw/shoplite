import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import axios, { AxiosRequestConfig, Method } from 'axios';

@Injectable()
export class GatewayService {
  private readonly catalogUrl = process.env.CATALOG_SERVICE_URL || 'http://localhost:3001';
  private readonly ordersUrl = process.env.ORDERS_SERVICE_URL || 'http://localhost:3002';

  async forwardRequest(
    target: 'catalog' | 'orders',
    method: string,
    path: string,
    body: unknown,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<{ status: number; data: unknown }> {
    const baseUrl = target === 'catalog' ? this.catalogUrl : this.ordersUrl;
    const url = `${baseUrl}${path}`;

    const forwardedHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (headers['x-correlation-id']) {
      forwardedHeaders['X-Correlation-Id'] = String(headers['x-correlation-id']);
    }
    if (headers['idempotency-key']) {
      forwardedHeaders['Idempotency-Key'] = String(headers['idempotency-key']);
    }

    const config: AxiosRequestConfig = {
      method: method as Method,
      url,
      headers: forwardedHeaders,
      data: ['POST', 'PUT', 'PATCH'].includes(method.toUpperCase()) ? body : undefined,
      timeout: 5000,
      validateStatus: () => true,
    };

    try {
      const response = await axios.request(config);
      return { status: response.status, data: response.data };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Upstream service unreachable';
      throw new HttpException(
        {
          message: `Upstream ${target} service unavailable`,
          reason: message,
        },
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  async checkHealth(): Promise<{
    status: string;
    dependencies: Record<string, string>;
  }> {
    const check = async (url: string) => {
      try {
        const res = await axios.get(`${url}/health`, { timeout: 1000 });
        return res.status === 200 ? 'up' : 'degraded';
      } catch {
        return 'down';
      }
    };

    const [catalog, orders] = await Promise.all([
      check(this.catalogUrl),
      check(this.ordersUrl),
    ]);

    return {
      status: catalog === 'up' && orders === 'up' ? 'ok' : 'degraded',
      dependencies: {
        catalogInventory: catalog,
        ordersService: orders,
      },
    };
  }
}
