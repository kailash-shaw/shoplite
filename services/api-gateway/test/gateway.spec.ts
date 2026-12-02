import { CorrelationMiddleware } from '../src/correlation.middleware';
import { GatewayService } from '../src/gateway.service';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('API Gateway Unit Tests', () => {
  describe('CorrelationMiddleware', () => {
    it('generates X-Correlation-Id when missing and sets response header', () => {
      const middleware = new CorrelationMiddleware();
      const req: any = {
        method: 'GET',
        originalUrl: '/api/products',
        headers: {},
        header: jest.fn().mockReturnValue(undefined),
      };
      const res: any = {
        statusCode: 200,
        setHeader: jest.fn(),
        on: jest.fn(),
      };
      const next = jest.fn();

      middleware.use(req, res, next);

      expect(req.headers['x-correlation-id']).toBeDefined();
      expect(typeof req.headers['x-correlation-id']).toBe('string');
      expect(res.setHeader).toHaveBeenCalledWith(
        'X-Correlation-Id',
        req.headers['x-correlation-id'],
      );
      expect(next).toHaveBeenCalled();
    });

    it('preserves incoming X-Correlation-Id header', () => {
      const middleware = new CorrelationMiddleware();
      const req: any = {
        method: 'POST',
        originalUrl: '/api/orders',
        headers: { 'x-correlation-id': 'corr-12345' },
        header: jest.fn().mockReturnValue('corr-12345'),
      };
      const res: any = {
        statusCode: 201,
        setHeader: jest.fn(),
        on: jest.fn(),
      };
      const next = jest.fn();

      middleware.use(req, res, next);

      expect(req.headers['x-correlation-id']).toBe('corr-12345');
      expect(res.setHeader).toHaveBeenCalledWith('X-Correlation-Id', 'corr-12345');
    });
  });

  describe('GatewayService', () => {
    it('forwards Idempotency-Key and X-Correlation-Id headers to Orders service', async () => {
      const service = new GatewayService();
      mockedAxios.request.mockResolvedValueOnce({
        status: 201,
        data: { id: 'ord-1', status: 'CONFIRMED' },
      });

      const result = await service.forwardRequest(
        'orders',
        'POST',
        '/orders',
        { items: [{ productId: 'prod-1', qty: 1 }] },
        {
          'x-correlation-id': 'corr-abc',
          'idempotency-key': 'idem-xyz',
        },
      );

      expect(result.status).toBe(201);
      expect(mockedAxios.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'X-Correlation-Id': 'corr-abc',
            'Idempotency-Key': 'idem-xyz',
          }),
        }),
      );
    });
  });
});
