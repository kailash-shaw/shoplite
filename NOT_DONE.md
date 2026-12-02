# What Was Skipped & How It Would Be Built (`NOT_DONE.md`)

1. **Transactional Outbox Relay Worker**
   - *Current state*: `OrdersService` persists order state in MySQL and publishes `OrderConfirmed` / `OrderFailed` directly to RabbitMQ. If the Node process crashes after `COMMIT` and before `channel.publish`, the domain event is lost.
   - *Production build*: Add an `outbox_events` table in `orders_db` written inside the same TypeORM transaction as the `Order` entity, and run a polling/CDC publisher (e.g., Debezium or a scheduled worker with `FOR UPDATE SKIP LOCKED`) to guarantee at-least-once RabbitMQ delivery.

2. **Reservation TTL Sweeper**
   - *Current state*: Reservations remain `ACTIVE` until explicitly confirmed or compensated via `DELETE /reservations/{orderId}`.
   - *Production build*: Add an `expires_at` column on `reservations` and a background cron worker in `catalog-inventory` to auto-release orphaned reservations older than 10 minutes.

3. **Authentication & Authorization (JWT / mTLS)**
   - *Current state*: Endpoints are unauthenticated; `X-Correlation-Id` is propagated across services.
   - *Production build*: Validate customer Bearer JWTs at `api-gateway` and attach signed internal service tokens (or mTLS via service mesh) so `POST /reservations` cannot be called directly by external clients.

4. **Consumer-Driven Contract Tests (Pact) & Playwright E2E**
   - *Current state*: Comprehensive Jest unit tests for backend services, Vitest unit tests for MFEs, and a Node-based acceptance verification script (`scripts/verify-acceptance.js`).
   - *Production build*: Add Pact contract tests between `orders` -> `catalog-inventory` and between `shell` -> `catalog-mfe`/`orders-mfe` in CI, plus headless Playwright tests validating live Module Federation in Chromium.
