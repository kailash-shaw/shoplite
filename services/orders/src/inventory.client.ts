import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosError } from 'axios';
import { CircuitBreaker, CircuitBreakerOpenError } from './circuit-breaker';

export interface ReservationRequest {
  orderId: string;
  items: Array<{ productId: string; qty: number }>;
}

@Injectable()
export class InventoryClient {
  private readonly logger = new Logger(InventoryClient.name);
  private readonly baseUrl = process.env.INVENTORY_SERVICE_URL || 'http://localhost:3001';
  private readonly timeoutMs = Number(process.env.INVENTORY_TIMEOUT_MS) || 800;
  private readonly maxRetries = Number(process.env.INVENTORY_MAX_RETRIES) || 2;
  private readonly breaker = new CircuitBreaker(3, 10000);

  getCircuitState(): string {
    return this.breaker.getState();
  }

  async reserveStock(payload: ReservationRequest, correlationId: string): Promise<void> {
    return this.breaker.execute(async () => {
      let lastError: Error | null = null;

      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        try {
          await axios.post(`${this.baseUrl}/reservations`, payload, {
            timeout: this.timeoutMs,
            headers: {
              'Content-Type': 'application/json',
              'X-Correlation-Id': correlationId,
            },
          });
          return;
        } catch (err) {
          const axiosErr = err as AxiosError<{ message?: string }>;
          const status = axiosErr.response?.status;

          if (status && status >= 400 && status < 500) {
            const msg = axiosErr.response?.data?.message || `Inventory rejected reservation (${status})`;
            const domainErr = new Error(msg);
            (domainErr as any).isBusinessError = true;
            throw domainErr;
          }

          lastError = new Error(
            axiosErr.code === 'ECONNABORTED'
              ? `Inventory reservation timed out after ${this.timeoutMs}ms`
              : `Inventory service unreachable: ${axiosErr.message}`,
          );

          this.logger.warn(
            JSON.stringify({
              service: 'orders',
              correlationId,
              action: 'inventory_reserve_retry',
              attempt: attempt + 1,
              maxRetries: this.maxRetries,
              error: lastError.message,
            }),
          );

          if (attempt < this.maxRetries) {
            const backoffMs = 50 * Math.pow(2, attempt);
            await new Promise((r) => setTimeout(r, backoffMs));
          }
        }
      }

      throw lastError || new Error('Inventory reservation failed');
    }).catch((err) => {
      if ((err as any).isBusinessError) {
        (this.breaker as any).onSuccess();
      }
      if (err instanceof CircuitBreakerOpenError) {
        this.logger.warn(
          JSON.stringify({
            service: 'orders',
            correlationId,
            action: 'inventory_circuit_open',
            orderId: payload.orderId,
          }),
        );
      }
      throw err;
    });
  }

  async releaseStock(orderId: string, correlationId: string): Promise<void> {
    try {
      await axios.delete(`${this.baseUrl}/reservations/${orderId}`, {
        timeout: this.timeoutMs,
        headers: {
          'X-Correlation-Id': correlationId,
        },
      });
      this.logger.log(
        JSON.stringify({
          service: 'orders',
          correlationId,
          action: 'inventory_compensation_released',
          orderId,
        }),
      );
    } catch (err) {
      this.logger.error(
        JSON.stringify({
          service: 'orders',
          correlationId,
          action: 'inventory_compensation_failed',
          orderId,
          error: err instanceof Error ? err.message : 'Unknown error',
        }),
      );
    }
  }
}
