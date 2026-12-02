# Catalog & Inventory Service

Owns product catalog and atomic stock reservations backed by MySQL (`catalog_db`) and TypeORM pessimistic row locking.

## Run Locally
```bash
npm install
PORT=3001 DB_HOST=localhost DB_PORT=3307 DB_USER=catalog_user DB_PASSWORD=catalog_password DB_NAME=catalog_db npm run start:dev
```
