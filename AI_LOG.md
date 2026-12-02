# AI Assistance Log (`AI_LOG.md`)

### Entry 1 — Monorepo & Service Boundary Scaffolding
- **Prompt**: *"Scaffold a NestJS monorepo with three services (api-gateway, catalog-inventory, orders) using TypeORM, MySQL, and RabbitMQ, ensuring zero shared database entities between catalog and orders."*
- **What AI Produced**: Generated separate NestJS applications with independent `package.json`, `TypeOrmModule` configs, and Dockerfiles, plus an API Gateway using `http-proxy-middleware`.
- **Accepted vs. Rejected/Corrected**:
  - *Accepted*: Independent TypeORM entities and separate MySQL databases (`catalog_db` and `orders_db`) in `docker-compose.yml`.
  - *Corrected*: AI initially placed shared DTO interfaces in a root `libs/shared` folder imported by both services. Rejected that to prevent coupling; duplicated minimal boundary DTOs per service to preserve independent deployability.

### Entry 2 — Atomic Stock Reservation & Concurrency Protection
- **Prompt**: *"Implement POST /reservations and DELETE /reservations/:orderId in catalog-inventory using TypeORM transactions so concurrent requests for stock=1 never oversell."*
- **What AI Produced**: Used `dataSource.transaction()` with `findOne` and `stock -= qty`.
- **Accepted vs. Rejected/Corrected**:
  - *Rejected/Corrected*: Plain `findOne` inside a transaction under MySQL `REPEATABLE READ` still allows two concurrent transactions to read `stock = 1` before either writes, causing a lost update or deadlock. Rewrote the query to sort `productIds` deterministically (preventing deadlocks) and acquire pessimistic row locks via `.setLock('pessimistic_write')` (`SELECT ... FOR UPDATE`), plus a `UNIQUE` constraint on `order_id` for reservation idempotency.

### Entry 3 — Orders Resilience: Idempotency, Circuit Breaker & Compensation
- **Prompt**: *"Implement POST /orders in Orders service with Idempotency-Key header, bounded retries with backoff, a circuit breaker for Inventory calls, and compensating release on payment failure."*
- **What AI Produced**: Used `axios` with a `while` retry loop and stored idempotency keys in an in-memory `Map`.
- **Accepted vs. Rejected/Corrected**:
  - *Rejected/Corrected*: In-memory idempotency fails across container restarts or multiple replicas. Replaced with a dedicated `idempotency_keys` table in `orders_db` with a unique key constraint, alongside an explicit state machine circuit breaker (`CLOSED` -> `OPEN` -> `HALF_OPEN`) and bounded exponential backoff + jitter on `800ms` timeout calls.

### Entry 4 — Vite Module Federation & Runtime Manifest
- **Prompt**: *"Create a React + Vite shell on port 5000 and two remotes (catalog-mfe on 5001, orders-mfe on 5002) using @originjs/vite-plugin-federation, loading remote URLs from /mfe-manifest.json at runtime."*
- **What AI Produced**: Standard `vite-plugin-federation` config with static `remotes` URLs in `vite.config.ts` and shared `react` / `react-dom`.
- **Accepted vs. Rejected/Corrected**:
  - *Accepted*: Singleton configuration (`singleton: true`, `requiredVersion`) for `react` and `react-dom`, plus custom `ErrorBoundary` wrappers per remote.
  - *Corrected*: Hard-coded remote URLs in `vite.config.ts` violate requirement B-4 (changing remote URL without rebuilding the shell). Configured dynamic runtime remote loading via `__federation_method_setRemote` driven by fetching `/mfe-manifest.json` at startup.

### Entry 5 — Unit & Acceptance Test Suites
- **Prompt**: *"Write Jest unit tests for concurrency oversell, idempotency, payment compensation, circuit breaker fail-fast, and Vitest unit tests for MFE custom event contracts and error boundaries."*
- **What AI Produced**: Unit tests mocking TypeORM repositories and HTTP clients, plus Vitest + React Testing Library specs.
- **Accepted vs. Rejected/Corrected**:
  - *Accepted*: Verification of `pessimistic_write` locking order, `Idempotency-Key` replay, `DELETE /reservations/:orderId` compensation on `PAYMENT_FAIL_RATE=1`, and `ErrorBoundary` fallback rendering.
  - *Corrected*: Fixed a flaky timer assertion in the circuit breaker test by mocking `Date.now()` deterministically.
