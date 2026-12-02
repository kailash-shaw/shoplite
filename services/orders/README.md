# Orders Service

Owns carts, orders, idempotency keys, circuit-breaker protected Inventory calls, simulated payment, compensating stock releases, and RabbitMQ domain events (`OrderConfirmed` / `OrderFailed`).

## Run Locally
```bash
npm install
PORT=3002 DB_HOST=localhost DB_PORT=3308 DB_USER=orders_user DB_PASSWORD=orders_password DB_NAME=orders_db INVENTORY_SERVICE_URL=http://localhost:3001 npm run start:dev
```
