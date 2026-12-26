import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.ACCESS_TOKEN_SECRET = 'synthetic-voucher-proxy-test-secret';

const gatewayKeys = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
process.env.GATEWAY_PRIVATE_KEY = gatewayKeys.privateKey;
process.env.GATEWAY_PUBLIC_KEY = gatewayKeys.publicKey;
for (const key of [
  'GATEWAY_PRIVATE_KEY_FILE',
  'GATEWAY_PUBLIC_KEY_FILE',
  'ACCESS_TOKEN_SECRET_FILE',
  'INTERNAL_KEY_FILE',
  'REDIS_URL_FILE',
]) {
  delete process.env[key];
}

interface RecordedHit {
  upstream: 'payment-service' | 'admin-service';
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
}

const hits: RecordedHit[] = [];
let paymentServer: Server;
let adminServer: Server;
let gatewayServer: Server;
let gatewayOrigin = '';

function createMockUpstream(upstreamName: 'payment-service' | 'admin-service'): Server {
  return http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const hit: RecordedHit = {
      upstream: upstreamName,
      method: req.method || 'GET',
      url: req.url || '',
      headers: { ...req.headers },
    };
    hits.push(hit);

    res.statusCode = 200;
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        upstream: upstreamName,
        method: hit.method,
        url: hit.url,
      })
    );
  });
}

async function listen(server: Server): Promise<string> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  return `http://127.0.0.1:${addr.port}`;
}

async function closeServer(server: Server | undefined): Promise<void> {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

before(async () => {
  paymentServer = createMockUpstream('payment-service');
  adminServer = createMockUpstream('admin-service');

  process.env.PAYMENT_SERVICE_URL = await listen(paymentServer);
  process.env.ADMIN_SERVICE_URL = await listen(adminServer);

  const { default: app } = await import('../src/app');
  gatewayServer = app.listen(0, '127.0.0.1');
  await once(gatewayServer, 'listening');
  const addr = gatewayServer.address();
  assert.ok(addr && typeof addr !== 'string');
  gatewayOrigin = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await closeServer(gatewayServer);
  await closeServer(paymentServer);
  await closeServer(adminServer);
  const { redisClient } = await import('../src/config/redis');
  redisClient.disconnect();
});

test('unauthenticated requests to /api/vouchers and /api/admin/vouchers are rejected with 401', async () => {
  const beforeCount = hits.length;

  const userRes = await fetch(`${gatewayOrigin}/api/vouchers/me`);
  assert.equal(userRes.status, 401);
  await userRes.arrayBuffer();

  const adminRes = await fetch(`${gatewayOrigin}/api/admin/vouchers`);
  assert.equal(adminRes.status, 401);
  await adminRes.arrayBuffer();

  assert.equal(hits.length, beforeCount, 'Unauthenticated requests must never reach upstream services');
});

test('USER token calling /api/admin/vouchers is rejected with 403', async () => {
  const beforeCount = hits.length;
  const userId = randomUUID();
  const userToken = jwt.sign({ userId, role: 'USER' }, process.env.ACCESS_TOKEN_SECRET!, {
    expiresIn: 60,
  });

  const res = await fetch(`${gatewayOrigin}/api/admin/vouchers`, {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(res.status, 403);
  await res.arrayBuffer();

  assert.equal(hits.length, beforeCount, 'Forbidden USER request must never reach upstream services');
});

test('USER token calling /api/vouchers is proxied to payment-service with x-gateway-token and no x-internal-key', async () => {
  const userId = randomUUID();
  const userToken = jwt.sign({ userId, role: 'USER' }, process.env.ACCESS_TOKEN_SECRET!, {
    expiresIn: 60,
  });

  const res = await fetch(`${gatewayOrigin}/api/vouchers/me?amount=50000`, {
    headers: {
      Authorization: `Bearer ${userToken}`,
      'x-internal-key': 'forged-client-internal-key',
    },
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { upstream: string; url: string };
  assert.equal(body.upstream, 'payment-service');
  assert.equal(body.url, '/api/vouchers/me?amount=50000');

  const lastHit = hits[hits.length - 1];
  assert.equal(lastHit.upstream, 'payment-service');
  assert.equal(lastHit.headers['x-user-id'], userId);
  assert.equal(lastHit.headers['x-user-role'], 'USER');
  assert.equal(lastHit.headers['x-internal-key'], undefined);

  const gatewayToken = lastHit.headers['x-gateway-token'];
  assert.equal(typeof gatewayToken, 'string');
  const claims = jwt.verify(gatewayToken as string, gatewayKeys.publicKey, {
    algorithms: ['ES256'],
    issuer: 'finvault-gateway',
    audience: 'finvault-internal-services',
  }) as jwt.JwtPayload;
  assert.equal(claims.sub, userId);
  assert.equal(claims.role, 'USER');
});

test('ADMIN token calling /api/admin/vouchers is proxied to payment-service (NOT admin-service)', async () => {
  const adminId = randomUUID();
  const adminToken = jwt.sign({ userId: adminId, role: 'ADMIN' }, process.env.ACCESS_TOKEN_SECRET!, {
    expiresIn: 60,
  });

  const res = await fetch(`${gatewayOrigin}/api/admin/vouchers`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'content-type': 'application/json',
      'x-internal-key': 'forged-client-internal-key',
    },
    body: JSON.stringify({ code: 'TEST50K' }),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { upstream: string; url: string; method: string };
  assert.equal(body.upstream, 'payment-service');
  assert.equal(body.url, '/api/admin/vouchers');
  assert.equal(body.method, 'POST');

  const lastHit = hits[hits.length - 1];
  assert.equal(lastHit.upstream, 'payment-service');
  assert.equal(lastHit.headers['x-user-id'], adminId);
  assert.equal(lastHit.headers['x-user-role'], 'ADMIN');
  assert.equal(lastHit.headers['x-internal-key'], undefined);

  const gatewayToken = lastHit.headers['x-gateway-token'];
  assert.equal(typeof gatewayToken, 'string');
  const claims = jwt.verify(gatewayToken as string, gatewayKeys.publicKey, {
    algorithms: ['ES256'],
    issuer: 'finvault-gateway',
    audience: 'finvault-internal-services',
  }) as jwt.JwtPayload;
  assert.equal(claims.sub, adminId);
  assert.equal(claims.role, 'ADMIN');

  // Verify non-voucher /api/admin routes still go to admin-service
  const otherAdminRes = await fetch(`${gatewayOrigin}/api/admin/dashboard`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(otherAdminRes.status, 200);
  const otherBody = (await otherAdminRes.json()) as { upstream: string };
  assert.equal(otherBody.upstream, 'admin-service');
});
