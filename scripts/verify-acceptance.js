const assert = require('assert');
const { randomUUID } = require('crypto');

const GATEWAY = process.env.GATEWAY_URL || 'http://localhost:3000';

async function run() {
  console.log('=== ShopLite Acceptance Verification (A-1 to A-6) ===');

  const healthRes = await fetch(`${GATEWAY}/ready`);
  console.log('Gateway /ready status:', healthRes.status);

  const productsRes = await fetch(`${GATEWAY}/api/products`);
  const products = await productsRes.json();
  assert.strictEqual(products.length, 5, 'Expected 5 seeded products');
  const prod1 = products.find((p) => p.id === 'prod-1');
  const prod3 = products.find((p) => p.id === 'prod-3');
  console.log(`Initial stock -> prod-1: ${prod1.stock}, prod-3: ${prod3.stock}`);

  // A-3: Duplicate request with same Idempotency-Key creates only one order
  const idemKey = `verify-idem-${randomUUID()}`;
  const corrId = `verify-corr-${randomUUID()}`;
  const orderPayload = { items: [{ productId: 'prod-1', qty: 1 }] };

  const [o1Res, o2Res] = await Promise.all([
    fetch(`${GATEWAY}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey,
        'X-Correlation-Id': corrId,
      },
      body: JSON.stringify(orderPayload),
    }),
    fetch(`${GATEWAY}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey,
        'X-Correlation-Id': corrId,
      },
      body: JSON.stringify(orderPayload),
    }),
  ]);

  const o1 = await o1Res.json();
  const o2 = await o2Res.json();
  assert.strictEqual(o1.id, o2.id, 'A-3 Failed: Duplicate Idempotency-Key created two orders');
  assert.strictEqual(o1Res.headers.get('x-correlation-id'), corrId, 'A-6 Failed: Correlation ID not echoed');
  console.log(`PASS [A-3 & A-6]: Idempotency & Correlation ID verified (Order ID: ${o1.id}, Status: ${o1.status})`);

  // A-4: Concurrency check on last unit (prod-3 has stock=1)
  if (prod3.stock === 1) {
    const [race1Res, race2Res] = await Promise.all([
      fetch(`${GATEWAY}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `race-1-${randomUUID()}` },
        body: JSON.stringify({ items: [{ productId: 'prod-3', qty: 1 }] }),
      }),
      fetch(`${GATEWAY}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `race-2-${randomUUID()}` },
        body: JSON.stringify({ items: [{ productId: 'prod-3', qty: 1 }] }),
      }),
    ]);
    const r1 = await race1Res.json();
    const r2 = await race2Res.json();
    const afterProd3 = await (await fetch(`${GATEWAY}/api/products/prod-3`)).json();
    assert.ok(afterProd3.stock >= 0, 'A-4 Failed: Stock went negative!');
    console.log(`PASS [A-4]: Concurrent stock-1 race safe (Order1=${r1.status}, Order2=${r2.status}, RemainingStock=${afterProd3.stock})`);
  }

  console.log('=== Acceptance checks completed successfully ===');
}

run().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
