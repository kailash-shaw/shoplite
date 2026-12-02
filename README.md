# ShopLite — Microservices & Micro-Frontends Platform

A distributed order platform built with **NestJS**, **TypeORM**, **MySQL 8**, **RabbitMQ**, **API Gateway**, and **React + Vite Module Federation**.

## Architecture Overview

| Component                     | Port     | Tech Stack                                           | Responsibility                                                                                                                      |
| ----------------------------- | -------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **API Gateway**         | `3000` | NestJS, Express Proxy, Helmet/CORS                   | Edge gateway, `X-Correlation-Id` injection, request routing                                                                       |
| **Catalog & Inventory** | `3001` | NestJS, TypeORM, MySQL (`catalog_db`), RabbitMQ    | Product catalog, pessimistic locked stock reservations (`SELECT ... FOR UPDATE`), compensations                                   |
| **Orders Service**      | `3002` | NestJS, TypeORM, MySQL (`orders_db`), RabbitMQ     | Idempotent order orchestration, circuit breaker + bounded retry on Inventory HTTP calls, simulated payment, domain event publishing |
| **Shell MFE**           | `5000` | React 18, Vite, `@originjs/vite-plugin-federation` | Host container, runtime `/mfe-manifest.json` loader, per-remote React Error Boundaries, cart badge counter                        |
| **Catalog MFE**         | `5001` | React 18, Vite Module Federation                     | Product browsing with live stock, emits typed `CustomEvent('cart:item-added')`                                                    |
| **Orders MFE**          | `5002` | React 18, Vite Module Federation                     | Listens to cart events, double-click guarded checkout with `Idempotency-Key`, live order status                                   |

## Quick Start (One Command)

```bash
docker compose up --build
```

- **Shell Web App**: http://localhost:5000
- **Catalog MFE (Standalone)**: http://localhost:5001
- **Orders MFE (Standalone)**: http://localhost:5002
- **API Gateway**: http://localhost:3000
- **RabbitMQ Management UI**: http://localhost:15672 (`guest` / `guest`)

## Running the Microservices Locally

Prefer running the NestJS services directly instead of Docker? Start the infrastructure first (MySQL + RabbitMQ), then run each service:

### API Gateway (port 3000)

```bash
cd services/api-gateway
npm install
npm run start        # production build -> node dist/main.js
# or for watch mode: npm run start:dev
```

### Catalog & Inventory (port 3001)

```bash
cd services/catalog-inventory
npm install
npm run start        # or: npm run start:dev
```

Required environment variables (defaults are already correct for local infrastructure):

- `DB_HOST=localhost`, `DB_PORT=3307`, `DB_USER=catalog_user`, `DB_PASSWORD=catalog_password`, `DB_NAME=catalog_db`
- `RABBITMQ_URL=amqp://guest:guest@localhost:5672`

### Orders Service (port 3002)

```bash
cd services/orders
npm install
npm run start        # or: npm run start:dev
```

Required environment variables (defaults are already correct for local infrastructure):

- `DB_HOST=localhost`, `DB_PORT=3308`, `DB_USER=orders_user`, `DB_PASSWORD=orders_password`, `DB_NAME=orders_db`
- `INVENTORY_SERVICE_URL=http://localhost:3001`
- `RABBITMQ_URL=amqp://guest:guest@localhost:5672`

## Running the Micro-Frontends Locally

```bash
# Shell host (port 5000)
cd web/shell && npm install && npm run dev

# Catalog MFE (port 5001)
cd web/catalog-mfe && npm install && npm run dev

# Orders MFE (port 5002)
cd web/orders-mfe && npm install && npm run dev
```

The micro-frontends talk to the API Gateway via `VITE_API_BASE_URL` (defaults to `http://localhost:3000`). When running via the shell, the API base URL comes from the runtime `/mfe-manifest.json`.

## Running Unit & Integration Tests

Each service and micro-frontend contains comprehensive unit test suites covering concurrency, idempotency, circuit breaking, compensation, and MFE contracts:

```bash
# Run tests per service
cd services/catalog-inventory && npm install && npm test
cd services/orders && npm install && npm test
cd services/api-gateway && npm install && npm test

# Run tests per micro-frontend
cd web/shell && npm install && npm test
cd web/catalog-mfe && npm install && npm test
cd web/orders-mfe && npm install && npm test
```

## Automated Acceptance Verification (Checks A-1 to A-6)

Once `docker compose up` is running, run the automated acceptance suite to verify happy path, payment failure stock release, idempotency, concurrency oversell protection, fail-fast circuit breaker, and cross-service `X-Correlation-Id` propagation:

```bash
node scripts/verify-acceptance.js
```
