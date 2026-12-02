# ShopLite Architecture & Design Decisions

## C1. Core Architectural Questions

### 1. Why Reservation is Synchronous HTTP, Confirmation is an Event, and When to Flip
- **Why synchronous reservation**: Stock is a hard physical constraint with high contention (e.g., last unit). Customers need immediate checkout feedback rather than discovering hours later that an item was out of stock. Synchronous HTTP with `SELECT ... FOR UPDATE` gives immediate ACID guarantees before charging the customer.
- **Why asynchronous confirmation (`OrderConfirmed` / `OrderFailed`)**: Downstream tasks (email receipts, analytics, loyalty points, warehouse picking) do not block checkout latency. Publishing events to RabbitMQ decouples Orders from downstream consumers and absorbs traffic spikes.
- **When to flip to asynchronous reservation**: During flash sales (e.g., 10,000 req/sec on limited drops) or when Inventory p99 latency degrades. You accept orders into a `PENDING_ALLOCATION` state via queue, confirm asynchronously, and notify the user via WebSocket/SSE or email.

### 2. Real Payment Service Saga: Orchestration vs. Choreography
- **Choice: Orchestration** (led by the Orders Service as the Saga Orchestrator).
- **Why**: Checkout has an explicit linear workflow with strict compensation semantics (`Reserve Stock` -> `Authorize Payment` -> `Confirm Order` or `Release Stock`). With choreography, distributed state tracking becomes opaque—debugging why a failed payment didn't trigger a stock release requires correlating events across three brokers/services. Orchestration keeps the state machine (`PENDING` -> `RESERVED` -> `CONFIRMED` / `COMPENSATING` -> `FAILED`) explicit in one place, simplifying timeouts, retries, and observability.

### 3. Crash Recovery: Orders Dies After Reserving Stock Before Saving Result
- **Failure window**: Inventory committed the reservation for `orderId`, then Orders crashed before committing `CONFIRMED`/`FAILED` or publishing the RabbitMQ event.
- **Three-layer defense**:
  1. **Transactional Outbox Pattern**: Orders writes the state transition and outbox event in the same local MySQL transaction. A background relay polls unpublished outbox rows and publishes to RabbitMQ idempotently.
  2. **Reservation TTL (Lease Expiry)**: Every reservation row in `catalog_db` has an `expires_at` timestamp (e.g., `NOW() + 10 minutes`). A scheduled sweeper in Catalog & Inventory releases `ACTIVE` reservations whose TTL expired without confirmation.
  3. **Reconciliation Job**: A periodic worker queries Orders in `PENDING` state older than 2 minutes and either resumes payment/confirmation (leveraging idempotent reservation keys) or triggers `DELETE /reservations/{orderId}`.

### 4. Shipping a Breaking Change to `cart:item-added` Without Coordinated Release
- **Strategy: Expand-and-Contract (Dual Publishing + Tolerant Reader)**:
  1. **Versioned Envelope**: All events carry an explicit schema version (`detail: { v: 1, ... }`).
  2. **Phase 1 (Expand)**: Catalog MFE emits both `v: 1` (`{ v: 1, productId, qty }`) and `v: 2` (`{ v: 2, items: [{ sku, quantity, unitPrice }] }`)—or Orders MFE updates first to accept both `v: 1` and `v: 2` payloads via a normalizer adapter.
  3. **Phase 2 (Migrate)**: Canary deploy Orders MFE using the runtime `/mfe-manifest.json` to a subset of users and verify telemetry shows zero schema errors.
  4. **Phase 3 (Contract)**: Once all Shell sessions run the updated Orders MFE, Catalog MFE stops emitting `v: 1`.

### 5. Production Readiness Additions
- **Service-to-Service Auth**: mTLS via service mesh (Istio/Linkerd) or short-lived JWTs signed by an internal OIDC provider, validating audience (`aud: catalog-inventory`) and scopes (`inventory:reserve`).
- **Observability**: OpenTelemetry SDK auto-instrumenting NestJS HTTP, TypeORM MySQL queries, and RabbitMQ headers, exporting distributed traces to Jaeger/Tempo, Prometheus RED metrics (Rate, Errors, Duration), and structured JSON logs shipped to Loki/ELK indexed by `X-Correlation-Id`.
- **Deployment Topology**:
  - **Edge / CDN**: CloudFront/Cloudflare serves static MFE bundles with immutable content hashes and a short-TTL (`Cache-Control: max-age=30`) `/mfe-manifest.json`.
  - **API Gateway / BFF**: Kong or AWS API Gateway handles rate limiting, JWT validation, and routes `/api/catalog/*` and `/api/orders/*` to internal Kubernetes ClusterIP services.
  - **Data Tier**: Managed MySQL (RDS Multi-AZ) with separate DB instances/schemas per team and clustered RabbitMQ with quorum queues and Dead Letter Exchanges (DLX).

---

## C2. Curveball Response: Inventory Takes 3s on 20% of Calls (Target Checkout p95 < 1.5s)
1. **Immediate Mitigation (Protect Checkout p95)**:
   - Tighten the synchronous HTTP timeout on `POST /reservations` from 800ms to **450ms** with **1 fast retry** (100ms jitter). This caps worst-case synchronous wait around ~1.0s, keeping checkout p95 well below 1.5s.
   - **Async Fallback on Timeout**: When the 450ms timeout trips (affecting the slow 20%), instead of failing the order, Orders transitions to `PENDING_RESERVATION`, enqueues a `ReserveStockCommand` to RabbitMQ, and returns `202 Accepted` immediately. The Orders MFE polls `GET /orders/{id}` (or subscribes via SSE) and displays *"Verifying stock & completing order..."*.
2. **Read vs. Write Caching Rule**:
   - **Cache stock reads (`GET /products`)**: Add a 5–10s Redis/HTTP cache with stale-while-revalidate to offload read traffic from MySQL.
   - **NEVER cache reservations (`POST /reservations`)**: Stock reservation is a linearizable write operation; caching writes causes overselling.
3. **Root Cause Investigation**:
   - Before tuning further, inspect OpenTelemetry traces and MySQL slow query logs: check if the 20% latency spike comes from lock contention on hot rows (`productId` with stock=1), missing index on `reservations(order_id)`, connection pool exhaustion, or GC pauses.
